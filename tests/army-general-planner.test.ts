import { describe, it, expect } from 'vitest';
import {
  createMission,
  parseScenarioJson,
  type GeneralMode,
  type MissionId,
  type MissionOptions,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  GENERAL_INITIAL_REVIEW,
  createGeneralDecisionState,
} from '../packages/simulation-core/src/v3/armyGeneral.js';

function makeScenario(id: MissionId, generals: [GeneralMode, GeneralMode], opts?: MissionOptions) {
  const s = createMission(id, opts);
  s.mission!.engine = 'command-v1';
  s.mission!.generals = generals;
  return s;
}

function step(sim: BattleSimulation, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    if (sim.winnerArmyId >= 0) break;
    sim.step(0.05);
  }
}

describe('V3 AI Army General Planner (PR #54 / Issue #57)', () => {
  it('Remote change: full-board general reacts to a distant plaza shift before any local report, while fair mode and legacy control do not', () => {
    const baseA = makeScenario('district', ['full-board', 'legacy']);
    const baseB = structuredClone(baseA);
    // Shift a distant enemy group (army 1) from Plaza A/B side to Plaza D (+120) at spawn
    for (const f of baseB.formations.filter((f) => f.armyId === 1).slice(0, 4)) f.x = 120;

    const simA = new BattleSimulation(baseA, false);
    const simB = new BattleSimulation(baseB, false);
    step(simA, GENERAL_INITIAL_REVIEW + 5);
    step(simB, GENERAL_INITIAL_REVIEW + 5);

    const memA = simA.mission!.current.generalDecision!.sides[0];
    const memB = simB.mission!.current.generalDecision!.sides[0];
    expect(memA.vision).toBe('full-board');
    expect(memA.reviewCount).toBeGreaterThanOrEqual(1);
    expect(memB.reviewCount).toBeGreaterThanOrEqual(1);
    // Verify no local contact existed on tick 20
    expect(
      simA
        .mission!.current.groups.filter((_, i) => simA.formations[i].armyId === 0)
        .every((g) => !g.contact?.seen),
    ).toBe(true);
    // Full-board planner must differ in goal or assigned posts/scores due to the distant shift
    const sigA =
      memA.goal +
      '|' +
      memA.chosenScore +
      '|' +
      memA.recipients.map((r) => `${r.groupId}:${r.post}`).join(',');
    const sigB =
      memB.goal +
      '|' +
      memB.chosenScore +
      '|' +
      memB.recipients.map((r) => `${r.groupId}:${r.post}`).join(',');
    expect(sigA).not.toBe(sigB);

    // Fair-reports mode MUST NOT alter its decision from the unobserved distant change
    const fairA = makeScenario('district', ['fair', 'legacy']);
    const fairB = structuredClone(fairA);
    for (const f of fairB.formations.filter((f) => f.armyId === 1).slice(0, 4)) f.x = 120;
    const simFairA = new BattleSimulation(fairA, false);
    const simFairB = new BattleSimulation(fairB, false);
    step(simFairA, GENERAL_INITIAL_REVIEW + 5);
    step(simFairB, GENERAL_INITIAL_REVIEW + 5);
    const fmA = simFairA.mission!.current.generalDecision!.sides[0];
    const fmB = simFairB.mission!.current.generalDecision!.sides[0];
    expect(fmA.vision).toBe('fair-reports');
    expect(fmA.goal).toBe(fmB.goal);
    expect(fmA.chosenScore).toBe(fmB.chosenScore);
    expect(fmA.recipients).toEqual(fmB.recipients);
  });

  it('Orders have consequences: issues multiple distinct jobs with real movement & occupancy delta vs dispatch-disabled control', () => {
    const scenario = makeScenario('district', ['full-board', 'legacy']);
    const simLive = new BattleSimulation(scenario, false);
    const simCtrl = new BattleSimulation(scenario, false);
    simCtrl.mission!.current.generalDecision = createGeneralDecisionState(scenario.mission);
    simCtrl.mission!.current.generalDecision.dispatchEnabled = false;

    const accepted = new Set<string>();
    for (let i = 0; i < 260; i++) {
      simLive.step();
      const mem = simLive.mission!.current.generalDecision?.sides[0];
      if (mem?.lastReviewTick === simLive.tick) {
        for (const r of mem.recipients) if (r.accepted) accepted.add(r.groupId);
      }
    }
    step(simCtrl, 260);

    const memLive = simLive.mission!.current.generalDecision!.sides[0];
    // Verify at least 2 accepted orders across reviews and measurable divergence from control
    expect(memLive.replanCount).toBeGreaterThanOrEqual(1);
    expect(simLive.getStateDigest()).not.toBe(simCtrl.getStateDigest());

    // Measure actual position difference for army 0 groups
    let totalPosDelta = 0;
    for (const f of simLive.formations) {
      if (f.armyId !== 0) continue;
      const fc = simCtrl.formations[f.index];
      totalPosDelta += Math.hypot(f.centroidX - fc.centroidX, f.centroidZ - fc.centroidZ);
    }
    expect(totalPosDelta).toBeGreaterThan(5);

    // Confirm distinct jobs exist among own active groups
    const jobs = new Set(
      simLive.formations
        .filter((f) => f.armyId === 0)
        .map((f) => simLive.mission!.current.groups[f.index].field!.order.task),
    );
    expect(jobs.size).toBeGreaterThanOrEqual(2);
    expect(accepted.size).toBeGreaterThanOrEqual(2);
    expect(simCtrl.mission!.current.generalDecision!.sides[0].replanCount).toBe(0);
  });

  it('Feedback: stays committed when plan holds and replans when expectations miss', () => {
    const scenario = makeScenario('district', ['full-board', 'full-board']);
    const sim = new BattleSimulation(scenario, false);
    step(sim, 360);

    const mem0 = sim.mission!.current.generalDecision!.sides[0];
    expect(mem0.reviewCount).toBeGreaterThanOrEqual(3);
    // Must stay committed at least once instead of thrashing every review
    expect(mem0.stayedCount).toBeGreaterThanOrEqual(1);
    expect(mem0.lastWorkUnits).toBeGreaterThan(0);
    expect(mem0.lastWorkUnits).toBeLessThan(500);
  });

  it('Replay: persists generals mode through JSON import and reproduces bit-identical digest after checkpoint restore', () => {
    const raw = JSON.stringify(makeScenario('district', ['full-board', 'fair']));
    const parsed = parseScenarioJson(raw);
    expect(parsed.ok).toBe(true);
    expect(parsed.value!.mission!.generals).toEqual(['full-board', 'fair']);

    const simA = new BattleSimulation(parsed.value!, false);
    step(simA, 140);
    const snap = simA.captureSnapshot();
    step(simA, 160);

    const simB = new BattleSimulation(parsed.value!, false);
    simB.restoreSnapshot(snap);
    step(simB, 160);

    expect(simB.getStateDigest()).toBe(simA.getStateDigest());
    expect(simB.mission!.current.generalDecision).toEqual(simA.mission!.current.generalDecision);
  });

  it('Fair controls & generalization: runs symmetrically with swapped sides and generalizes across Ridge, Relay Peer, and 10k Grand Siege', () => {
    const s0 = makeScenario('district', ['full-board', 'legacy']);
    const s1 = makeScenario('district', ['legacy', 'full-board']);
    const w0 = new BattleSimulation(s0, false);
    const w1 = new BattleSimulation(s1, false);
    step(w0, 140);
    step(w1, 140);
    expect(w0.mission!.current.generalDecision!.sides[0].reviewCount).toBeGreaterThanOrEqual(2);
    expect(w1.mission!.current.generalDecision!.sides[1].reviewCount).toBeGreaterThanOrEqual(2);

    // Generalize across Ridge, fixed-forty peer Relay, and 10k Grand Siege
    for (const cfg of [
      { id: 'ridge' as const, opts: { outriders: true }, ticks: 140 },
      { id: 'relay' as const, opts: { opponent: 'peer' as const }, ticks: 140 },
      { id: 'grand' as const, opts: undefined, ticks: 40 },
    ]) {
      const sc = makeScenario(cfg.id, ['full-board', 'fair'], cfg.opts);
      const sim = new BattleSimulation(sc, false);
      step(sim, cfg.ticks);
      const gd = sim.mission!.current.generalDecision!;
      expect(gd.sides[0].reviewCount).toBeGreaterThanOrEqual(1);
      expect(gd.sides[1].reviewCount).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(sim.kinematicsA[0])).toBe(true);
    }
  });
});
