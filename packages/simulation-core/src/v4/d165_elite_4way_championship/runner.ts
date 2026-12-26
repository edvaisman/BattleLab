import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  computeLatencyStats,
  createInitialMemory,
  extractLiveLawfulObservation,
  getD113CommanderProfile,
  hashStringHex,
  mulberry32,
  type D84CommanderDecision,
  type D84CommanderMemory,
  type D84LawfulObservation,
} from '../d113_attention_memory_v3/index.js';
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
  computeD165ClusterBootstrap,
  d165EloFromScoreRate,
  d165ExactTwoSidedBinomialP,
  d165Round,
  d165Wilson95,
  h2hKey,
  solveBradleyTerryDualAnchored,
} from './bootstrap.js';
import {
  assertD165Seed,
  D165_BOOTSTRAP_SEED,
  D165_DEFAULT_BOOTSTRAP_REPLICATES,
  D165_DEFAULT_DECISION_INTERVAL_TICKS,
  D165_DEFAULT_MAX_TICKS,
  D165_SEED_MAX,
  D165_SEED_MIN,
  D165_SEEDS,
  D165_V3_PARITY_EXPECTED_DIGEST,
  D165_V3_PARITY_SEED,
  D165_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D165ArenaCommanderSummary,
  D165ArenaSeatBias,
  D165CommanderId,
  D165CommanderStanding,
  D165EliteChampionshipReport,
  D165GateCheck,
  D165GrandPooled60SeedSummary,
  D165HeadToHeadSummary,
  D165MatchRequest,
  D165MatchResult,
  D165PromotionGate,
  D165ViolationCounts,
  D165Winner,
} from './types.js';

export const D165_COMMANDER_IDS: readonly D165CommanderId[] = Object.freeze([
  'theater_meta_router_v4',
  'theater_meta_router_v4_v3',
  'attention_memory_v3',
  'rules_baseline',
]);

export const D165_ARENAS: readonly D142TrueSymmetricArenaId[] = D142_TRUE_SYMMETRIC_ARENAS;

interface D165CommanderProfile {
  id: D165CommanderId;
  decide: (
    obs: D84LawfulObservation,
    memory: D84CommanderMemory,
    rng: () => number,
  ) => D84CommanderDecision;
}

const v3Profile = getD113CommanderProfile('attention_memory_v3');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D165_COMMANDER_PROFILES: Readonly<Record<D165CommanderId, D165CommanderProfile>> =
  Object.freeze({
    theater_meta_router_v4: {
      id: 'theater_meta_router_v4',
      decide(obs, memory, rng) {
        return decideTheaterMetaRouterV4(obs, memory, rng).decision;
      },
    },
    theater_meta_router_v4_v3: {
      id: 'theater_meta_router_v4_v3',
      decide(obs, memory, rng) {
        return decideTheaterMetaRouterV4V3(obs, memory, rng).decision;
      },
    },
    attention_memory_v3: {
      id: 'attention_memory_v3',
      decide(obs, memory, rng) {
        return v3Profile.decide(obs, memory, rng);
      },
    },
    rules_baseline: {
      id: 'rules_baseline',
      decide(obs, memory, rng) {
        return rulesProfile.decide(obs, memory, rng);
      },
    },
  });

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD165OrderedPairs(
  commanders: readonly D165CommanderId[] = D165_COMMANDER_IDS,
): Array<[D165CommanderId, D165CommanderId]> {
  const pairs: Array<[D165CommanderId, D165CommanderId]> = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = 0; j < commanders.length; j += 1) {
      if (i === j) continue;
      pairs.push([commanders[i], commanders[j]]);
    }
  }
  return pairs;
}

export function buildD165Schedule(options?: {
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D165CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D165MatchRequest[] {
  const seeds = options?.seeds ?? D165_SEEDS;
  const arenas = options?.arenas ?? D165_ARENAS;
  const commanders = options?.commanders ?? D165_COMMANDER_IDS;
  const maxTicks = options?.maxTicks ?? D165_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options?.decisionIntervalTicks ?? D165_DEFAULT_DECISION_INTERVAL_TICKS;
  const pairs = buildD165OrderedPairs(commanders);
  const requests: D165MatchRequest[] = [];
  for (const seed of seeds) {
    assertD165Seed(seed);
    for (const arena of arenas) {
      for (const [seat0, seat1] of pairs) {
        requests.push({ arena, seed, seat0, seat1, maxTicks, decisionIntervalTicks });
      }
    }
  }
  return requests;
}

export function runD165Match(req: D165MatchRequest, matchIndex = 0): D165MatchResult {
  assertD165Seed(req.seed);
  const maxTicks = req.maxTicks ?? D165_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D165_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  // 7th argument `true` enables symmetricExecution AND activates BOTH D143 (v3/chain/) and D149 (tactics.ts/orders.ts) symmetry fixes.
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    D165_COMMANDER_PROFILES[req.seat0],
    D165_COMMANDER_PROFILES[req.seat1],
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
        } else if (cmdId === 'theater_meta_router_v4_v3') {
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

  const winnerCommander: D165Winner =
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
    scoreMarginSeat0MinusSeat1: d165Round(scoreMargin, 6),
    seat0LatencyMeanMs: d165Round(lat0.meanMs, 4),
    seat1LatencyMeanMs: d165Round(lat1.meanMs, 4),
    seat0LatencyP95Ms: d165Round(lat0.p95Ms, 4),
    seat1LatencyP95Ms: d165Round(lat1.p95Ms, 4),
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

function evaluateAstraPromotionGate(
  candidateStanding: D165CommanderStanding,
  h2hVsRules: D165HeadToHeadSummary,
): D165PromotionGate {
  const g1Pass = candidateStanding.eloRules1500Ci95.lower > 1500;
  const g2Pass = candidateStanding.scoreRate > 0.5;
  const g3Pass = h2hVsRules.exactBinomialP < 0.05 && h2hVsRules.winsA > h2hVsRules.winsB;

  const checks: D165GateCheck[] = [
    {
      name: 'Gate 1: Rules-1500 Cluster-Bootstrap CI Lower > 1500',
      pass: g1Pass,
      value: `${candidateStanding.eloRules1500.toFixed(2)} [${candidateStanding.eloRules1500Ci95.lower.toFixed(2)}, ${candidateStanding.eloRules1500Ci95.upper.toFixed(2)}]`,
      threshold: '> 1500.00',
    },
    {
      name: 'Gate 2: Overall Score Rate > 50.00%',
      pass: g2Pass,
      value: `${(candidateStanding.scoreRate * 100).toFixed(2)}% [${(candidateStanding.overallWinRateCi95.lower * 100).toFixed(2)}%, ${(candidateStanding.overallWinRateCi95.upper * 100).toFixed(2)}%]`,
      threshold: '> 50.00%',
    },
    {
      name: 'Gate 3: Exact Binomial p < 0.05 & W > L vs rules_baseline',
      pass: g3Pass,
      value: `${h2hVsRules.winsA}-${h2hVsRules.draws}-${h2hVsRules.winsB}, p=${h2hVsRules.exactBinomialP.toFixed(6)}`,
      threshold: 'p < 0.05 and W > L',
    },
  ];
  const gatesCleared = checks.filter((c) => c.pass).length;
  return {
    candidate: candidateStanding.commander,
    baseline: 'rules_baseline',
    verdict: gatesCleared === 3 ? 'PROMOTE' : 'HOLD',
    gatesCleared,
    totalAstraGates: 3,
    checks,
  };
}

export function buildGrandPooled60SeedSummary(
  d165RouterV4VsRules: { wins: number; draws: number; losses: number; games: number },
): D165GrandPooled60SeedSummary {
  // Exact verified records from prior deliveries:
  // D155 (12 seeds, n=72): 37-13-22
  // D158 (12 seeds, n=72): 36-14-22
  // D162 (24 seeds, n=144): 74-22-48
  const d155 = { seeds: 12, games: 72, wins: 37, draws: 13, losses: 22 };
  const d158 = { seeds: 12, games: 72, wins: 36, draws: 14, losses: 22 };
  const d162 = { seeds: 24, games: 144, wins: 74, draws: 22, losses: 48 };
  const d165 = {
    seeds: 12,
    games: d165RouterV4VsRules.games,
    wins: d165RouterV4VsRules.wins,
    draws: d165RouterV4VsRules.draws,
    losses: d165RouterV4VsRules.losses,
  };

  const totalGames = d155.games + d158.games + d162.games + d165.games;
  const wins = d155.wins + d158.wins + d162.wins + d165.wins;
  const draws = d155.draws + d158.draws + d162.draws + d165.draws;
  const losses = d155.losses + d158.losses + d162.losses + d165.losses;
  const scoreRate = totalGames > 0 ? (wins + 0.5 * draws) / totalGames : 0.5;
  const decisive = wins + losses;
  const decisiveWinRate = decisive > 0 ? wins / decisive : 0.5;
  const eloDiffVsRules = d165EloFromScoreRate(scoreRate);

  return {
    note: 'Secondary reference only: exact sum of D155 (12 seeds) + D158 (12 seeds) + D162 (24 seeds) + D165 (12 seeds) H2H matches for theater_meta_router_v4 vs rules_baseline.',
    sourceDeliveries: ['D155', 'D158', 'D162', 'D165'],
    commanderA: 'theater_meta_router_v4',
    commanderB: 'rules_baseline',
    totalSeeds: 60,
    totalH2HMatches: totalGames,
    d155,
    d158,
    d162,
    d165,
    wins,
    draws,
    losses,
    scoreRate: d165Round(scoreRate, 6),
    decisiveWinRate: d165Round(decisiveWinRate, 6),
    wilson95ScoreRate: d165Wilson95(scoreRate, totalGames),
    exactBinomialP: d165Round(d165ExactTwoSidedBinomialP(wins, losses), 6),
    eloDiffVsRules: d165Round(eloDiffVsRules, 2),
    eloRulesAnchored: d165Round(1500 + eloDiffVsRules, 2),
  };
}

export function aggregateD165Report(options: {
  matches: D165MatchResult[];
  seeds?: readonly number[];
  replicates?: number;
  rngSeed?: number;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D165EliteChampionshipReport {
  const seeds = [...(options.seeds ?? D165_SEEDS)];
  const arenas = D165_ARENAS;
  const commanders = D165_COMMANDER_IDS;
  const maxTicks = options.maxTicks ?? D165_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D165_DEFAULT_DECISION_INTERVAL_TICKS;
  const replicates = options.replicates ?? D165_DEFAULT_BOOTSTRAP_REPLICATES;
  const rngSeed = options.rngSeed ?? D165_BOOTSTRAP_SEED;

  const sortedMatches = [...options.matches]
    .sort((a, b) => {
      if (a.seed !== b.seed) return a.seed - b.seed;
      if (a.arena !== b.arena) return a.arena.localeCompare(b.arena);
      if (a.seat0 !== b.seat0) return a.seat0.localeCompare(b.seat0);
      return a.seat1.localeCompare(b.seat1);
    })
    .map((m, idx) => ({ ...m, matchIndex: idx }));

  const k = commanders.length;
  const cmdIdx = new Map<D165CommanderId, number>();
  commanders.forEach((c, i) => cmdIdx.set(c, i));

  // Violations & overall seat bias
  const violations: D165ViolationCounts = { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 };
  let totalSeat0Wins = 0;
  let totalDraws = 0;
  let totalSeat1Wins = 0;

  const winsMatrix = new Float64Array(k * k);
  const totalsMatrix = new Float64Array(k * k);

  for (const m of sortedMatches) {
    violations.conservation += m.violations.conservation;
    violations.trueDead += m.violations.trueDead;
    violations.fogLeak += m.violations.fogLeak;
    violations.nan += m.violations.nan;

    if (m.winnerArmyId === 0) totalSeat0Wins += 1;
    else if (m.winnerArmyId === 1) totalSeat1Wins += 1;
    else totalDraws += 1;

    const i0 = cmdIdx.get(m.seat0)!;
    const i1 = cmdIdx.get(m.seat1)!;
    const p0 = m.winnerArmyId === 0 ? 1 : m.winnerArmyId === -1 ? 0.5 : 0;
    winsMatrix[i0 * k + i1] += p0;
    winsMatrix[i1 * k + i0] += 1 - p0;
    totalsMatrix[i0 * k + i1] += 1;
    totalsMatrix[i1 * k + i0] += 1;
  }

  const bt = solveBradleyTerryDualAnchored(
    winsMatrix,
    totalsMatrix,
    k,
    cmdIdx.get('rules_baseline')!,
  );

  const clusterBootstrap = computeD165ClusterBootstrap({
    commanders,
    matches: sortedMatches,
    anchorCommander: 'rules_baseline',
    replicates,
    rngSeed,
  });

  // Standings
  const standings: D165CommanderStanding[] = commanders.map((cmd, idx) => {
    let games = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let seat0Games = 0;
    let seat0Wins = 0;
    let seat1Games = 0;
    let seat1Wins = 0;
    let marginSum = 0;
    let latMeanSum = 0;
    let latP95Max = 0;

    for (const m of sortedMatches) {
      if (m.seat0 === cmd) {
        games += 1;
        seat0Games += 1;
        marginSum += m.scoreMarginSeat0MinusSeat1;
        latMeanSum += m.seat0LatencyMeanMs;
        if (m.seat0LatencyP95Ms > latP95Max) latP95Max = m.seat0LatencyP95Ms;
        if (m.winnerArmyId === 0) {
          wins += 1;
          seat0Wins += 1;
        } else if (m.winnerArmyId === -1) {
          draws += 1;
        } else {
          losses += 1;
        }
      } else if (m.seat1 === cmd) {
        games += 1;
        seat1Games += 1;
        marginSum -= m.scoreMarginSeat0MinusSeat1;
        latMeanSum += m.seat1LatencyMeanMs;
        if (m.seat1LatencyP95Ms > latP95Max) latP95Max = m.seat1LatencyP95Ms;
        if (m.winnerArmyId === 1) {
          wins += 1;
          seat1Wins += 1;
        } else if (m.winnerArmyId === -1) {
          draws += 1;
        } else {
          losses += 1;
        }
      }
    }

    const scoreRate = games > 0 ? (wins + 0.5 * draws) / games : 0.5;
    const decisive = wins + losses;
    const seat0Bias = games > 0 ? (seat0Wins - seat1Wins) / games : 0;
    const cb = clusterBootstrap.standings[cmd];

    return {
      commander: cmd,
      games,
      wins,
      draws,
      losses,
      scoreRate: d165Round(scoreRate, 6),
      decisiveWinRate: d165Round(decisive > 0 ? wins / decisive : 0.5, 6),
      wilson95ScoreRate: d165Wilson95(scoreRate, games),
      eloRules1500: d165Round(bt.rulesAnchored[idx], 2),
      eloRules1500Ci95: cb.eloRules1500Ci95,
      eloMean1500: d165Round(bt.meanAnchored[idx], 2),
      eloMean1500Ci95: cb.eloMean1500Ci95,
      overallWinRateCi95: cb.winRateCi95,
      seat0Games,
      seat0Wins,
      seat1Games,
      seat1Wins,
      seat0Bias: d165Round(seat0Bias, 4),
      meanMargin: d165Round(games > 0 ? marginSum / games : 0, 6),
      meanLatencyMs: d165Round(games > 0 ? latMeanSum / games : 0, 4),
      p95LatencyMs: d165Round(latP95Max, 4),
    };
  });
  standings.sort((a, b) => b.eloRules1500 - a.eloRules1500);

  // Per-arena breakdowns
  const byArena = {} as Record<D142TrueSymmetricArenaId, D165ArenaCommanderSummary[]>;
  const arenaSeatBias = {} as Record<D142TrueSymmetricArenaId, D165ArenaSeatBias>;
  for (const arena of arenas) {
    const arenaMatches = sortedMatches.filter((m) => m.arena === arena);
    let s0w = 0;
    let dr = 0;
    let s1w = 0;
    for (const m of arenaMatches) {
      if (m.winnerArmyId === 0) s0w += 1;
      else if (m.winnerArmyId === 1) s1w += 1;
      else dr += 1;
    }
    arenaSeatBias[arena] = {
      arena,
      games: arenaMatches.length,
      seat0Wins: s0w,
      draws: dr,
      seat1Wins: s1w,
      seat0Bias: d165Round(arenaMatches.length > 0 ? (s0w - s1w) / arenaMatches.length : 0, 4),
      seat0BiasCi95: clusterBootstrap.byArenaSeat0BiasCi95[arena],
    };

    const rows: D165ArenaCommanderSummary[] = commanders.map((cmd) => {
      let games = 0;
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let seat0Games = 0;
      let seat0Wins = 0;
      let seat1Games = 0;
      let seat1Wins = 0;
      let marginSum = 0;
      for (const m of arenaMatches) {
        if (m.seat0 === cmd) {
          games += 1;
          seat0Games += 1;
          marginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) {
            wins += 1;
            seat0Wins += 1;
          } else if (m.winnerArmyId === -1) draws += 1;
          else losses += 1;
        } else if (m.seat1 === cmd) {
          games += 1;
          seat1Games += 1;
          marginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) {
            wins += 1;
            seat1Wins += 1;
          } else if (m.winnerArmyId === -1) draws += 1;
          else losses += 1;
        }
      }
      const scoreRate = games > 0 ? (wins + 0.5 * draws) / games : 0.5;
      const decisive = wins + losses;
      return {
        arena,
        commander: cmd,
        games,
        wins,
        draws,
        losses,
        scoreRate: d165Round(scoreRate, 6),
        winRateCi95: clusterBootstrap.standings[cmd].byArenaWinRateCi95[arena],
        decisiveWinRate: d165Round(decisive > 0 ? wins / decisive : 0.5, 6),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: d165Round(games > 0 ? (seat0Wins - seat1Wins) / games : 0, 4),
        meanMargin: d165Round(games > 0 ? marginSum / games : 0, 6),
      };
    });
    rows.sort((a, b) => b.scoreRate - a.scoreRate);
    byArena[arena] = rows;
  }

  // Head-to-head summaries for all 6 unordered pairs
  const headToHead: D165HeadToHeadSummary[] = [];
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const a = commanders[i];
      const b = commanders[j];
      const pairMatches = sortedMatches.filter(
        (m) => (m.seat0 === a && m.seat1 === b) || (m.seat0 === b && m.seat1 === a),
      );
      let winsA = 0;
      let draws = 0;
      let winsB = 0;
      let s0w = 0;
      let s1w = 0;
      const byArenaH2H = {} as D165HeadToHeadSummary['byArena'];
      for (const arena of arenas) {
        byArenaH2H[arena] = {
          games: 0,
          winsA: 0,
          draws: 0,
          winsB: 0,
          scoreRateA: 0.5,
          exactBinomialP: 1,
          eloDiffAminusB: 0,
        };
      }

      for (const m of pairMatches) {
        const ar = byArenaH2H[m.arena];
        ar.games += 1;
        if (m.winnerArmyId === 0) s0w += 1;
        else if (m.winnerArmyId === 1) s1w += 1;

        if (m.winnerCommander === a) {
          winsA += 1;
          ar.winsA += 1;
        } else if (m.winnerCommander === b) {
          winsB += 1;
          ar.winsB += 1;
        } else {
          draws += 1;
          ar.draws += 1;
        }
      }

      for (const arena of arenas) {
        const ar = byArenaH2H[arena];
        const sr = ar.games > 0 ? (ar.winsA + 0.5 * ar.draws) / ar.games : 0.5;
        ar.scoreRateA = d165Round(sr, 6);
        ar.exactBinomialP = d165Round(d165ExactTwoSidedBinomialP(ar.winsA, ar.winsB), 6);
        ar.eloDiffAminusB = d165Round(d165EloFromScoreRate(sr), 2);
      }

      const games = pairMatches.length;
      const scoreRateA = games > 0 ? (winsA + 0.5 * draws) / games : 0.5;
      const decisive = winsA + winsB;
      const cbH2H = clusterBootstrap.h2h[h2hKey(a, b)];

      headToHead.push({
        commanderA: a,
        commanderB: b,
        games,
        winsA,
        draws,
        winsB,
        scoreRateA: d165Round(scoreRateA, 6),
        decisiveWinRateA: d165Round(decisive > 0 ? winsA / decisive : 0.5, 6),
        wilson95ScoreRateA: d165Wilson95(scoreRateA, games),
        winRateACi95: cbH2H.winRateACi95,
        eloDiffAminusB: d165Round(d165EloFromScoreRate(scoreRateA), 2),
        eloDiffAminusBCi95: cbH2H.eloDiffAminusBCi95,
        exactBinomialP: d165Round(d165ExactTwoSidedBinomialP(winsA, winsB), 6),
        seat0Wins: s0w,
        seat1Wins: s1w,
        seat0Bias: d165Round(games > 0 ? (s0w - s1w) / games : 0, 4),
        byArena: byArenaH2H,
      });
    }
  }

  const standingOf = (c: D165CommanderId) => standings.find((s) => s.commander === c)!;
  const h2hOf = (a: D165CommanderId, b: D165CommanderId) =>
    headToHead.find((h) => h.commanderA === a && h.commanderB === b)!;

  const v4VsRules = h2hOf('theater_meta_router_v4', 'rules_baseline');
  const v4v3VsRules = h2hOf('theater_meta_router_v4_v3', 'rules_baseline');

  const parity = runD142V3ParityCheck();
  const parityPass =
    parity.seed === D165_V3_PARITY_SEED &&
    parity.tick === D165_V3_PARITY_TICK &&
    parity.digest === D165_V3_PARITY_EXPECTED_DIGEST;

  const secondaryGrandPooled60Seed = buildGrandPooled60SeedSummary({
    games: v4VsRules.games,
    wins: v4VsRules.winsA,
    draws: v4VsRules.draws,
    losses: v4VsRules.winsB,
  });

  const digestPayload = {
    delivery: 'D165',
    seeds,
    matchCount: sortedMatches.length,
    standings: standings.map((s) => ({
      commander: s.commander,
      wins: s.wins,
      draws: s.draws,
      losses: s.losses,
      eloRules1500: s.eloRules1500,
    })),
    headToHead: headToHead.map((h) => ({
      a: h.commanderA,
      b: h.commanderB,
      w: h.winsA,
      d: h.draws,
      l: h.winsB,
      p: h.exactBinomialP,
    })),
    violations,
    v3ParityDigest: parity.digest,
  };
  const reportDigest = hashStringHex(JSON.stringify(digestPayload));

  return {
    delivery: 'D165',
    title:
      '12-Seed 4-Commander Elite Championship (theater_meta_router_v4 vs theater_meta_router_v4_v3 vs attention_memory_v3 vs rules_baseline)',
    seedNamespace: `${D165_SEED_MIN}..${D165_SEED_MAX}`,
    seeds,
    arenas,
    commanders,
    routerDigests: {
      theater_meta_router_v4: D155_ROUTER_V4_DIGEST,
      theater_meta_router_v4_v3: D158_ROUTER_V4_V3_DIGEST,
    },
    symmetricExecution: true,
    symmetryFixesActive: {
      d143ChainFix: true,
      d149SupplyNeuralFix: true,
    },
    maxTicks,
    decisionIntervalTicks,
    matchCount: sortedMatches.length,
    overallSeatBias: {
      games: sortedMatches.length,
      seat0Wins: totalSeat0Wins,
      draws: totalDraws,
      seat1Wins: totalSeat1Wins,
      seat0Bias: d165Round(
        sortedMatches.length > 0 ? (totalSeat0Wins - totalSeat1Wins) / sortedMatches.length : 0,
        4,
      ),
      seat0BiasCi95: clusterBootstrap.overallSeat0BiasCi95,
    },
    standings,
    byArena,
    arenaSeatBias,
    headToHead,
    promotionGatesVsRules: {
      theater_meta_router_v4: evaluateAstraPromotionGate(
        standingOf('theater_meta_router_v4'),
        v4VsRules,
      ),
      theater_meta_router_v4_v3: evaluateAstraPromotionGate(
        standingOf('theater_meta_router_v4_v3'),
        v4v3VsRules,
      ),
    },
    clusterBootstrap,
    violations,
    v3Parity: {
      scenario: 'contestedRidge',
      seed: parity.seed,
      tick: parity.tick,
      digest: parity.digest,
      expected: D165_V3_PARITY_EXPECTED_DIGEST,
      pass: parityPass,
    },
    secondaryGrandPooled60Seed,
    matches: sortedMatches,
    reportDigest,
  };
}
