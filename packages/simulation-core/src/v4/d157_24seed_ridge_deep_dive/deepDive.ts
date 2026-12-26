import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  computeLatencyStats,
  createInitialMemory,
  extractLiveLawfulObservation,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { exactTwoSidedBinomialP } from '../d130_router_v2_tournament/report.js';
import { routeTheaterV2 } from '../d130_router_v2_tournament/router.js';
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
  D157_COMMANDER_IDS,
  D157_ROUTER_V2_DIGEST,
  getD157CommanderProfile,
} from './commanders.js';
import {
  assertD157Seed,
  D157_ARENA,
  D157_BOOTSTRAP_SEED,
  D157_DEEP_DIVE_SEEDS,
  D157_DEFAULT_BOOTSTRAP_REPLICATES,
  D157_DEFAULT_DECISION_INTERVAL_TICKS,
  D157_DEFAULT_MAX_TICKS,
} from './seeds.js';
import type {
  D157CommanderId,
  D157DeepDiveReport,
  D157H2HRow,
  D157MatchRequest,
  D157MatchResult,
  D157RoutedDoctrineId,
  D157StandingRow,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD157MatchPairs(
  commanders: readonly D157CommanderId[] = D157_COMMANDER_IDS,
): Array<[D157CommanderId, D157CommanderId]> {
  const pairs: Array<[D157CommanderId, D157CommanderId]> = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = 0; j < commanders.length; j += 1) {
      if (i === j) continue;
      pairs.push([commanders[i], commanders[j]]);
    }
  }
  return pairs;
}

export function buildD157Schedule(options?: {
  seeds?: readonly number[];
  arena?: D142TrueSymmetricArenaId;
  commanders?: readonly D157CommanderId[];
}): D157MatchRequest[] {
  const seeds = options?.seeds ?? D157_DEEP_DIVE_SEEDS;
  const arena = options?.arena ?? D157_ARENA;
  const commanders = options?.commanders ?? D157_COMMANDER_IDS;
  const pairs = buildD157MatchPairs(commanders);
  const requests: D157MatchRequest[] = [];
  for (const seed of seeds) {
    assertD157Seed(seed);
    for (const [seat0, seat1] of pairs) {
      requests.push({ arena, seed, seat0, seat1 });
    }
  }
  return requests;
}

export function runD157Match(req: D157MatchRequest): D157MatchResult {
  assertD157Seed(req.seed);
  const maxTicks = req.maxTicks ?? D157_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D157_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  // 7th argument `true` enables symmetricExecution AND activates BOTH D143 (v3/chain/) and D149 (tactics.ts/orders.ts) symmetry fixes.
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    getD157CommanderProfile(req.seat0),
    getD157CommanderProfile(req.seat1),
  ] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((req.seed ^ 0x51a7c3) >>> 0),
    mulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const latenciesMs: [number[], number[]] = [[], []];
  const routedCounts: [
    Partial<Record<D157RoutedDoctrineId, number>>,
    Partial<Record<D157RoutedDoctrineId, number>>,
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

        if (commanderIds[side] === 'theater_meta_router_v2') {
          const routed = routeTheaterV2(logicalTheater).selectedCommander;
          if (
            routed === 'attention_memory_v2' ||
            routed === 'attention_memory_v3' ||
            routed === 'rules_baseline'
          ) {
            routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
          }
        }

        const t0 = nowMs();
        const decision = profiles[side].decide(extraction.observation, memories[side], rngs[side]);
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

  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  const winnerCommander: D157CommanderId | 'draw' =
    winnerArmyId === 0 ? req.seat0 : winnerArmyId === 1 ? req.seat1 : 'draw';

  const lat0 = computeLatencyStats(latenciesMs[0], 0.5);
  const lat1 = computeLatencyStats(latenciesMs[1], 0.5);

  return {
    arena: req.arena,
    logicalTheater,
    seed: req.seed,
    seat0: req.seat0,
    seat1: req.seat1,
    ticks: sim.tick,
    winnerArmyId,
    winnerCommander,
    controlTicks: [ct[0] ?? 0, ct[1] ?? 0],
    casualties: [summaries[0].casualties, summaries[1].casualties],
    scoreMarginSeat0MinusSeat1: Number(scoreMargin.toFixed(6)),
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    seat0LatencyMeanMs: Number(lat0.meanMs.toFixed(4)),
    seat1LatencyMeanMs: Number(lat1.meanMs.toFixed(4)),
    seat0LatencyP95Ms: Number(lat0.p95Ms.toFixed(4)),
    seat1LatencyP95Ms: Number(lat1.p95Ms.toFixed(4)),
    seat0RoutedCounts: routedCounts[0],
    seat1RoutedCounts: routedCounts[1],
  };
}

export function computeD157DualAnchoredBradleyTerryElo(
  commanders: readonly D157CommanderId[],
  matches: readonly D157MatchResult[],
  anchor: D157CommanderId = 'rules_baseline',
): {
  rulesAnchored: Record<D157CommanderId, number>;
  meanAnchored: Record<D157CommanderId, number>;
} {
  const k = commanders.length;
  const idx = new Map<D157CommanderId, number>();
  commanders.forEach((c, i) => idx.set(c, i));

  const wins = Array.from({ length: k }, () => new Float64Array(k));
  const totals = Array.from({ length: k }, () => new Float64Array(k));
  for (const m of matches) {
    const i = idx.get(m.seat0);
    const j = idx.get(m.seat1);
    if (i === undefined || j === undefined) continue;
    totals[i][j] += 1;
    totals[j][i] += 1;
    if (m.winnerArmyId === 0) {
      wins[i][j] += 1;
    } else if (m.winnerArmyId === 1) {
      wins[j][i] += 1;
    } else {
      wins[i][j] += 0.5;
      wins[j][i] += 0.5;
    }
  }

  const strength = new Float64Array(k).fill(1.0);
  const smoothing = 0.05;
  for (let iter = 0; iter < 500; iter += 1) {
    let maxDelta = 0;
    for (let i = 0; i < k; i += 1) {
      let wi = smoothing * (k - 1) * 0.5;
      let denom = 0;
      for (let j = 0; j < k; j += 1) {
        if (i === j) continue;
        const n = totals[i][j];
        wi += wins[i][j];
        denom += (n + smoothing) / (strength[i] + strength[j]);
      }
      const next = denom > 0 ? wi / denom : 1.0;
      const rel = Math.abs(next - strength[i]) / Math.max(1e-9, strength[i]);
      if (rel > maxDelta) maxDelta = rel;
      strength[i] = next;
    }
    if (maxDelta < 1e-8) break;
  }

  const logStrengths = Array.from({ length: k }, (_, i) => Math.log(Math.max(1e-12, strength[i])));
  const anchorIdx = idx.get(anchor) ?? 0;
  const anchorLog = logStrengths[anchorIdx];
  const meanLog = logStrengths.reduce((a, b) => a + b, 0) / Math.max(1, k);
  const scale = 400 / Math.log(10);

  const rulesAnchored = {} as Record<D157CommanderId, number>;
  const meanAnchored = {} as Record<D157CommanderId, number>;
  for (let i = 0; i < k; i += 1) {
    const c = commanders[i];
    rulesAnchored[c] = Number((1500 + scale * (logStrengths[i] - anchorLog)).toFixed(2));
    meanAnchored[c] = Number((1500 + scale * (logStrengths[i] - meanLog)).toFixed(2));
  }
  return { rulesAnchored, meanAnchored };
}

export function computeD157SeedClusterBootstrapCis(
  commanders: readonly D157CommanderId[],
  matches: readonly D157MatchResult[],
  replicates = D157_DEFAULT_BOOTSTRAP_REPLICATES,
  seed = D157_BOOTSTRAP_SEED,
): {
  eloRulesCi95: Record<D157CommanderId, [number, number]>;
  eloMeanCi95: Record<D157CommanderId, [number, number]>;
  wrCi95: Record<D157CommanderId, [number, number]>;
} {
  const rng = mulberry32(seed >>> 0);
  const bySeed = new Map<number, D157MatchResult[]>();
  for (const m of matches) {
    const arr = bySeed.get(m.seed);
    if (arr) arr.push(m);
    else bySeed.set(m.seed, [m]);
  }
  const seedKeys = [...bySeed.keys()].sort((a, b) => a - b);
  const sCount = seedKeys.length;

  const eloRulesSamples = {} as Record<D157CommanderId, number[]>;
  const eloMeanSamples = {} as Record<D157CommanderId, number[]>;
  const wrSamples = {} as Record<D157CommanderId, number[]>;
  for (const c of commanders) {
    eloRulesSamples[c] = [];
    eloMeanSamples[c] = [];
    wrSamples[c] = [];
  }

  for (let r = 0; r < replicates; r += 1) {
    const sample: D157MatchResult[] = [];
    const games: Record<string, number> = {};
    const score: Record<string, number> = {};
    for (let i = 0; i < sCount; i += 1) {
      const cluster = bySeed.get(seedKeys[Math.floor(rng() * sCount)])!;
      for (const m of cluster) {
        sample.push(m);
        games[m.seat0] = (games[m.seat0] ?? 0) + 1;
        games[m.seat1] = (games[m.seat1] ?? 0) + 1;
        if (m.winnerArmyId === 0) {
          score[m.seat0] = (score[m.seat0] ?? 0) + 1;
        } else if (m.winnerArmyId === 1) {
          score[m.seat1] = (score[m.seat1] ?? 0) + 1;
        } else {
          score[m.seat0] = (score[m.seat0] ?? 0) + 0.5;
          score[m.seat1] = (score[m.seat1] ?? 0) + 0.5;
        }
      }
    }
    const { rulesAnchored, meanAnchored } = computeD157DualAnchoredBradleyTerryElo(
      commanders,
      sample,
      'rules_baseline',
    );
    for (const c of commanders) {
      eloRulesSamples[c].push(rulesAnchored[c]);
      eloMeanSamples[c].push(meanAnchored[c]);
      wrSamples[c].push((score[c] ?? 0) / Math.max(1, games[c] ?? 0));
    }
  }

  const eloRulesCi95 = {} as Record<D157CommanderId, [number, number]>;
  const eloMeanCi95 = {} as Record<D157CommanderId, [number, number]>;
  const wrCi95 = {} as Record<D157CommanderId, [number, number]>;
  const loIdx = Math.floor(replicates * 0.025);
  const hiIdx = Math.min(replicates - 1, Math.ceil(replicates * 0.975) - 1);
  for (const c of commanders) {
    eloRulesSamples[c].sort((a, b) => a - b);
    eloMeanSamples[c].sort((a, b) => a - b);
    wrSamples[c].sort((a, b) => a - b);
    eloRulesCi95[c] = [
      Number(eloRulesSamples[c][loIdx].toFixed(2)),
      Number(eloRulesSamples[c][hiIdx].toFixed(2)),
    ];
    eloMeanCi95[c] = [
      Number(eloMeanSamples[c][loIdx].toFixed(2)),
      Number(eloMeanSamples[c][hiIdx].toFixed(2)),
    ];
    wrCi95[c] = [
      Number(wrSamples[c][loIdx].toFixed(4)),
      Number(wrSamples[c][hiIdx].toFixed(4)),
    ];
  }
  return { eloRulesCi95, eloMeanCi95, wrCi95 };
}

function intervalsSeparated(a: [number, number], b: [number, number]): boolean {
  return a[0] > b[1] || b[0] > a[1];
}

export function aggregateD157DeepDive(options: {
  matches: readonly D157MatchResult[];
  seeds?: readonly number[];
  arena?: D142TrueSymmetricArenaId;
  commanders?: readonly D157CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
}): D157DeepDiveReport {
  const matches = options.matches;
  const seeds = [...(options.seeds ?? D157_DEEP_DIVE_SEEDS)];
  const arena = options.arena ?? D157_ARENA;
  const logicalTheater = resolveD142LogicalTheater(arena);
  const commanders = [...(options.commanders ?? D157_COMMANDER_IDS)];
  const maxTicks = options.maxTicks ?? D157_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D157_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapReplicates = options.bootstrapReplicates ?? D157_DEFAULT_BOOTSTRAP_REPLICATES;

  const { rulesAnchored, meanAnchored } = computeD157DualAnchoredBradleyTerryElo(
    commanders,
    matches,
    'rules_baseline',
  );
  const { eloRulesCi95, eloMeanCi95, wrCi95 } = computeD157SeedClusterBootstrapCis(
    commanders,
    matches,
    bootstrapReplicates,
  );

  const standings: D157StandingRow[] = commanders
    .map((c) => {
      let games = 0;
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let marginSum = 0;
      let seat0Games = 0;
      let seat0Wins = 0;
      let seat1Games = 0;
      let seat1Wins = 0;
      for (const m of matches) {
        if (m.seat0 === c) {
          games += 1;
          seat0Games += 1;
          marginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) {
            wins += 1;
            seat0Wins += 1;
          } else if (m.winnerArmyId === 1) {
            losses += 1;
          } else {
            draws += 1;
          }
        } else if (m.seat1 === c) {
          games += 1;
          seat1Games += 1;
          marginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) {
            wins += 1;
            seat1Wins += 1;
          } else if (m.winnerArmyId === 0) {
            losses += 1;
          } else {
            draws += 1;
          }
        }
      }
      const winRate = games > 0 ? (wins + 0.5 * draws) / games : 0;
      const seat0Rate = seat0Games > 0 ? seat0Wins / seat0Games : 0;
      const seat1Rate = seat1Games > 0 ? seat1Wins / seat1Games : 0;
      return {
        commander: c,
        games,
        wins,
        draws,
        losses,
        winRate: Number(winRate.toFixed(4)),
        winRateCi95: wrCi95[c],
        eloRulesAnchored: rulesAnchored[c],
        eloRulesAnchoredCi95: eloRulesCi95[c],
        eloMeanAnchored: meanAnchored[c],
        eloMeanAnchoredCi95: eloMeanCi95[c],
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      };
    })
    .sort((a, b) => b.eloRulesAnchored - a.eloRulesAnchored || b.winRate - a.winRate);

  const headToHead: D157H2HRow[] = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      const a = commanders[i];
      const b = commanders[j];
      let winsA = 0;
      let draws = 0;
      let winsB = 0;
      for (const m of matches) {
        if (m.seat0 === a && m.seat1 === b) {
          if (m.winnerArmyId === 0) winsA += 1;
          else if (m.winnerArmyId === 1) winsB += 1;
          else draws += 1;
        } else if (m.seat0 === b && m.seat1 === a) {
          if (m.winnerArmyId === 1) winsA += 1;
          else if (m.winnerArmyId === 0) winsB += 1;
          else draws += 1;
        }
      }
      const games = winsA + draws + winsB;
      const decisive = winsA + winsB;
      const scoreRateA = games > 0 ? (winsA + 0.5 * draws) / games : 0;
      const decisiveWinRateA = decisive > 0 ? winsA / decisive : 0;
      headToHead.push({
        commanderA: a,
        commanderB: b,
        games,
        winsA,
        draws,
        winsB,
        scoreRateA: Number(scoreRateA.toFixed(4)),
        decisiveWinRateA: Number(decisiveWinRateA.toFixed(4)),
        exactBinomialP: exactTwoSidedBinomialP(winsA, winsB),
        eloDiffRulesAnchored: Number((rulesAnchored[a] - rulesAnchored[b]).toFixed(2)),
        ciSeparatedRulesAnchored: intervalsSeparated(eloRulesCi95[a], eloRulesCi95[b]),
        ciSeparatedMeanAnchored: intervalsSeparated(eloMeanCi95[a], eloMeanCi95[b]),
      });
    }
  }

  let s0Wins = 0;
  let totalDraws = 0;
  let s1Wins = 0;
  for (const m of matches) {
    if (m.winnerArmyId === 0) s0Wins += 1;
    else if (m.winnerArmyId === 1) s1Wins += 1;
    else totalDraws += 1;
  }
  const g = matches.length;
  const overallSeatBias = {
    games: g,
    seat0Wins: s0Wins,
    draws: totalDraws,
    seat1Wins: s1Wins,
    seat0Bias: Number((g > 0 ? (s0Wins - s1Wins) / g : 0).toFixed(4)),
  };

  const violations = matches.reduce(
    (acc, m) => ({
      conservation: acc.conservation + m.conservationViolations,
      trueDead: acc.trueDead + m.trueDeadViolations,
      fogLeak: acc.fogLeak + m.fogLeakViolations,
      nan: acc.nan + m.nanViolations,
    }),
    { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 },
  );

  const v3Parity = runD142V3ParityCheck();

  const digestPayload = {
    delivery: 'D157',
    arena,
    routerV2Digest: D157_ROUTER_V2_DIGEST,
    seeds,
    commanders,
    matchCount: matches.length,
    standings,
    headToHead,
    overallSeatBias,
    violations,
    v3ParityDigest: v3Parity.digest,
  };
  const reportDigest = hashStringHex(JSON.stringify(digestPayload));

  return {
    delivery: 'D157',
    arena,
    logicalTheater,
    routerV2Digest: D157_ROUTER_V2_DIGEST,
    symmetryFixesActive: {
      d143ChainFix: true,
      d149SupplyNeuralFix: true,
    },
    seeds,
    commanders,
    maxTicks,
    decisionIntervalTicks,
    symmetricExecution: true,
    bootstrapReplicates,
    bootstrapMethod: 'seed_cluster_bootstrap',
    matchCount: matches.length,
    standings,
    headToHead,
    overallSeatBias,
    violations,
    v3Parity,
    reportDigest,
  };
}
