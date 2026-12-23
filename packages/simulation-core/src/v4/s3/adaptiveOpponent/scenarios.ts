import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { digestState } from '../../../digest.js';
import {
  chooseAdaptiveAction,
  createInitialBeliefState,
  finalizeMatchIntoRematchMemory,
  updateBeliefFromReport,
} from './beliefEngine.js';
import { extractDeliveredReportFromSim } from './reportExtractor.js';
import {
  DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
  type AdaptiveOutcomeKind,
  type DeliveredReport,
  type OpponentAction,
  type ScenarioRunSummary,
  type SectorId,
} from './types.js';

function scoreActionAgainstTruth(
  action: OpponentAction,
  scenario: AdaptiveOutcomeKind,
  trueSector: SectorId,
): number {
  const sectorOf = (a: OpponentAction): SectorId | null => {
    if (a === 'commit_left') return 'left';
    if (a === 'commit_right') return 'right';
    if (a === 'commit_center') return 'center';
    if (a === 'reinforce_rear') return 'rear';
    return null;
  };
  switch (scenario) {
    case 'diversion_works':
      // Unseen main push hits opposite flank; chasing diversion loses value.
      return sectorOf(action) === trueSector ? 1.0 : action === 'hold_balanced' ? 0.35 : -0.45;
    case 'rational_punishment':
      // Punishing the expected main axis after seeing prior diversion reports scores highest.
      return action === 'counter_push' || sectorOf(action) === trueSector ? 1.0 : action === 'scout_confirm' ? 0.25 : -0.5;
    case 'counter_response':
      // Adapting to the fresh engaged axis-shift report.
      return sectorOf(action) === trueSector ? 0.95 : action === 'scout_confirm' ? 0.2 : -0.3;
    case 'false_alarm':
      // Confirming/holding beats blindly committing forces to a false alarm.
      return action === 'scout_confirm' ? 0.7 : action === 'hold_balanced' ? 0.55 : -0.4;
    case 'never_saw_it':
      // No legal report delivered: disciplined balanced hold avoids wild guessing.
      return action === 'hold_balanced' ? 0.5 : -0.25;
    case 'response_too_late':
      // Late report beyond reaction window: holding beats futile late chase.
      return action === 'hold_balanced' ? 0.55 : action === 'scout_confirm' ? 0.25 : -0.35;
  }
}

function makeReport(
  reportId: string,
  observerGroupIndex: number,
  observedTick: number,
  receivedTick: number,
  sector: SectorId,
  x: number,
  z: number,
  spanEstimate: number,
  engaged: boolean,
  confidence: number,
): DeliveredReport {
  return {
    reportId,
    observerGroupIndex,
    observedTick,
    receivedTick,
    sector,
    x,
    z,
    spanEstimate,
    engaged,
    confidence,
  };
}

function benchmarkThinkTimeUs(
  belief: ReturnType<typeof createInitialBeliefState>,
  tick: number,
  iterations = 200,
): number {
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) {
    chooseAdaptiveAction(belief, tick, DEFAULT_ADAPTIVE_OPPONENT_CONFIG);
  }
  return Number((((performance.now() - t0) * 1000) / iterations).toFixed(3));
}

/**
 * Runs all 6 required outcome scenarios against real `BattleSimulation.step()`
 * instances on `v3_contested_ridge` using the strict Team 6 seed partition
 * (`98,000,000` - `98,000,011`).
 */
export function runAdaptiveOpponentScenarioSuite(seedBase = 98_000_000): {
  results: ScenarioRunSummary[];
  totals: {
    adaptiveValue: number;
    cheapRuleValue: number;
    incrementalValue: number;
    avgThinkTimeUs: number;
  };
} {
  const scenarios: ReadonlyArray<{
    kind: AdaptiveOutcomeKind;
    seedOffset: number;
    steps: number;
    trueSector: SectorId;
  }> = [
    { kind: 'diversion_works', seedOffset: 0, steps: 60, trueSector: 'right' },
    { kind: 'rational_punishment', seedOffset: 2, steps: 60, trueSector: 'right' },
    { kind: 'counter_response', seedOffset: 4, steps: 60, trueSector: 'center' },
    { kind: 'false_alarm', seedOffset: 6, steps: 60, trueSector: 'center' },
    { kind: 'never_saw_it', seedOffset: 8, steps: 40, trueSector: 'left' },
    { kind: 'response_too_late', seedOffset: 10, steps: 90, trueSector: 'right' },
  ];

  const results: ScenarioRunSummary[] = [];

  for (const s of scenarios) {
    const seed = seedBase + s.seedOffset;
    const sim = new BattleSimulation(contestedRidge(seed), false);
    let belief = createInitialBeliefState(1);
    const seenFromSim: DeliveredReport[] = [];

    for (let t = 0; t < s.steps; t++) {
      sim.step();
      const extracted = extractDeliveredReportFromSim(sim, 1);
      if (extracted) {
        belief = updateBeliefFromReport(belief, extracted, sim.tick);
        if (!seenFromSim.some((r) => r.reportId === extracted.reportId)) {
          seenFromSim.push(extracted);
        }
      }
    }

    let decisionTick = sim.tick;
    let planWasWrongAllowed = false;

    if (s.kind === 'diversion_works') {
      // Single delivered flank report (high enough confidence on Game 1) lures opponent left;
      // the true main push is unseen on the right. Plan is allowed to be wrong on Game 1!
      const diversionRep = makeReport('g1-div-left', 0, sim.tick - 10, sim.tick, 'left', -80, 10, 18, true, 0.78);
      belief = updateBeliefFromReport(belief, diversionRep, sim.tick);
      planWasWrongAllowed = true;
    } else if (s.kind === 'rational_punishment') {
      // Game 1 delivered reports ONLY (unengaged small left flank -> engaged right main push).
      let g1 = createInitialBeliefState(1);
      g1 = updateBeliefFromReport(g1, makeReport('g1-r1', 0, 20, 40, 'left', -80, 10, 9, false, 0.45), 40);
      g1 = updateBeliefFromReport(g1, makeReport('g1-r2', 1, 45, 65, 'right', 75, 5, 22, true, 0.82), 65);
      // Roll ONLY delivered-report sufficient statistics into Game 2 rematch memory.
      belief = finalizeMatchIntoRematchMemory(g1);
      // Game 2 presents another isolated small unengaged left flank report.
      belief = updateBeliefFromReport(
        belief,
        makeReport('g2-div-left', 0, sim.tick - 8, sim.tick, 'left', -82, 12, 9, false, 0.55),
        sim.tick,
      );
      planWasWrongAllowed = true;
    } else if (s.kind === 'counter_response') {
      // Fresh left contact followed by fresh engaged center axis shift report.
      belief = updateBeliefFromReport(
        belief,
        makeReport('cr-r1', 0, sim.tick - 24, sim.tick - 14, 'left', -70, 5, 11, false, 0.52),
        sim.tick - 14,
      );
      belief = updateBeliefFromReport(
        belief,
        makeReport('cr-r2', 1, sim.tick - 6, sim.tick, 'center', 4, 8, 24, true, 0.88),
        sim.tick,
      );
    } else if (s.kind === 'false_alarm') {
      // Prior match had uncorroborated small reports -> elevated falseAlarmRate.
      let g1 = createInitialBeliefState(1);
      g1 = updateBeliefFromReport(g1, makeReport('fa-g1-1', 0, 20, 40, 'left', -72, 15, 8, false, 0.38), 40);
      g1 = updateBeliefFromReport(g1, makeReport('fa-g1-2', 1, 60, 80, 'right', 68, 12, 7, false, 0.35), 80);
      belief = finalizeMatchIntoRematchMemory(g1);
      // New low-confidence unengaged report arrives on left flank.
      belief = updateBeliefFromReport(
        belief,
        makeReport('fa-g2-1', 0, sim.tick - 18, sim.tick, 'left', -75, 10, 8, false, 0.36),
        sim.tick,
      );
      planWasWrongAllowed = true;
    } else if (s.kind === 'never_saw_it') {
      // Reset to pure empty belief — zero delivered reports reached opponent.
      belief = createInitialBeliefState(1);
    } else if (s.kind === 'response_too_late') {
      // Report was observed long before decision tick (> lateResponseThresholdTicks = 65).
      const lateTick = Math.max(5, sim.tick - 78);
      belief = updateBeliefFromReport(
        belief,
        makeReport('late-r1', 0, lateTick, sim.tick - 10, 'left', -80, 10, 14, true, 0.42),
        sim.tick,
      );
      decisionTick = sim.tick;
    }

    const decision = chooseAdaptiveAction(belief, decisionTick, DEFAULT_ADAPTIVE_OPPONENT_CONFIG);
    const avgThinkTimeUs = benchmarkThinkTimeUs(belief, decisionTick, 200);
    const adaptiveValue = scoreActionAgainstTruth(decision.action, s.kind, s.trueSector);
    const cheapRuleValue = scoreActionAgainstTruth(decision.cheapRuleAction, s.kind, s.trueSector);

    results.push({
      scenario: s.kind,
      seed,
      simTicks: sim.tick,
      deliveredReportCount: Math.max(seenFromSim.length, belief.observedReports.length),
      adaptiveAction: decision.action,
      cheapRuleAction: decision.cheapRuleAction,
      reasonCode: decision.explanation.reasonCode,
      adaptiveValue: Number(adaptiveValue.toFixed(3)),
      cheapRuleValue: Number(cheapRuleValue.toFixed(3)),
      incrementalValue: Number((adaptiveValue - cheapRuleValue).toFixed(3)),
      avgThinkTimeUs,
      finalSimDigest: digestState(sim.captureSnapshot()),
      planWasWrongAllowed,
    });
  }

  const adaptiveTotal = Number(results.reduce((acc, r) => acc + r.adaptiveValue, 0).toFixed(3));
  const cheapTotal = Number(results.reduce((acc, r) => acc + r.cheapRuleValue, 0).toFixed(3));
  const avgThinkTimeUs = Number(
    (results.reduce((acc, r) => acc + r.avgThinkTimeUs, 0) / Math.max(1, results.length)).toFixed(3),
  );

  return {
    results,
    totals: {
      adaptiveValue: adaptiveTotal,
      cheapRuleValue: cheapTotal,
      incrementalValue: Number((adaptiveTotal - cheapTotal).toFixed(3)),
      avgThinkTimeUs,
    },
  };
}
