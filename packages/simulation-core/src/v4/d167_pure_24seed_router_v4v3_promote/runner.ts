import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { exactTwoSidedBinomialP } from '../d130_router_v2_tournament/report.js';
import {
  buildD142ArenaScenario,
  D142_TRUE_SYMMETRIC_ARENAS,
  resolveD142LogicalTheater,
} from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import {
  checkConservationAndTrueDead,
  runD142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/audit.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  D158_ROUTER_V4_V3_DIGEST,
  getD158CommanderProfile,
  routeTheaterV4V3,
} from '../d158_24seed_router_v4_confirmation/router.js';
import type { D158RouterV4V3DoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';
import {
  buildD167SeedClusterSummaries,
  round2,
  round4,
  round6,
  runD167PureSeedClusterBootstrap,
  scoreRateToEloDiff,
  wilsonCi95,
} from './bootstrap.js';
import {
  assertD167Seed,
  D167_BOOTSTRAP_SEED,
  D167_DEFAULT_BOOTSTRAP_REPLICATES,
  D167_DEFAULT_DECISION_INTERVAL_TICKS,
  D167_DEFAULT_MAX_TICKS,
  D167_SEEDS,
  D167_V3_PARITY_EXPECTED_DIGEST,
  D167_V3_PARITY_SEED,
  D167_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D167ArenaSummary,
  D167MatchRequest,
  D167MatchResult,
  D167PromotionGate,
  D167PromotionReport,
  D167SecondaryPooled48SeedSummary,
  D167ViolationCounts,
  D167Winner,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD167Schedule(options?: {
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
}): D167MatchRequest[] {
  const seeds = options?.seeds ?? D167_SEEDS;
  const arenas = options?.arenas ?? D142_TRUE_SYMMETRIC_ARENAS;
  const requests: D167MatchRequest[] = [];
  for (const seed of seeds) {
    assertD167Seed(seed);
    for (const arena of arenas) {
      requests.push({
        arena,
        seed,
        seat0: 'theater_meta_router_v4_v3',
        seat1: 'rules_baseline',
      });
      requests.push({
        arena,
        seed,
        seat0: 'rules_baseline',
        seat1: 'theater_meta_router_v4_v3',
      });
    }
  }
  return requests;
}

export function runD167Match(req: D167MatchRequest, matchIndex = 0): D167MatchResult {
  assertD167Seed(req.seed);
  const maxTicks = req.maxTicks ?? D167_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D167_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  // 7th arg `true` enables symmetricExecution with BOTH D143 and D149 fixes active.
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    getD158CommanderProfile(req.seat0),
    getD158CommanderProfile(req.seat1),
  ] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((req.seed ^ 0x51a7c3) >>> 0),
    mulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const latenciesMs: [number[], number[]] = [[], []];
  const routedCounts: [
    Partial<Record<D158RouterV4V3DoctrineId, number>>,
    Partial<Record<D158RouterV4V3DoctrineId, number>>,
  ] = [{}, {}];

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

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
        fogLeakViolations += extraction.fogLeakViolations;
        if (
          !Number.isFinite(extraction.observation.objectiveDelta) ||
          !Number.isFinite(extraction.observation.own.supply) ||
          !Number.isFinite(extraction.observation.own.morale)
        ) {
          nanViolations += 1;
        }

        if (commanderIds[side] === 'theater_meta_router_v4_v3') {
          const routed = routeTheaterV4V3(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        }

        const t0 = nowMs();
        const decision = profiles[side].decide(
          extraction.observation,
          memories[side],
          rngs[side],
        );
        const dt = nowMs() - t0;
        latenciesMs[side].push(dt);
        applyDecisionToLiveSim(sim, armyId, decision, extraction.frame);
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

  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  const summaries = sim.getArmySummaries();
  const ctrlDiff = (ct[0] ?? 0) - (ct[1] ?? 0);
  const scoreMargin =
    (ctrlDiff / 2400) * 0.5 + ((summaries[1].casualties - summaries[0].casualties) / 1500) * 0.5;
  const seat0Score = round6(ct[0] ?? 0);
  const seat1Score = round6(ct[1] ?? 0);

  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  const winnerSide: 0 | 1 | 'draw' =
    winnerArmyId === 0 ? 0 : winnerArmyId === 1 ? 1 : 'draw';
  const winner: D167Winner =
    winnerSide === 0 ? req.seat0 : winnerSide === 1 ? req.seat1 : 'draw';

  const routerV4V3Seat: 0 | 1 = req.seat0 === 'theater_meta_router_v4_v3' ? 0 : 1;
  const routerV4V3Outcome: 'win' | 'draw' | 'loss' =
    winnerSide === 'draw' ? 'draw' : winnerSide === routerV4V3Seat ? 'win' : 'loss';
  const routerV4V3Score: 0 | 0.5 | 1 =
    routerV4V3Outcome === 'win' ? 1 : routerV4V3Outcome === 'draw' ? 0.5 : 0;

  const margin = round6(scoreMargin);
  const routerV4V3Margin = routerV4V3Seat === 0 ? margin : round6(-margin);

  const meanMs = (arr: number[]): number =>
    arr.length === 0 ? 0 : round4(arr.reduce((a, b) => a + b, 0) / arr.length);

  return {
    matchIndex,
    seed: req.seed,
    arena: req.arena,
    logicalTheater,
    seat0: req.seat0,
    seat1: req.seat1,
    symmetricExecution: true,
    winner,
    winnerSide,
    routerV4V3Seat,
    routerV4V3Outcome,
    routerV4V3Score,
    margin,
    routerV4V3Margin,
    ticks: sim.tick,
    maxTicks,
    decisionIntervalTicks,
    seat0Score,
    seat1Score,
    seat0LatencyMeanMs: meanMs(latenciesMs[0]),
    seat1LatencyMeanMs: meanMs(latenciesMs[1]),
    seat0RoutedCounts: routedCounts[0],
    seat1RoutedCounts: routedCounts[1],
    violations: {
      conservation: conservationViolations,
      trueDead: trueDeadViolations,
      fogLeak: fogLeakViolations,
      nan: nanViolations,
    },
  };
}

export function aggregateD167Report(options: {
  matches: readonly D167MatchResult[];
  seeds?: readonly number[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
  bootstrapSeed?: number;
}): D167PromotionReport {
  const seeds = [...(options.seeds ?? D167_SEEDS)];
  const maxTicks = options.maxTicks ?? D167_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D167_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapReplicates =
    options.bootstrapReplicates ?? D167_DEFAULT_BOOTSTRAP_REPLICATES;
  const bootstrapSeed = options.bootstrapSeed ?? D167_BOOTSTRAP_SEED;

  const sortedMatches = [...options.matches].sort((a, b) => {
    if (a.seed !== b.seed) return a.seed - b.seed;
    if (a.arena !== b.arena) return a.arena.localeCompare(b.arena);
    return a.seat0.localeCompare(b.seat0);
  });

  const violations: D167ViolationCounts = {
    conservation: 0,
    trueDead: 0,
    fogLeak: 0,
    nan: 0,
  };
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let seat0Wins = 0;
  let seat1Wins = 0;
  let marginSum = 0;

  for (const m of sortedMatches) {
    if (m.routerV4V3Outcome === 'win') wins += 1;
    else if (m.routerV4V3Outcome === 'draw') draws += 1;
    else losses += 1;
    if (m.winnerSide === 0) seat0Wins += 1;
    else if (m.winnerSide === 1) seat1Wins += 1;
    marginSum += m.routerV4V3Margin;
    violations.conservation += m.violations.conservation;
    violations.trueDead += m.violations.trueDead;
    violations.fogLeak += m.violations.fogLeak;
    violations.nan += m.violations.nan;
  }

  const games = sortedMatches.length;
  const scoreRate = games > 0 ? round6((wins + 0.5 * draws) / games) : 0;
  const decisive = wins + losses;
  const decisiveWinRate = decisive > 0 ? round6(wins / decisive) : 0.5;
  const wilson95ScoreRate = wilsonCi95(wins + 0.5 * draws, games);
  const exactBinomialP = round6(exactTwoSidedBinomialP(wins, losses));
  const eloDiffVsRules = round2(scoreRateToEloDiff(scoreRate));
  const eloRulesAnchored = round2(1500 + eloDiffVsRules);
  const seat0Bias = games > 0 ? round4((seat0Wins - seat1Wins) / games) : 0;
  const meanRouterV4V3Margin = games > 0 ? round6(marginSum / games) : 0;

  const perSeedSummaries = buildD167SeedClusterSummaries(sortedMatches);
  const clusterBootstrap = runD167PureSeedClusterBootstrap(perSeedSummaries, {
    replicates: bootstrapReplicates,
    rngSeed: bootstrapSeed,
  });

  const byArena = {} as Record<D142TrueSymmetricArenaId, D167ArenaSummary>;
  for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
    const am = sortedMatches.filter((m) => m.arena === arena);
    let aW = 0, aD = 0, aL = 0, aS0 = 0, aS1 = 0, aMargin = 0;
    for (const m of am) {
      if (m.routerV4V3Outcome === 'win') aW += 1;
      else if (m.routerV4V3Outcome === 'draw') aD += 1;
      else aL += 1;
      if (m.winnerSide === 0) aS0 += 1;
      else if (m.winnerSide === 1) aS1 += 1;
      aMargin += m.routerV4V3Margin;
    }
    const aG = am.length;
    const aScore = aG > 0 ? round6((aW + 0.5 * aD) / aG) : 0;
    const aDec = aW + aL;
    const aEloDiff = round2(scoreRateToEloDiff(aScore));
    byArena[arena] = {
      arena,
      games: aG,
      wins: aW,
      draws: aD,
      losses: aL,
      scoreRate: aScore,
      decisiveWinRate: aDec > 0 ? round6(aW / aDec) : 0.5,
      wilson95ScoreRate: wilsonCi95(aW + 0.5 * aD, aG),
      exactBinomialP: round6(exactTwoSidedBinomialP(aW, aL)),
      eloDiffVsRules: aEloDiff,
      eloRulesAnchored: round2(1500 + aEloDiff),
      seat0Wins: aS0,
      seat1Wins: aS1,
      seat0Bias: aG > 0 ? round4((aS0 - aS1) / aG) : 0,
      meanRouterV4V3Margin: aG > 0 ? round6(aMargin / aG) : 0,
      clusterBootstrap: clusterBootstrap.byArena[arena],
    };
  }

  const gate1Pass = clusterBootstrap.overallRules1500EloCi95.lower > 1500;
  const gate2Pass = scoreRate > 0.5;
  const gate3Pass = exactBinomialP < 0.05 && wins > losses;
  const gatesCleared = [gate1Pass, gate2Pass, gate3Pass].filter(Boolean).length;
  const promotionGate: D167PromotionGate = {
    candidate: 'theater_meta_router_v4_v3',
    baseline: 'rules_baseline',
    verdict: gatesCleared === 3 ? 'PROMOTE' : 'HOLD',
    gatesCleared,
    totalAstraGates: 3,
    promotedCommander: gatesCleared === 3 ? 'theater_meta_router_v4_v3' : null,
    checks: [
      {
        name: 'gate1_rules1500_cluster_bootstrap_ci95_lower_gt_1500',
        pass: gate1Pass,
        value: `${eloRulesAnchored.toFixed(2)} [${clusterBootstrap.overallRules1500EloCi95.lower.toFixed(2)}, ${clusterBootstrap.overallRules1500EloCi95.upper.toFixed(2)}]`,
        threshold: 'CI95 lower > 1500.00',
      },
      {
        name: 'gate2_score_rate_gt_50pct',
        pass: gate2Pass,
        value: `${(scoreRate * 100).toFixed(2)}% [${(clusterBootstrap.overallWinRateCi95.lower * 100).toFixed(2)}%, ${(clusterBootstrap.overallWinRateCi95.upper * 100).toFixed(2)}%]`,
        threshold: '> 50.00%',
      },
      {
        name: 'gate3_exact_binomial_p_lt_005_vs_rules',
        pass: gate3Pass,
        value: `${wins}-${draws}-${losses} p=${exactBinomialP.toFixed(6)}`,
        threshold: 'p < 0.05 and W > L',
      },
    ],
  };

  const v3ParityRaw = runD142V3ParityCheck();
  const v3Parity = {
    scenario: 'contestedRidge',
    seed: D167_V3_PARITY_SEED,
    tick: D167_V3_PARITY_TICK,
    digest: v3ParityRaw.digest,
    expected: D167_V3_PARITY_EXPECTED_DIGEST,
    pass: v3ParityRaw.digest === D167_V3_PARITY_EXPECTED_DIGEST,
  };

  // Secondary 48-seed pooled reference (D158 fresh 12-seed + D165 12-seed + D167 24-seed = 288 H2H matches).
  const d158 = { seeds: 12, games: 72, wins: 31, draws: 13, losses: 28 };
  const d165 = { seeds: 12, games: 72, wins: 30, draws: 21, losses: 21 };
  const d167 = { seeds: seeds.length, games, wins, draws, losses };
  const gpG = d158.games + d165.games + d167.games;
  const gpW = d158.wins + d165.wins + d167.wins;
  const gpD = d158.draws + d165.draws + d167.draws;
  const gpL = d158.losses + d165.losses + d167.losses;
  const gpScore = gpG > 0 ? round6((gpW + 0.5 * gpD) / gpG) : 0;
  const gpDec = gpW + gpL;
  const gpEloDiff = round2(scoreRateToEloDiff(gpScore));
  const secondaryPooled48Seed: D167SecondaryPooled48SeedSummary = {
    note: 'Secondary reference only: exact sum of D158 fresh (12 seeds, verified from 158-24seed-router-v4-confirmation.zip) + D165 (12 seeds, verified from 165-elite-4way-router-v4-vs-v4v3.zip) + D167 (24 seeds). Primary D167 result is strictly the pure 24-seed promotion test above.',
    sourceDeliveries: ['D158', 'D165', 'D167'],
    totalSeeds: d158.seeds + d165.seeds + d167.seeds,
    totalH2HMatches: gpG,
    d158,
    d165,
    d167,
    wins: gpW,
    draws: gpD,
    losses: gpL,
    scoreRate: gpScore,
    decisiveWinRate: gpDec > 0 ? round6(gpW / gpDec) : 0.5,
    wilson95ScoreRate: wilsonCi95(gpW + 0.5 * gpD, gpG),
    exactBinomialP: round6(exactTwoSidedBinomialP(gpW, gpL)),
    eloDiffVsRules: gpEloDiff,
    eloRulesAnchored: round2(1500 + gpEloDiff),
  };

  const reportBase = {
    delivery: 'D167' as const,
    title:
      'Pure 24-Seed Single-Run Per-Seed Cluster-Bootstrap Promotion Test of theater_meta_router_v4_v3 vs rules_baseline',
    seedNamespace: '236000000-236999999' as const,
    seeds,
    arenas: D142_TRUE_SYMMETRIC_ARENAS,
    commanders: ['theater_meta_router_v4_v3', 'rules_baseline'] as const,
    routerV4V3Digest: D158_ROUTER_V4_V3_DIGEST,
    symmetricExecution: true as const,
    symmetryFixesActive: {
      d143ChainFix: true as const,
      d149SupplyNeuralFix: true as const,
    },
    maxTicks,
    decisionIntervalTicks,
    matchCount: games,
    overall: {
      games,
      wins,
      draws,
      losses,
      scoreRate,
      decisiveWinRate,
      wilson95ScoreRate,
      exactBinomialP,
      eloDiffVsRules,
      eloRulesAnchored,
      seat0Wins,
      seat1Wins,
      seat0Bias,
      meanRouterV4V3Margin,
    },
    clusterBootstrap,
    byArena,
    perSeedSummaries,
    promotionGate,
    violations,
    v3Parity,
    secondaryPooled48Seed,
    matches: sortedMatches,
  };

  const reportDigest = hashStringHex(
    JSON.stringify({
      delivery: 'D167',
      seeds,
      matchCount: games,
      overall: reportBase.overall,
      clusterBootstrap: reportBase.clusterBootstrap,
      v3Parity: reportBase.v3Parity,
    }),
  );

  return {
    ...reportBase,
    reportDigest,
  };
}
