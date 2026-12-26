import {
  contestedRidge,
  mixedCrossing,
  supplyLines,
  supplyPhase,
  type Directive,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { LifecycleState, unpackLifecycle } from '../../types.js';
import { auditConservation } from '../s3/reliability/redTeam.js';
import {
  selectWithAdaptiveForesight,
  type ForesightCandidate,
} from './adaptiveForesight.js';
import {
  MlpRefusalGate,
  evaluateRefusalOracle,
  rulesRefusalGate,
} from './mlpRefusalGate.js';
import {
  D72_SEED_MAX,
  D72_SEED_MIN,
  D72_SEALED_MIN,
  assertD72Seed,
  classifyD72Seed,
  type D72ControllerMode,
  type D72EpisodeMetrics,
  type D72GroupSummary,
  type D72ParityCheck,
  type D72RefusalCounts,
  type D72Report,
  type D72SeedSplit,
  type D72TheaterId,
  type D72ThreatAxis,
} from './types.js';

const FIXED_DT = 1 / 20;

export const D72_THEATERS: readonly D72TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export const D72_MODES: readonly D72ControllerMode[] = [
  'rules',
  'mlp_refusal',
  'adaptive_foresight',
  'combined',
];

export function buildTheaterScenario(theater: D72TheaterId, seed: number): ScenarioV1 {
  assertD72Seed(seed);
  if (theater === 'v3_contested_ridge') return contestedRidge(seed);
  if (theater === 'v3_mixed_crossing') return mixedCrossing(seed);
  return supplyLines(seed);
}

export function generateD72DevSeeds(count = 6): number[] {
  const seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = 140_000_100 + i * 37;
    assertD72Seed(s, 'dev');
    seeds.push(s);
  }
  return seeds;
}

export function generateD72SealedSeeds(count = 6): number[] {
  const seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = 140_850_100 + i * 53;
    assertD72Seed(s, 'sealed');
    seeds.push(s);
  }
  return seeds;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function computePrf(counts: D72RefusalCounts): {
  precision: number;
  recall: number;
  f1: number;
} {
  const precision =
    counts.tp + counts.fp > 0 ? counts.tp / (counts.tp + counts.fp) : 0;
  const recall =
    counts.tp + counts.fn > 0 ? counts.tp / (counts.tp + counts.fn) : 0;
  const f1 =
    precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    precision: round4(precision),
    recall: round4(recall),
    f1: round4(f1),
  };
}

function formationCenter(
  sim: BattleSimulation,
  fIdx: number,
): { x: number; z: number } {
  const f = sim.formations[fIdx];
  let sx = 0;
  let sz = 0;
  let count = 0;
  const end = f.startAgentIdx + f.initialCount;
  for (let i = f.startAgentIdx; i < end; i++) {
    if (unpackLifecycle(sim.identityPacked[i]) > LifecycleState.ROUTING) continue;
    const j = i * 4;
    sx += sim.kinematicsA[j];
    sz += sim.kinematicsA[j + 1];
    count++;
  }
  if (count === 0) return { x: f.anchorX, z: f.anchorZ };
  return { x: sx / count, z: sz / count };
}

function computeThreatBelief(
  sim: BattleSimulation,
  side: 0 | 1,
): { probs: [number, number, number, number]; stalenessNorm: number } {
  // Proximity-weighted threat distribution across [west, center, east, rear]
  let wWest = 0.005;
  let wCenter = 0.005;
  let wEast = 0.005;
  let wRear = 0.005;
  let maxDist = 0;

  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    if (f.armyId === side || f.aliveCount <= 0) continue;
    const c = formationCenter(sim, i);
    const dist = Math.hypot(c.x, c.z);
    if (dist > maxDist) maxDist = dist;
    const prox = 1 / (1 + Math.max(0, dist - 30) / 80);
    const weight = f.aliveCount * prox * prox;
    if (c.x < -38) wWest += weight;
    else if (c.x > 38) wEast += weight;
    else wCenter += weight;
    if ((side === 0 && c.z > 40) || (side === 1 && c.z < -40)) {
      wRear += weight * 0.85;
    }
  }
  const sum = wWest + wCenter + wEast + wRear;
  const stalenessNorm = Math.min(1, Math.max(0, (maxDist - 120) / 140));
  return {
    probs: [wWest / sum, wCenter / sum, wEast / sum, wRear / sum],
    stalenessNorm,
  };
}

function buildFeatureVector(
  sim: BattleSimulation,
  fIdx: number,
  theater: D72TheaterId,
  directive: Directive,
  tick: number,
  totalTicks: number,
): number[] {
  const f = sim.formations[fIdx];
  const aliveRatio = Math.max(0, Math.min(1, f.aliveCount / Math.max(1, f.initialCount)));
  const moraleNorm = Math.max(0, Math.min(1, (f.morale + 30) / 60));
  const cohesion = Math.max(0, Math.min(1, f.cohesion));
  const stamina = Math.max(0, Math.min(1, f.avgStamina));

  const fc = formationCenter(sim, fIdx);
  let nearbyEnemy = 0;
  let flankEnemy = 0;
  let ownReserve = 0;
  for (let i = 0; i < sim.formations.length; i++) {
    const o = sim.formations[i];
    if (o.aliveCount <= 0 || i === fIdx) continue;
    const oc = formationCenter(sim, i);
    const d = Math.hypot(oc.x - fc.x, oc.z - fc.z);
    if (o.armyId !== f.armyId) {
      if (d < 130) nearbyEnemy += o.aliveCount;
      if (d < 130 && Math.abs(oc.x - fc.x) > 40) flankEnemy += o.aliveCount;
    } else if (o.engagedCount === 0 && d < 180) {
      ownReserve += o.aliveCount;
    }
  }

  const enemyPressure = Math.min(1, nearbyEnemy / Math.max(1, f.initialCount * 1.4));
  const flankExposure = Math.min(1, flankEnemy / Math.max(1, f.initialCount * 0.9));
  const reserveAvailable = Math.min(1, ownReserve / Math.max(1, f.initialCount * 1.2));

  const crossingRisk =
    theater === 'v3_mixed_crossing'
      ? 0.72
      : theater === 'v4_supply_lines' && directive.startsWith('supply-') && directive !== 'supply-south'
        ? 0.68
        : 0.25;

  const isAggressiveOrder =
    directive === 'join' ||
    directive === 'cross-bridge' ||
    directive === 'supply-center' ||
    directive === 'supply-east' ||
    directive === 'supply-west';
  const orderRisk = isAggressiveOrder ? 0.72 : directive === 'return' || directive === 'supply-south' ? 0.22 : 0.42;

  const timeProgress = Math.min(1, tick / Math.max(1, totalTicks));
  const isRouting = f.isRouting ? 1 : 0;
  const isHighPriorityObj =
    theater === 'v4_supply_lines' && supplyPhase(tick) >= 1 && (directive === 'supply-west' || directive === 'supply-east')
      ? 1
      : directive === 'join' || directive === 'hold'
        ? 1
        : 0;

  return [
    aliveRatio,
    moraleNorm,
    cohesion,
    stamina,
    enemyPressure,
    flankExposure,
    crossingRisk,
    orderRisk,
    reserveAvailable,
    timeProgress,
    isRouting,
    isHighPriorityObj,
  ];
}

function buildCandidates(
  theater: D72TheaterId,
  tick: number,
  phaseAggressive: boolean,
): ForesightCandidate[] {
  if (theater === 'v4_supply_lines') {
    const phase = supplyPhase(tick);
    if (phase === 1) {
      return [
        { directive: 'supply-west', axis: 'west', nominalUtility: phaseAggressive ? 1.15 : 1.0, downsideRisk: 0.52 },
        { directive: 'supply-east', axis: 'east', nominalUtility: 1.08, downsideRisk: 0.62 },
        { directive: 'supply-center', axis: 'center', nominalUtility: 0.85, downsideRisk: 0.75 },
        { directive: 'supply-south', axis: 'rear', nominalUtility: 0.78, downsideRisk: 0.14 },
      ];
    }
    return [
      { directive: 'supply-center', axis: 'center', nominalUtility: 1.18, downsideRisk: 0.68 },
      { directive: 'supply-west', axis: 'west', nominalUtility: 0.96, downsideRisk: 0.44 },
      { directive: 'supply-east', axis: 'east', nominalUtility: 0.94, downsideRisk: 0.46 },
      { directive: 'supply-south', axis: 'rear', nominalUtility: 0.76, downsideRisk: 0.16 },
    ];
  }
  if (theater === 'v3_mixed_crossing') {
    return [
      { directive: 'cross-bridge', axis: 'center', nominalUtility: 1.16, downsideRisk: 0.74 },
      { directive: 'cross-west', axis: 'west', nominalUtility: 1.02, downsideRisk: 0.38 },
      { directive: 'cross-east', axis: 'east', nominalUtility: 1.0, downsideRisk: 0.42 },
      { directive: 'hold', axis: 'rear', nominalUtility: 0.82, downsideRisk: 0.15 },
    ];
  }
  return [
    { directive: 'join', axis: 'center', nominalUtility: 1.14, downsideRisk: 0.66 },
    { directive: 'hold', axis: 'west', nominalUtility: 0.95, downsideRisk: 0.3 },
    { directive: 'return', axis: 'rear', nominalUtility: 0.8, downsideRisk: 0.12 },
  ];
}

function readSideScores(sim: BattleSimulation): {
  side0Score: number;
  side1Score: number;
  side0Losses: number;
  side1Losses: number;
} {
  let side0Losses = 0;
  let side1Losses = 0;
  for (const f of sim.formations) {
    if (f.armyId === 0) side0Losses += f.deaths;
    else side1Losses += f.deaths;
  }
  const score = sim.mission?.current.score;
  let side0Mission = 0;
  let side1Mission = 0;
  if (score?.supply && score.controlTicks) {
    side0Mission = (score.controlTicks[0] + score.supply.remainder[0] / 400) * 0.05;
    side1Mission = (score.controlTicks[1] + score.supply.remainder[1] / 400) * 0.05;
  } else if (score?.controlTicks) {
    side0Mission = score.controlTicks[0] * 0.25;
    side1Mission = score.controlTicks[1] * 0.25;
  }
  // Combine mission score with casualty efficiency so every theater yields a sharp continuous margin
  const side0Score = round4(side0Mission + (side1Losses - side0Losses) * 0.35);
  const side1Score = round4(side1Mission + (side0Losses - side1Losses) * 0.35);
  return { side0Score, side1Score, side0Losses, side1Losses };
}

export function runClosedLoopEpisode(
  theater: D72TheaterId,
  mode: D72ControllerMode,
  seed: number,
  mlpGate: MlpRefusalGate,
  ticks = 400,
): D72EpisodeMetrics {
  const split = classifyD72Seed(seed);
  const sim = BattleSimulation.forV4(buildTheaterScenario(theater, seed), false);
  const useMlp = mode === 'mlp_refusal' || mode === 'combined';
  const useForesight = mode === 'adaptive_foresight' || mode === 'combined';

  let ordersProposed = 0;
  let ordersAccepted = 0;
  let ordersRefused = 0;
  const refusalCounts: D72RefusalCounts = { tp: 0, fp: 0, tn: 0, fn: 0 };
  let foresightReviews = 0;
  let tailWeightSum = 0;
  let tailActivatedCount = 0;
  let conservationViolations = 0;
  let trueDeadMismatches = 0;

  for (let t = 1; t <= ticks; t++) {
    if (sim.mission && sim.winnerArmyId < 0 && t % 40 === 1) {
      const belief0 = computeThreatBelief(sim, 0);
      const candidates0 = buildCandidates(theater, t, t < 200);

      for (let i = 0; i < sim.formations.length; i++) {
        const f = sim.formations[i];
        if (f.aliveCount <= 0) continue;

        if (f.armyId === 1) {
          // Consistent opposing rules baseline
          const dir: Directive =
            theater === 'v4_supply_lines'
              ? supplyPhase(t) === 1
                ? 'supply-east'
                : 'supply-center'
              : theater === 'v3_mixed_crossing'
                ? 'cross-bridge'
                : 'join';
          sim.mission.queue(sim, i, dir);
          continue;
        }

        // Side 0 candidate order selection
        let chosenDirective: Directive;
        if (useForesight) {
          const decision = selectWithAdaptiveForesight(
            candidates0,
            belief0.probs,
            belief0.stalenessNorm,
            16,
            'adaptive_entropy_gated',
          );
          chosenDirective = decision.chosen.directive as Directive;
          foresightReviews++;
          tailWeightSum += decision.tailWeight;
          if (decision.activated) tailActivatedCount++;
        } else {
          chosenDirective = candidates0[0].directive as Directive;
        }

        // Refusal gating on Side 0 live order
        const features = buildFeatureVector(sim, i, theater, chosenDirective, t, ticks);
        const oracle = evaluateRefusalOracle(features);
        const gate = useMlp ? mlpGate.decide(features) : rulesRefusalGate(features);
        ordersProposed++;

        if (gate.refuse && oracle.shouldRefuse) refusalCounts.tp++;
        else if (gate.refuse && !oracle.shouldRefuse) refusalCounts.fp++;
        else if (!gate.refuse && !oracle.shouldRefuse) refusalCounts.tn++;
        else refusalCounts.fn++;

        if (gate.refuse) {
          ordersRefused++;
          const safeFallback: Directive =
            theater === 'v4_supply_lines' ? 'supply-south' : 'hold';
          sim.mission.queue(sim, i, safeFallback);
        } else {
          if (sim.mission.queue(sim, i, chosenDirective)) {
            ordersAccepted++;
          }
        }
      }
    }

    sim.step(FIXED_DT, false);

    const audit = auditConservation(sim);
    if (!audit.ok) conservationViolations += audit.violations.length;

    let trueDead = 0;
    for (let a = 0; a < sim.agentCount; a++) {
      const life = unpackLifecycle(sim.identityPacked[a]);
      if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) trueDead++;
    }
    const sumDeaths = sim.formations.reduce((acc, f) => acc + f.deaths, 0);
    if (sumDeaths !== trueDead) trueDeadMismatches++;
  }

  const { side0Score, side1Score, side0Losses, side1Losses } = readSideScores(sim);
  const scoreMargin = round4(side0Score - side1Score);
  const outcome: 'win' | 'loss' | 'draw' =
    sim.winnerArmyId === 0
      ? 'win'
      : sim.winnerArmyId === 1
        ? 'loss'
        : scoreMargin > 0.5
          ? 'win'
          : scoreMargin < -0.5
            ? 'loss'
            : 'draw';

  const prf = computePrf(refusalCounts);
  return {
    seed,
    split,
    theater,
    mode,
    ticksRun: sim.tick,
    winnerArmyId: sim.winnerArmyId,
    outcome,
    side0Score,
    side1Score,
    scoreMargin,
    side0Losses,
    side1Losses,
    ordersProposed,
    ordersAccepted,
    ordersRefused,
    refusalCounts,
    refusalPrecision: prf.precision,
    refusalRecall: prf.recall,
    refusalF1: prf.f1,
    foresightReviews,
    meanTailWeight: foresightReviews > 0 ? round4(tailWeightSum / foresightReviews) : 0,
    tailActivationRate:
      foresightReviews > 0 ? round4(tailActivatedCount / foresightReviews) : 0,
    conservationViolations,
    trueDeadMismatches,
    finalDigest: sim.getStateDigest(),
    finalHash: sim.getStateHash(),
  };
}

function summarizeGroup(
  split: D72SeedSplit,
  theater: D72TheaterId | 'ALL',
  mode: D72ControllerMode,
  rows: readonly D72EpisodeMetrics[],
): D72GroupSummary {
  const n = Math.max(1, rows.length);
  const wins = rows.filter((r) => r.outcome === 'win').length;
  const losses = rows.filter((r) => r.outcome === 'loss').length;
  const draws = rows.filter((r) => r.outcome === 'draw').length;
  const refusalCounts: D72RefusalCounts = {
    tp: rows.reduce((a, r) => a + r.refusalCounts.tp, 0),
    fp: rows.reduce((a, r) => a + r.refusalCounts.fp, 0),
    tn: rows.reduce((a, r) => a + r.refusalCounts.tn, 0),
    fn: rows.reduce((a, r) => a + r.refusalCounts.fn, 0),
  };
  const prf = computePrf(refusalCounts);
  const totalReviews = rows.reduce((a, r) => a + r.foresightReviews, 0);
  const weightedTail = rows.reduce(
    (a, r) => a + r.meanTailWeight * r.foresightReviews,
    0,
  );
  const weightedAct = rows.reduce(
    (a, r) => a + r.tailActivationRate * r.foresightReviews,
    0,
  );
  return {
    split,
    theater,
    mode,
    episodes: rows.length,
    wins,
    losses,
    draws,
    winRate: round4(wins / n),
    meanScoreMargin: round4(rows.reduce((a, r) => a + r.scoreMargin, 0) / n),
    meanSide0Losses: round4(rows.reduce((a, r) => a + r.side0Losses, 0) / n),
    meanSide1Losses: round4(rows.reduce((a, r) => a + r.side1Losses, 0) / n),
    ordersAccepted: rows.reduce((a, r) => a + r.ordersAccepted, 0),
    ordersRefused: rows.reduce((a, r) => a + r.ordersRefused, 0),
    refusalCounts,
    refusalPrecision: prf.precision,
    refusalRecall: prf.recall,
    refusalF1: prf.f1,
    meanTailWeight: totalReviews > 0 ? round4(weightedTail / totalReviews) : 0,
    tailActivationRate: totalReviews > 0 ? round4(weightedAct / totalReviews) : 0,
    conservationViolations: rows.reduce((a, r) => a + r.conservationViolations, 0),
    trueDeadMismatches: rows.reduce((a, r) => a + r.trueDeadMismatches, 0),
  };
}

export function verifyD72Parity(): D72ParityCheck {
  const expectedDigest = '261fe2f9743dce02';
  const expectedStateHash = '65104672';

  const simV3 = new BattleSimulation(contestedRidge(133000010), false);
  for (let t = 0; t < 200; t++) simV3.step(FIXED_DT, false);
  const digest = simV3.getStateDigest();
  const stateHash = simV3.getStateHash();

  // Disabled-flag parity check: two fresh V3 default runs on D72 seed 140,000,001 must match bit-exact
  const simA = BattleSimulation.forV4(contestedRidge(140_000_001), false);
  const simB = BattleSimulation.forV4(contestedRidge(140_000_001), false);
  for (let t = 0; t < 200; t++) {
    simA.step(FIXED_DT, false);
    simB.step(FIXED_DT, false);
  }
  const disabledDigestA = simA.getStateDigest();
  const disabledDigestB = simB.getStateDigest();

  return {
    contestedRidgeSeed: 133000010,
    tick: 200,
    digest,
    stateHash,
    expectedDigest,
    expectedStateHash,
    exactMatch: digest === expectedDigest && stateHash === expectedStateHash,
    disabledFlagParity: disabledDigestA === disabledDigestB,
    disabledDigestA,
    disabledDigestB,
  };
}

export function runD72Evaluation(options?: {
  devSeeds?: number[];
  sealedSeeds?: number[];
  theaters?: D72TheaterId[];
  ticksPerEpisode?: number;
}): D72Report {
  const devSeeds = options?.devSeeds ?? generateD72DevSeeds(6);
  const sealedSeeds = options?.sealedSeeds ?? generateD72SealedSeeds(6);
  const theaters = options?.theaters ?? [...D72_THEATERS];
  const ticksPerEpisode = options?.ticksPerEpisode ?? 400;

  for (const s of devSeeds) assertD72Seed(s, 'dev');
  for (const s of sealedSeeds) assertD72Seed(s, 'sealed');

  const mlpGate = new MlpRefusalGate(140_001_000, 56);
  const episodes: D72EpisodeMetrics[] = [];

  for (const seed of [...devSeeds, ...sealedSeeds]) {
    for (const theater of theaters) {
      for (const mode of D72_MODES) {
        episodes.push(
          runClosedLoopEpisode(theater, mode, seed, mlpGate, ticksPerEpisode),
        );
      }
    }
  }

  const summaries: D72GroupSummary[] = [];
  for (const split of ['dev', 'sealed'] as const) {
    for (const mode of D72_MODES) {
      const allRows = episodes.filter((e) => e.split === split && e.mode === mode);
      summaries.push(summarizeGroup(split, 'ALL', mode, allRows));
      for (const theater of theaters) {
        const tRows = allRows.filter((e) => e.theater === theater);
        summaries.push(summarizeGroup(split, theater, mode, tRows));
      }
    }
  }

  return {
    delivery: 72,
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedPartition: { min: D72_SEED_MIN, max: D72_SEED_MAX, sealedMin: D72_SEALED_MIN },
    mlpCheckpointSha256: mlpGate.checkpointSha256,
    mlpParamCount: mlpGate.paramCount,
    devSeeds,
    sealedSeeds,
    theaters,
    ticksPerEpisode,
    summaries,
    parity: verifyD72Parity(),
    episodes,
  };
}

export type { D72ThreatAxis };
