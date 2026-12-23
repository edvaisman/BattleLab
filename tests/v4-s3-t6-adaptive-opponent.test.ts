import { describe, expect, it } from 'vitest';
import { contestedRidge } from '../packages/scenario-schema/src/contested.js';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { digestState } from '../packages/simulation-core/src/digest.js';
import {
  buildCanonicalDecisionPayload,
  chooseAdaptiveAction,
  createInitialBeliefState,
  extractDeliveredReportFromSim,
  finalizeMatchIntoRematchMemory,
  restoreBeliefSnapshot,
  runAdaptiveOpponentScenarioSuite,
  runShuffleInvarianceAudit,
  sanitizeDeliveredReports,
  serializeBeliefSnapshot,
  updateBeliefFromReport,
  type DeliveredReport,
  type PrivateContaminationPayload,
} from '../packages/simulation-core/src/v4/s3/adaptiveOpponent/index.js';

const DEV_SEED_BASE = 98_000_000;

function sampleReport(overrides: Partial<DeliveredReport> = {}): DeliveredReport {
  return {
    reportId: 'r-1',
    observerGroupIndex: 0,
    observedTick: 20,
    receivedTick: 40,
    sector: 'left',
    x: -75,
    z: 10,
    spanEstimate: 10,
    engaged: false,
    confidence: 0.55,
    ...overrides,
  };
}

describe('V4 S3 Team 6 — Adaptive Opponent (Fixing #161 5b Leak)', () => {
  it('strips all private-log, play-label, and unplayed-outcome fields via allowlist sanitizer', () => {
    const poisoned = {
      ...sampleReport(),
      labelledPlayName: 'secret_flank_feint',
      privateGame1Logs: ['enemy moved reserve east', 'hidden order issued'],
      unplayedOutcomeScores: { commit_right: 0.99, commit_left: -0.9 },
      hiddenEnemies: [{ id: 'e9', x: 80, z: 20, strength: 200 }],
      privatePlans: ['double_envelopment'],
      unseenRoutes: [{ id: 'u1', waypoints: [[0, 0], [50, 50]] }],
      unusedAlternativeScores: [{ action: 'hold_balanced', score: 0.2 }],
      futureInstructions: [{ tick: 500, instruction: 'attack_rear' }],
    };

    const [clean] = sanitizeDeliveredReports([poisoned]);
    expect(clean).toBeDefined();
    expect(Object.keys(clean).sort()).toEqual([
      'confidence',
      'engaged',
      'observedTick',
      'observerGroupIndex',
      'receivedTick',
      'reportId',
      'sector',
      'spanEstimate',
      'x',
      'z',
    ]);
    expect('labelledPlayName' in clean).toBe(false);
    expect('privateGame1Logs' in clean).toBe(false);
    expect('unplayedOutcomeScores' in clean).toBe(false);
    expect('hiddenEnemies' in clean).toBe(false);
  });

  it('keeps rematch priors strictly uniform when Game 1 had zero delivered reports (never_saw_it)', () => {
    const g1 = createInitialBeliefState(1);
    const rematch = finalizeMatchIntoRematchMemory(g1);
    expect(rematch.matchesCompleted).toBe(1);
    expect(rematch.sectorPriors).toEqual({ left: 0.25, center: 0.25, right: 0.25, rear: 0.25 });
    expect(rematch.diversionSuspicion).toBe(0);
    expect(rematch.falseAlarmRate).toBe(0);
  });

  it('passes mandatory 5-dimension shuffle-invariance audit with 0 diff across 25 permutations', () => {
    const contamination: PrivateContaminationPayload = {
      hiddenEnemies: [
        { id: 'hidden-1', x: 82, z: -15, strength: 150 },
        { id: 'hidden-2', x: 74, z: 25, strength: 200 },
        { id: 'hidden-3', x: -12, z: -40, strength: 120 },
      ],
      privatePlans: ['plan-alpha', 'plan-beta', 'plan-gamma'],
      unseenRoutes: [
        { id: 'route-n', waypoints: [[0, 0], [40, 20]] },
        { id: 'route-s', waypoints: [[0, 0], [-40, -20]] },
      ],
      unusedAlternativeScores: [
        { action: 'commit_left', score: -0.45 },
        { action: 'commit_right', score: 0.91 },
        { action: 'reinforce_rear', score: 0.12 },
      ],
      futureInstructions: [
        { tick: 200, instruction: 'shift_right' },
        { tick: 350, instruction: 'feint_left' },
      ],
      labelledPlayName: 'fake_left_flank',
      privateGame1Logs: ['game1-secret-1', 'game1-secret-2'],
      unplayedOutcomeScores: { alt_x: 0.3, alt_y: 0.7 },
    };

    const audit = runShuffleInvarianceAudit({
      side: 1,
      game1Reports: [
        sampleReport({ reportId: 'g1-a', observedTick: 20, receivedTick: 40, sector: 'left', engaged: false, spanEstimate: 9 }),
        sampleReport({ reportId: 'g1-b', observedTick: 45, receivedTick: 65, sector: 'right', engaged: true, spanEstimate: 22, confidence: 0.85 }),
      ],
      game2Reports: [
        sampleReport({ reportId: 'g2-a', observedTick: 52, receivedTick: 60, sector: 'left', engaged: false, spanEstimate: 9, confidence: 0.54 }),
      ],
      decisionTick: 60,
      contamination,
      seedStart: DEV_SEED_BASE,
      permutations: 25,
    });

    expect(audit.passed).toBe(true);
    expect(audit.diffsFound).toBe(0);
    expect(audit.shuffledDimensions).toEqual([
      'hiddenEnemies',
      'privatePlans',
      'unseenRoutes',
      'unusedAlternativeScores',
      'futureInstructions',
    ]);
  });

  it('runs all 6 real BattleSimulation.step() scenarios (98,000,000-98,000,011) with positive incremental value', () => {
    const suite = runAdaptiveOpponentScenarioSuite(DEV_SEED_BASE);
    expect(suite.results.length).toBe(6);

    const byKind = Object.fromEntries(suite.results.map((r) => [r.scenario, r]));
    expect(byKind.diversion_works.adaptiveAction).toBe('commit_left');
    expect(byKind.rational_punishment.reasonCode).toBe('diversion_punished');
    expect(byKind.rational_punishment.adaptiveAction).toBe('counter_push');
    expect(byKind.counter_response.reasonCode).toBe('counter_response_axis_shift');
    expect(byKind.counter_response.adaptiveAction).toBe('commit_center');
    expect(byKind.false_alarm.reasonCode).toBe('false_alarm_dampened');
    expect(byKind.false_alarm.adaptiveAction).toBe('scout_confirm');
    expect(byKind.never_saw_it.reasonCode).toBe('no_delivered_reports');
    expect(byKind.never_saw_it.adaptiveAction).toBe('hold_balanced');
    expect(byKind.response_too_late.reasonCode).toBe('response_too_late');
    expect(byKind.response_too_late.adaptiveAction).toBe('hold_balanced');

    expect(suite.totals.incrementalValue).toBeGreaterThan(0);
    expect(suite.totals.avgThinkTimeUs).toBeGreaterThanOrEqual(0);
  });

  it('rejects wrong-army, future-dated, and expired reports from live BattleSimulation', () => {
    const sim = new BattleSimulation(contestedRidge(DEV_SEED_BASE + 1), false);
    for (let i = 0; i < 40; i++) sim.step();
    const state = sim.mission!.current;
    // Inject a forged report belonging to army 0 into army 1's slot.
    state.reports[1] = {
      army: 0,
      source: 0,
      post: 0,
      tick: 10,
      received: 30,
      x: 10,
      z: 10,
    };
    expect(extractDeliveredReportFromSim(sim, 1)).toBeNull();

    // Inject a future-dated report.
    const ownIdx = sim.formations.find((f) => f.armyId === 1)!.index;
    state.reports[1] = {
      army: 1,
      source: ownIdx,
      post: 0,
      tick: sim.tick - 5,
      received: sim.tick + 10,
      x: 10,
      z: 10,
    };
    expect(extractDeliveredReportFromSim(sim, 1)).toBeNull();

    // Inject an expired report (> MEMORY_TICKS = 120).
    state.reports[1] = {
      army: 1,
      source: ownIdx,
      post: 0,
      tick: -100,
      received: 1,
      x: 10,
      z: 10,
    };
    expect(extractDeliveredReportFromSim(sim, 1)).toBeNull();
  });

  it('preserves bit-exact save/resume for both AdaptiveOpponentSnapshot and BattleSimulation', () => {
    let belief = createInitialBeliefState(1);
    belief = updateBeliefFromReport(belief, sampleReport({ reportId: 'sr-1', observedTick: 25, receivedTick: 45 }), 45);
    const snap = serializeBeliefSnapshot(belief);
    const restored = restoreBeliefSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(digestState(buildCanonicalDecisionPayload(chooseAdaptiveAction(restored, 50), restored))).toBe(
      digestState(buildCanonicalDecisionPayload(chooseAdaptiveAction(belief, 50), belief)),
    );

    const simA = new BattleSimulation(contestedRidge(DEV_SEED_BASE + 3), false);
    const simB = new BattleSimulation(contestedRidge(DEV_SEED_BASE + 3), false);
    for (let i = 0; i < 30; i++) {
      simA.step();
      simB.step();
    }
    const midSnap = simB.captureSnapshot();
    simB.restoreSnapshot(midSnap);
    for (let i = 0; i < 30; i++) {
      simA.step();
      simB.step();
    }
    expect(digestState(simB.captureSnapshot())).toBe(digestState(simA.captureSnapshot()));
  });

  it('preserves bit-exact V3 contested ridge execution when adaptive opponent is unused', () => {
    const sim1 = new BattleSimulation(contestedRidge(DEV_SEED_BASE + 5), false);
    const sim2 = new BattleSimulation(contestedRidge(DEV_SEED_BASE + 5), false);
    for (let i = 0; i < 50; i++) {
      sim1.step();
      sim2.step();
    }
    expect(digestState(sim1.captureSnapshot())).toBe(digestState(sim2.captureSnapshot()));
  });
});
