import type { ArmyId, ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { digestState } from '../../digest.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { getD130CommanderProfile } from '../d130_router_v2_tournament/router.js';
import {
  buildD135Scenario,
  measureArenaSymmetry,
  resolveLogicalTheater,
  withSwappedGenerals,
} from './arenas.js';
import {
  assertD135Seed,
  D135_DEFAULT_DECISION_INTERVAL_TICKS,
  D135_DEFAULT_MAX_TICKS,
  D135_SEALED_SEEDS,
} from './seeds.js';
import type {
  D135ArenaId,
  D135ForensicReport,
  D135MatchOutcome,
  D135MirrorBatchSummary,
  D135MirrorMatchResult,
} from './types.js';

function checkConservationAndTrueDead(
  sim: BattleSimulation,
  prevDeathsByForm: number[],
): { conservationViolations: number; trueDeadViolations: number } {
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  const pop = sim.getPopulationCounts();
  if (pop.alive + pop.dead + pop.withdrawn !== pop.totalRepresented) {
    conservationViolations += 1;
  }
  for (let i = 0; i < sim.formations.length; i += 1) {
    const f = sim.formations[i];
    if (f.aliveCount < 0 || f.deaths < 0 || f.routingCount < 0) conservationViolations += 1;
    if (f.routingCount > f.aliveCount) conservationViolations += 1;
    if (f.aliveCount + f.deaths > f.initialCount) conservationViolations += 1;
    if (f.deaths < prevDeathsByForm[i]) trueDeadViolations += 1;
    prevDeathsByForm[i] = f.deaths;
  }
  return { conservationViolations, trueDeadViolations };
}

export function runD135MirrorMatch(options: {
  label: string;
  arena: D135ArenaId;
  scenario: ScenarioV1;
  seed: number;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D135MirrorMatchResult {
  assertD135Seed(options.seed);
  const maxTicks = options.maxTicks ?? D135_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D135_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveLogicalTheater(options.arena);

  const sim = BattleSimulation.forV4(options.scenario, false);
  const rules = getD130CommanderProfile('rules_baseline');
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((options.seed ^ 0x51a7c3) >>> 0),
    mulberry32((options.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;
  let firstControlTickSeat0 = -1;
  let firstControlTickSeat1 = -1;
  let firstCasualtyTickSeat0 = -1;
  let firstCasualtyTickSeat1 = -1;

  for (let i = 0; i < maxTicks; i += 1) {
    sim.step(undefined, false);

    const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
    if (firstControlTickSeat0 < 0 && (ct[0] ?? 0) > 0) firstControlTickSeat0 = sim.tick;
    if (firstControlTickSeat1 < 0 && (ct[1] ?? 0) > 0) firstControlTickSeat1 = sim.tick;
    const sum = sim.getArmySummaries();
    if (firstCasualtyTickSeat0 < 0 && sum[0].casualties > 0) firstCasualtyTickSeat0 = sim.tick;
    if (firstCasualtyTickSeat1 < 0 && sum[1].casualties > 0) firstCasualtyTickSeat1 = sim.tick;

    if (sim.tick === 1 || sim.tick % decisionIntervalTicks === 0) {
      for (const side of [0, 1] as const) {
        const armyId: ArmyId = side;
        const ext = extractLiveLawfulObservation(sim, armyId, logicalTheater, maxTicks);
        fogLeakViolations += ext.fogLeakViolations;
        if (
          !Number.isFinite(ext.observation.objectiveDelta) ||
          !Number.isFinite(ext.observation.own.supply) ||
          !Number.isFinite(ext.observation.own.morale)
        ) {
          nanViolations += 1;
        }
        const dec = rules.decide(ext.observation, memories[side], rngs[side]);
        applyDecisionToLiveSim(sim, armyId, dec, ext.frame);
      }
      const audit = checkConservationAndTrueDead(sim, prevDeathsByForm);
      conservationViolations += audit.conservationViolations;
      trueDeadViolations += audit.trueDeadViolations;
    }

    if (sim.winnerArmyId >= 0) break;
  }

  const finalAudit = checkConservationAndTrueDead(sim, prevDeathsByForm);
  conservationViolations += finalAudit.conservationViolations;
  trueDeadViolations += finalAudit.trueDeadViolations;

  const summaries = sim.getArmySummaries();
  const s0 = summaries[0];
  const s1 = summaries[1];
  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  const c0 = ct[0] ?? 0;
  const c1 = ct[1] ?? 0;

  const s0AliveRatio = s0.alive / Math.max(1, s0.initial);
  const s1AliveRatio = s1.alive / Math.max(1, s1.initial);
  const s0KillRatio = s1.casualties / Math.max(1, s1.initial);
  const s1KillRatio = s0.casualties / Math.max(1, s0.initial);
  const totalControl = Math.max(1, c0 + c1);
  const s0ControlRatio = c0 + c1 > 0 ? c0 / totalControl : 0.5;
  const s1ControlRatio = c0 + c1 > 0 ? c1 / totalControl : 0.5;

  const seat0Score = Number(
    (0.45 * s0AliveRatio + 0.30 * s0KillRatio + 0.25 * s0ControlRatio).toFixed(6),
  );
  const seat1Score = Number(
    (0.45 * s1AliveRatio + 0.30 * s1KillRatio + 0.25 * s1ControlRatio).toFixed(6),
  );
  const scoreMargin = Number((seat0Score - seat1Score).toFixed(6));

  let outcome: D135MatchOutcome = 'draw';
  if (sim.winnerArmyId === 0) outcome = 'seat0_win';
  else if (sim.winnerArmyId === 1) outcome = 'seat1_win';
  else if (scoreMargin > 0.002) outcome = 'seat0_win';
  else if (scoreMargin < -0.002) outcome = 'seat1_win';

  const g0 = options.scenario.mission?.generals?.[0] ?? 'legacy';
  const g1 = options.scenario.mission?.generals?.[1] ?? 'legacy';

  return {
    label: options.label,
    arena: options.arena,
    logicalTheater,
    generals: [g0, g1],
    seed: options.seed,
    outcome,
    endedByWinnerArmyId: sim.winnerArmyId === 0 || sim.winnerArmyId === 1,
    seat0Score,
    seat1Score,
    scoreMargin,
    ticksPlayed: sim.tick,
    seat0Alive: s0.alive,
    seat1Alive: s1.alive,
    seat0Deaths: s0.casualties,
    seat1Deaths: s1.casualties,
    seat0ControlTicks: c0,
    seat1ControlTicks: c1,
    firstControlTickSeat0,
    firstControlTickSeat1,
    firstCasualtyTickSeat0,
    firstCasualtyTickSeat1,
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    finalStateDigest: sim.getStateDigest(),
  };
}

export function summarizeMirrorBatch(
  label: string,
  arena: D135ArenaId,
  generals: [string, string],
  results: D135MirrorMatchResult[],
): D135MirrorBatchSummary {
  let seat0Wins = 0;
  let seat1Wins = 0;
  let draws = 0;
  let marginSum = 0;
  let controlDiffSum = 0;
  let casualtyDiffSum = 0;

  for (const r of results) {
    if (r.outcome === 'seat0_win') seat0Wins += 1;
    else if (r.outcome === 'seat1_win') seat1Wins += 1;
    else draws += 1;
    marginSum += r.scoreMargin;
    controlDiffSum += r.seat0ControlTicks - r.seat1ControlTicks;
    casualtyDiffSum += r.seat0Deaths - r.seat1Deaths;
  }

  const n = Math.max(1, results.length);
  return {
    label,
    arena,
    generals,
    matches: results.length,
    seat0Wins,
    seat1Wins,
    draws,
    seat0Bias: Number(((seat0Wins - seat1Wins) / n).toFixed(4)),
    meanScoreMargin: Number((marginSum / n).toFixed(6)),
    meanControlDiff: Number((controlDiffSum / n).toFixed(2)),
    meanCasualtyDiff: Number((casualtyDiffSum / n).toFixed(2)),
    results,
  };
}

export function runD135ForensicAudit(options?: {
  seeds?: readonly number[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D135ForensicReport {
  const seeds = options?.seeds ?? D135_SEALED_SEEDS;
  const maxTicks = options?.maxTicks ?? D135_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options?.decisionIntervalTicks ?? D135_DEFAULT_DECISION_INTERVAL_TICKS;

  const refSeed = seeds[0];
  const staticSymmetry = {
    v3_mixed_crossing: measureArenaSymmetry(
      'v3_mixed_crossing',
      buildD135Scenario('v3_mixed_crossing', refSeed),
    ),
    v4_symmetric_crossing: measureArenaSymmetry(
      'v4_symmetric_crossing',
      buildD135Scenario('v4_symmetric_crossing', refSeed),
    ),
    v3_contested_ridge: measureArenaSymmetry(
      'v3_contested_ridge',
      buildD135Scenario('v3_contested_ridge', refSeed),
    ),
    v4_symmetric_ridge: measureArenaSymmetry(
      'v4_symmetric_ridge',
      buildD135Scenario('v4_symmetric_ridge', refSeed),
    ),
  };

  const runBatch = (
    label: string,
    arena: D135ArenaId,
    scenarioFn: (seed: number) => ScenarioV1,
  ): D135MirrorBatchSummary => {
    const results = seeds.map((seed) =>
      runD135MirrorMatch({
        label,
        arena,
        scenario: scenarioFn(seed),
        seed,
        maxTicks,
        decisionIntervalTicks,
      }),
    );
    const g = scenarioFn(refSeed).mission?.generals ?? ['legacy', 'legacy'];
    return summarizeMirrorBatch(label, arena, [g[0], g[1]], results);
  };

  const crossingBefore = runBatch('v3_mixed_crossing (orig)', 'v3_mixed_crossing', (s) =>
    buildD135Scenario('v3_mixed_crossing', s),
  );
  const crossingGeneralsSwapped = runBatch(
    'v3_mixed_crossing (generals swapped)',
    'v3_mixed_crossing',
    (s) => withSwappedGenerals(buildD135Scenario('v3_mixed_crossing', s)),
  );
  const crossingAfter = runBatch('v4_symmetric_crossing (V4)', 'v4_symmetric_crossing', (s) =>
    buildD135Scenario('v4_symmetric_crossing', s),
  );

  const ridgeBefore = runBatch('v3_contested_ridge (orig)', 'v3_contested_ridge', (s) =>
    buildD135Scenario('v3_contested_ridge', s),
  );
  const ridgeGeneralsSwapped = runBatch(
    'v3_contested_ridge (generals swapped)',
    'v3_contested_ridge',
    (s) => withSwappedGenerals(buildD135Scenario('v3_contested_ridge', s)),
  );
  const ridgeAfter = runBatch('v4_symmetric_ridge (V4)', 'v4_symmetric_ridge', (s) =>
    buildD135Scenario('v4_symmetric_ridge', s),
  );

  const rootCauses = [
    `RC1 (CRITICAL — BOTH arenas): packages/scenario-schema/src/contested.ts line 143 hardcodes asymmetric built-in AI generals ['daring-v1', 'disciplined-v1'] in buildBaseScenario(). V3 armyGeneral.ts runs underneath external commanders every tick: seat 0 receives 'daring-v1' while seat 1 receives 'disciplined-v1'. Swapping only generals flipped v3_mixed_crossing seat0Bias from ${crossingBefore.seat0Bias.toFixed(4)} to ${crossingGeneralsSwapped.seat0Bias.toFixed(4)}.`,
    `RC2 (River & Terrain Asymmetry — v3_mixed_crossing): terrain.layout is unset (legacy), so riverPhase=${staticSymmetry.v3_mixed_crossing.riverPhase} rad (amp=${staticSymmetry.v3_mixed_crossing.riverAmp}m) shifts west_ford to z=+28.42m and east_ford to z=-28.11m (swing=${staticSymmetry.v3_mixed_crossing.crossingZSwing.toFixed(2)}m), while signed fBM creates mean|h(x,z)-h(x,-z)|=${staticSymmetry.v3_mixed_crossing.zReflectionMeanAbsDiff}m (max=${staticSymmetry.v3_mixed_crossing.zReflectionMaxAbsDiff}m) and seat0-seat1 spawn height diff=${staticSymmetry.v3_mixed_crossing.spawnHeightDiffMean}m.`,
    `RC3 (Ridge & Elevation Asymmetry — v3_contested_ridge): legacy rolling_hills places northRidge(z=-82, amp=16.5, w=56) vs southRidge(z=+86, amp=14.5, w=60) and shifts eastKnoll by (z+10). Seat 0 spawns lower on ${staticSymmetry.v3_contested_ridge.seat0LowerFormationCount}/${staticSymmetry.v3_contested_ridge.totalFormationPairs} formations (mean diff=${staticSymmetry.v3_contested_ridge.spawnHeightDiffMean}m, objective half diff=${staticSymmetry.v3_contested_ridge.objectiveHeightDiff}m, Z-reflection max=${staticSymmetry.v3_contested_ridge.zReflectionMaxAbsDiff}m).`,
    'RC4 (Z-reflection vs 180-deg rotation roster): buildMixedRoster() mirrors Z only (x unchanged, z = ±z). Active heavy cavalry (Left Wardens) spawns on west wing (x=-132) while reserve heavy cavalry (Reserve Wardens) spawns on east wing (x=+128). Using terrain.layout="rotation-v1" restores exact 4-way terrain symmetry (mean|h(x,z)-h(x,-z)| = 0.0000m, straight river z = 0).',
  ];

  const payload = JSON.stringify({
    seeds,
    maxTicks,
    crossingBias: [
      crossingBefore.seat0Bias,
      crossingGeneralsSwapped.seat0Bias,
      crossingAfter.seat0Bias,
    ],
    ridgeBias: [ridgeBefore.seat0Bias, ridgeGeneralsSwapped.seat0Bias, ridgeAfter.seat0Bias],
  });

  return {
    delivery: 135,
    seeds,
    maxTicks,
    decisionIntervalTicks,
    staticSymmetry,
    mirrorBatches: {
      crossingBefore,
      crossingGeneralsSwapped,
      crossingAfter,
      ridgeBefore,
      ridgeGeneralsSwapped,
      ridgeAfter,
    },
    rootCauses,
    reportDigest: digestState(payload),
  };
}
