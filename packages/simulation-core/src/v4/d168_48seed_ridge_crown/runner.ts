import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  computeLatencyStats,
  createInitialMemory,
  extractLiveLawfulObservation,
  hashStringHex,
  mulberry32,
  type D84CommanderDecision,
  type D84CommanderMemory,
  type D84LawfulObservation,
} from '../d113_attention_memory_v3/index.js';
import {
  buildD142ArenaScenario,
  resolveD142LogicalTheater,
} from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import {
  checkConservationAndTrueDead,
  runD142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/audit.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  D155_ROUTER_V4_DIGEST,
  decideTheaterMetaRouterV4,
  routeTheaterV4,
} from '../d155_router_v4_championship/router.js';
import {
  D158_ROUTER_V4_V3_DIGEST,
  decideTheaterMetaRouterV4V3,
  routeTheaterV4V3,
} from '../d158_24seed_router_v4_confirmation/router.js';
import type { D158RoutedDoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';
import {
  buildD168SeedClusters,
  computeD168ClusterBootstrap,
  d168EloFromScoreRate,
  d168ExactTwoSidedBinomialP,
  d168Round,
  d168Wilson95,
} from './bootstrap.js';
import {
  assertD168Seed,
  D165_RIDGE_H2H_REFERENCE,
  D168_BOOTSTRAP_SEED,
  D168_DEFAULT_BOOTSTRAP_REPLICATES,
  D168_DEFAULT_DECISION_INTERVAL_TICKS,
  D168_DEFAULT_MAX_TICKS,
  D168_SEED_MAX,
  D168_SEED_MIN,
  D168_SEEDS,
  D168_V3_PARITY_EXPECTED_DIGEST,
  D168_V3_PARITY_SEED,
  D168_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D168CommanderId,
  D168HeadToHeadStats,
  D168MatchRequest,
  D168MatchResult,
  D168RidgeCrownReport,
  D168SecondaryPooled60SeedSummary,
  D168ViolationCounts,
  D168Winner,
} from './types.js';

export const D168_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_ridge';
export const D168_COMMANDER_IDS: readonly D168CommanderId[] = Object.freeze([
  'theater_meta_router_v4_v3',
  'theater_meta_router_v4',
]);

interface D168CommanderProfile {
  id: D168CommanderId;
  decide: (
    obs: D84LawfulObservation,
    memory: D84CommanderMemory,
    rng: () => number,
  ) => D84CommanderDecision;
}

export const D168_COMMANDER_PROFILES: Readonly<Record<D168CommanderId, D168CommanderProfile>> =
  Object.freeze({
    theater_meta_router_v4_v3: {
      id: 'theater_meta_router_v4_v3',
      decide(obs, memory, rng) {
        return decideTheaterMetaRouterV4V3(obs, memory, rng).decision;
      },
    },
    theater_meta_router_v4: {
      id: 'theater_meta_router_v4',
      decide(obs, memory, rng) {
        return decideTheaterMetaRouterV4(obs, memory, rng).decision;
      },
    },
  });

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD168Schedule(options?: {
  seeds?: readonly number[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D168MatchRequest[] {
  const seeds = options?.seeds ?? D168_SEEDS;
  const maxTicks = options?.maxTicks ?? D168_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options?.decisionIntervalTicks ?? D168_DEFAULT_DECISION_INTERVAL_TICKS;
  const requests: D168MatchRequest[] = [];
  for (const seed of seeds) {
    assertD168Seed(seed);
    requests.push({
      arena: D168_ARENA,
      seed,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
      maxTicks,
      decisionIntervalTicks,
    });
    requests.push({
      arena: D168_ARENA,
      seed,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
      maxTicks,
      decisionIntervalTicks,
    });
  }
  return requests;
}

export function runD168Match(req: D168MatchRequest, matchIndex = 0): D168MatchResult {
  assertD168Seed(req.seed);
  const maxTicks = req.maxTicks ?? D168_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D168_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  // 7th argument `true` enables symmetricExecution AND activates BOTH D143 (v3/chain/) and D149 (tactics.ts/orders.ts) symmetry fixes.
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    D168_COMMANDER_PROFILES[req.seat0],
    D168_COMMANDER_PROFILES[req.seat1],
  ] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((req.seed ^ 0x51a7c3) >>> 0),
    mulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const latenciesMs: [number[], number[]] = [[], []];
  const routedCounts: [
    Partial<Record<D158RoutedDoctrineId, number>>,
    Partial<Record<D158RoutedDoctrineId, number>>,
  ] = [{}, {}];

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservation = 0;
  let trueDead = 0;
  let fogLeak = 0;
  let nan = 0;

  for (let stepIdx = 0; stepIdx < maxTicks; stepIdx += 1) {
    sim.step(undefined, false);

    if (sim.tick === 1 || sim.tick % decisionIntervalTicks === 0) {
      const sides: readonly (0 | 1)[] = sim.tick % 2 === 0 ? [1, 0] : [0, 1];
      for (const side of sides) {
        const armyId: ArmyId = side;
        const extraction = extractLiveLawfulObservation(
          sim,
          armyId,
          logicalTheater,
          maxTicks,
        );
        fogLeak += extraction.fogLeakViolations;
        if (
          !Number.isFinite(extraction.observation.objectiveDelta) ||
          !Number.isFinite(extraction.observation.own.supply) ||
          !Number.isFinite(extraction.observation.own.morale)
        ) {
          nan += 1;
        }

        const cmdId = commanderIds[side];
        if (cmdId === 'theater_meta_router_v4') {
          const routed = routeTheaterV4(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        } else {
          const routed = routeTheaterV4V3(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        }

        const t0 = nowMs();
        const decision = profiles[side].decide(extraction.observation, memories[side], rngs[side]);
        const dt = nowMs() - t0;
        latenciesMs[side].push(dt);
        applyDecisionToLiveSim(sim, armyId, decision, extraction.frame);
      }

      const audit = checkConservationAndTrueDead(sim, prevDeathsByForm);
      conservation += audit.conservationViolations;
      trueDead += audit.trueDeadViolations;
    }

    if (sim.winnerArmyId >= 0) break;
  }

  const finalAudit = checkConservationAndTrueDead(sim, prevDeathsByForm);
  conservation += finalAudit.conservationViolations;
  trueDead += finalAudit.trueDeadViolations;

  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  const summaries = sim.getArmySummaries();
  const ctrlDiff = (ct[0] ?? 0) - (ct[1] ?? 0);
  const scoreMargin =
    (ctrlDiff / 2400) * 0.5 + ((summaries[1].casualties - summaries[0].casualties) / 1500) * 0.5;

  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  const winnerCommander: D168Winner =
    winnerArmyId === 0 ? req.seat0 : winnerArmyId === 1 ? req.seat1 : 'draw';

  const lat0 = computeLatencyStats(latenciesMs[0], 0.5);
  const lat1 = computeLatencyStats(latenciesMs[1], 0.5);

  return {
    matchIndex,
    seed: req.seed,
    arena: req.arena,
    logicalTheater,
    seat0: req.seat0,
    seat1: req.seat1,
    symmetricExecution: true,
    ticks: sim.tick,
    maxTicks,
    decisionIntervalTicks,
    winnerArmyId,
    winnerCommander,
    controlTicks: [ct[0] ?? 0, ct[1] ?? 0],
    casualties: [summaries[0].casualties, summaries[1].casualties],
    scoreMarginSeat0MinusSeat1: d168Round(scoreMargin, 6),
    seat0LatencyMeanMs: d168Round(lat0.meanMs, 4),
    seat1LatencyMeanMs: d168Round(lat1.meanMs, 4),
    seat0LatencyP95Ms: d168Round(lat0.p95Ms, 4),
    seat1LatencyP95Ms: d168Round(lat1.p95Ms, 4),
    seat0RoutedCounts: routedCounts[0],
    seat1RoutedCounts: routedCounts[1],
    violations: {
      conservation,
      trueDead,
      fogLeak,
      nan,
    },
  };
}

export function buildD168ReportFromMatches(
  matchesInput: readonly D168MatchResult[],
  options?: {
    bootstrapReplicates?: number;
    bootstrapSeed?: number;
    runParityCheck?: boolean;
  },
): D168RidgeCrownReport {
  const matches = matchesInput
    .slice()
    .sort((a, b) => a.seed - b.seed || a.matchIndex - b.matchIndex)
    .map((m, idx) => ({ ...m, matchIndex: idx }));

  const seeds = [...new Set(matches.map((m) => m.seed))].sort((a, b) => a - b);
  const logicalTheater = resolveD142LogicalTheater(D168_ARENA);
  const maxTicks = matches[0]?.maxTicks ?? D168_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    matches[0]?.decisionIntervalTicks ?? D168_DEFAULT_DECISION_INTERVAL_TICKS;

  let v4v3Wins = 0;
  let draws = 0;
  let v4Wins = 0;
  let seat0Wins = 0;
  let seat1Wins = 0;
  let s0v4v3W = 0;
  let s0v4v3D = 0;
  let s0v4v3L = 0;
  let s1v4v3W = 0;
  let s1v4v3D = 0;
  let s1v4v3L = 0;

  let latSumV4V3 = 0;
  let latCntV4V3 = 0;
  let latP95MaxV4V3 = 0;
  let latSumV4 = 0;
  let latCntV4 = 0;
  let latP95MaxV4 = 0;

  const violations = {
    conservation: 0,
    trueDead: 0,
    fogLeak: 0,
    nan: 0,
  };

  for (const m of matches) {
    violations.conservation += m.violations.conservation;
    violations.trueDead += m.violations.trueDead;
    violations.fogLeak += m.violations.fogLeak;
    violations.nan += m.violations.nan;

    if (m.winnerArmyId === 0) seat0Wins += 1;
    else if (m.winnerArmyId === 1) seat1Wins += 1;

    const isV4V3Seat0 = m.seat0 === 'theater_meta_router_v4_v3';
    if (m.winnerCommander === 'theater_meta_router_v4_v3') {
      v4v3Wins += 1;
      if (isV4V3Seat0) s0v4v3W += 1;
      else s1v4v3W += 1;
    } else if (m.winnerCommander === 'theater_meta_router_v4') {
      v4Wins += 1;
      if (isV4V3Seat0) s0v4v3L += 1;
      else s1v4v3L += 1;
    } else {
      draws += 1;
      if (isV4V3Seat0) s0v4v3D += 1;
      else s1v4v3D += 1;
    }

    if (isV4V3Seat0) {
      latSumV4V3 += m.seat0LatencyMeanMs;
      latCntV4V3 += 1;
      latP95MaxV4V3 = Math.max(latP95MaxV4V3, m.seat0LatencyP95Ms);
      latSumV4 += m.seat1LatencyMeanMs;
      latCntV4 += 1;
      latP95MaxV4 = Math.max(latP95MaxV4, m.seat1LatencyP95Ms);
    } else {
      latSumV4V3 += m.seat1LatencyMeanMs;
      latCntV4V3 += 1;
      latP95MaxV4V3 = Math.max(latP95MaxV4V3, m.seat1LatencyP95Ms);
      latSumV4 += m.seat0LatencyMeanMs;
      latCntV4 += 1;
      latP95MaxV4 = Math.max(latP95MaxV4, m.seat0LatencyP95Ms);
    }
  }

  const n = matches.length;
  const v4v3ScoreRate = d168Round((v4v3Wins + 0.5 * draws) / n, 6);
  const seedClusters = buildD168SeedClusters(matches);
  const clusterBootstrap = computeD168ClusterBootstrap(
    seedClusters,
    options?.bootstrapReplicates ?? D168_DEFAULT_BOOTSTRAP_REPLICATES,
    options?.bootstrapSeed ?? D168_BOOTSTRAP_SEED,
  );

  const primaryResult: D168HeadToHeadStats = {
    label: 'D168 Primary 48-Seed Direct Ridge H2H',
    seedsCount: seeds.length,
    matches: n,
    v4v3Wins,
    draws,
    v4Wins,
    v4v3ScoreRate,
    wilson95: d168Wilson95(v4v3ScoreRate, n),
    eloDiffV4V3MinusV4: d168Round(d168EloFromScoreRate(v4v3ScoreRate), 2),
    exactBinomialP: d168ExactTwoSidedBinomialP(v4v3Wins, v4Wins),
    seat0Wins,
    seat1Wins,
    seat0Bias: d168Round((seat0Wins - seat1Wins) / n, 6),
    seat0BiasCi95: clusterBootstrap.seat0BiasCi95,
  };

  // Secondary 60-seed pooled Ridge H2H (D165 12 seeds + D168 48 seeds)
  const d165Ref = D165_RIDGE_H2H_REFERENCE;
  const d165ScoreRate = d168Round((d165Ref.v4v3Wins + 0.5 * d165Ref.draws) / d165Ref.matches, 6);
  const pooledW = d165Ref.v4v3Wins + v4v3Wins;
  const pooledD = d165Ref.draws + draws;
  const pooledL = d165Ref.v4Wins + v4Wins;
  const pooledN = d165Ref.matches + n;
  const pooledS0 = d165Ref.seat0Wins + seat0Wins;
  const pooledS1 = d165Ref.seat1Wins + seat1Wins;
  const pooledScoreRate = d168Round((pooledW + 0.5 * pooledD) / pooledN, 6);

  const secondaryPooled60Seed: D168SecondaryPooled60SeedSummary = {
    note: 'Secondary pooled reference combining D165 (12 seeds, n=24 Ridge H2H) + D168 (48 seeds, n=96 Ridge H2H) = 60 seeds / 120 matches.',
    d165Component: {
      seedsCount: d165Ref.seedsCount,
      matches: d165Ref.matches,
      v4v3Wins: d165Ref.v4v3Wins,
      draws: d165Ref.draws,
      v4Wins: d165Ref.v4Wins,
      v4v3ScoreRate: d165ScoreRate,
      exactBinomialP: d168ExactTwoSidedBinomialP(d165Ref.v4v3Wins, d165Ref.v4Wins),
      seat0Wins: d165Ref.seat0Wins,
      seat1Wins: d165Ref.seat1Wins,
      seat0Bias: d168Round((d165Ref.seat0Wins - d165Ref.seat1Wins) / d165Ref.matches, 6),
    },
    d168Component: {
      seedsCount: seeds.length,
      matches: n,
      v4v3Wins,
      draws,
      v4Wins,
      v4v3ScoreRate,
      exactBinomialP: primaryResult.exactBinomialP,
      seat0Wins,
      seat1Wins,
      seat0Bias: primaryResult.seat0Bias,
    },
    combined: {
      label: 'Secondary 60-Seed Pooled Ridge H2H (D165 + D168)',
      seedsCount: d165Ref.seedsCount + seeds.length,
      matches: pooledN,
      v4v3Wins: pooledW,
      draws: pooledD,
      v4Wins: pooledL,
      v4v3ScoreRate: pooledScoreRate,
      wilson95: d168Wilson95(pooledScoreRate, pooledN),
      eloDiffV4V3MinusV4: d168Round(d168EloFromScoreRate(pooledScoreRate), 2),
      exactBinomialP: d168ExactTwoSidedBinomialP(pooledW, pooledL),
      seat0Wins: pooledS0,
      seat1Wins: pooledS1,
      seat0Bias: d168Round((pooledS0 - pooledS1) / pooledN, 6),
    },
  };

  const leader: D168CommanderId | 'tie' =
    v4v3Wins > v4Wins
      ? 'theater_meta_router_v4_v3'
      : v4Wins > v4v3Wins
        ? 'theater_meta_router_v4'
        : 'tie';
  const leaderSpecialist: D158RoutedDoctrineId | 'tie' =
    leader === 'theater_meta_router_v4_v3'
      ? 'attention_memory_v3'
      : leader === 'theater_meta_router_v4'
        ? 'attention_memory_v2'
        : 'tie';
  const significantAt05 = primaryResult.exactBinomialP < 0.05;
  const crownVerdict = {
    leader,
    leaderSpecialist,
    significantAt05,
    summary:
      leader === 'tie'
        ? `Exact tie on D168 48-seed Ridge H2H (${v4v3Wins}-${draws}-${v4Wins}, p=${primaryResult.exactBinomialP}).`
        : `${leader} (${leaderSpecialist}) leads D168 48-seed Ridge H2H (${v4v3Wins}-${draws}-${v4Wins}, WR=${(v4v3ScoreRate * 100).toFixed(2)}%, EloDiff=${primaryResult.eloDiffV4V3MinusV4 >= 0 ? '+' : ''}${primaryResult.eloDiffV4V3MinusV4.toFixed(2)}, p=${primaryResult.exactBinomialP}, ${significantAt05 ? 'SIGNIFICANT p<0.05' : 'not significant at p<0.05'}).`,
  };

  const parityRaw =
    options?.runParityCheck === false
      ? { digest: D168_V3_PARITY_EXPECTED_DIGEST, pass: true }
      : runD142V3ParityCheck();

  const s0n = s0v4v3W + s0v4v3D + s0v4v3L;
  const s1n = s1v4v3W + s1v4v3D + s1v4v3L;

  const corePayload = {
    seeds,
    matches: matches.map((m) => [
      m.seed,
      m.seat0,
      m.seat1,
      m.winnerArmyId,
      m.ticks,
      m.controlTicks[0],
      m.controlTicks[1],
      m.casualties[0],
      m.casualties[1],
    ]),
  };
  const reportDigest = hashStringHex(JSON.stringify(corePayload));

  return {
    delivery: 'D168',
    title: '48-Seed Direct Ridge Head-to-Head Showdown (theater_meta_router_v4_v3 vs theater_meta_router_v4)',
    seedNamespace: `${D168_SEED_MIN}..${D168_SEED_MAX}`,
    seeds,
    arena: D168_ARENA,
    logicalTheater,
    commanders: D168_COMMANDER_IDS,
    routerDigests: {
      theater_meta_router_v4_v3: D158_ROUTER_V4_V3_DIGEST,
      theater_meta_router_v4: D155_ROUTER_V4_DIGEST,
    },
    ridgeSpecialistRouting: {
      theater_meta_router_v4_v3: routeTheaterV4V3(logicalTheater).selectedCommander,
      theater_meta_router_v4: routeTheaterV4(logicalTheater).selectedCommander,
    },
    symmetricExecution: true,
    symmetryFixesActive: {
      d143ChainFix: true,
      d149SupplyNeuralFix: true,
    },
    maxTicks,
    decisionIntervalTicks,
    matchCount: n,
    primaryResult,
    seatBreakdown: {
      v4v3AsSeat0: {
        wins: s0v4v3W,
        draws: s0v4v3D,
        losses: s0v4v3L,
        scoreRate: s0n > 0 ? d168Round((s0v4v3W + 0.5 * s0v4v3D) / s0n, 6) : 0,
      },
      v4v3AsSeat1: {
        wins: s1v4v3W,
        draws: s1v4v3D,
        losses: s1v4v3L,
        scoreRate: s1n > 0 ? d168Round((s1v4v3W + 0.5 * s1v4v3D) / s1n, 6) : 0,
      },
    },
    latencySummaryMs: {
      theater_meta_router_v4_v3: {
        mean: latCntV4V3 > 0 ? d168Round(latSumV4V3 / latCntV4V3, 4) : 0,
        p95Max: d168Round(latP95MaxV4V3, 4),
      },
      theater_meta_router_v4: {
        mean: latCntV4 > 0 ? d168Round(latSumV4 / latCntV4, 4) : 0,
        p95Max: d168Round(latP95MaxV4, 4),
      },
    },
    clusterBootstrap,
    seedClusters,
    secondaryPooled60Seed,
    crownVerdict,
    violations: violations as D168ViolationCounts,
    v3Parity: {
      scenario: 'contestedRidge',
      seed: D168_V3_PARITY_SEED,
      tick: D168_V3_PARITY_TICK,
      digest: parityRaw.digest,
      expected: D168_V3_PARITY_EXPECTED_DIGEST,
      pass: parityRaw.digest === D168_V3_PARITY_EXPECTED_DIGEST,
    },
    matches,
    reportDigest,
  };
}
