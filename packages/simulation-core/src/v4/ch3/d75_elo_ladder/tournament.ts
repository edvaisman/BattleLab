import { runD75Match } from './arena';
import { D75_COMMANDER_IDS } from './commanders';
import { buildEloLadder, buildWdlMatrix } from './elo';
import {
  assertD75SeedInRange,
  DEFAULT_D75_DEV_SEEDS,
  DEFAULT_D75_SEALED_SEEDS,
  D75_DEV_SEED_MAX,
  D75_DEV_SEED_MIN,
  D75_SEALED_SEED_MAX,
  D75_SEALED_SEED_MIN,
  D75_SEED_MAX,
  D75_SEED_MIN,
  hashStringHex,
} from './seeds';
import { D75_THEATER_IDS } from './theaters';
import type {
  D75BenchmarkReport,
  D75CommanderId,
  D75MatchResult,
  D75Split,
  D75SplitReport,
  D75TheaterId,
  D75TournamentConfig,
} from './types';

function runSplitTournament(
  split: D75Split,
  seeds: readonly number[],
  commanders: readonly D75CommanderId[],
  theaters: readonly D75TheaterId[],
  decisionBudgetMs: number,
): D75SplitReport {
  for (const seed of seeds) {
    assertD75SeedInRange(seed, split);
  }

  const matches: D75MatchResult[] = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      const a = commanders[i];
      const b = commanders[j];
      for (const theater of theaters) {
        for (const seed of seeds) {
          const pairId = `${split}:${theater}:${seed}:${a}_vs_${b}`;
          // Paired normal + side-swapped matches on identical seed & theater.
          matches.push(
            runD75Match({
              seed,
              split,
              theater,
              seat0: a,
              seat1: b,
              pairId,
              isSwapped: false,
              decisionBudgetMs,
            }),
          );
          matches.push(
            runD75Match({
              seed,
              split,
              theater,
              seat0: b,
              seat1: a,
              pairId,
              isSwapped: true,
              decisionBudgetMs,
            }),
          );
        }
      }
    }
  }

  const wdlMatrix = buildWdlMatrix(commanders, matches);
  const { ladder, fairness, perTheater } = buildEloLadder(commanders, theaters, matches);
  const conservationViolations = matches.reduce((acc, m) => acc + m.conservationViolations, 0);
  const fogLeakViolations = matches.reduce((acc, m) => acc + m.fogLeakViolations, 0);
  const totalDecisions = matches.reduce((acc, m) => acc + m.seat0Latency.count + m.seat1Latency.count, 0);
  const reportDigest = hashStringHex(matches.map((m) => m.digest).join(':'));

  return {
    split,
    seedStart: split === 'dev' ? D75_DEV_SEED_MIN : D75_SEALED_SEED_MIN,
    seedEnd: split === 'dev' ? D75_DEV_SEED_MAX : D75_SEALED_SEED_MAX,
    seedsUsed: [...seeds],
    commanders: [...commanders],
    theaters: [...theaters],
    totalMatches: matches.length,
    totalDecisions,
    conservationViolations,
    fogLeakViolations,
    ladder,
    wdlMatrix,
    sideSwapFairness: fairness,
    perTheater,
    reportDigest,
  };
}

export function runD75Tournament(config?: Partial<D75TournamentConfig>): D75BenchmarkReport {
  const commanders = config?.commanders ?? [...D75_COMMANDER_IDS];
  const theaters = config?.theaters ?? [...D75_THEATER_IDS];
  const devSeeds = config?.devSeeds ?? [...DEFAULT_D75_DEV_SEEDS];
  const sealedSeeds = config?.sealedSeeds ?? [...DEFAULT_D75_SEALED_SEEDS];
  const decisionBudgetMs = config?.decisionBudgetMs ?? 12.0;

  const dev = runSplitTournament('dev', devSeeds, commanders, theaters, decisionBudgetMs);
  const sealed = runSplitTournament('sealed', sealedSeeds, commanders, theaters, decisionBudgetMs);

  const mirrorSelfPlayCheck: D75BenchmarkReport['mirrorSelfPlayCheck'] = [];
  if (config?.includeSelfPlayCheck !== false) {
    const mirrorSeed = devSeeds[0] ?? DEFAULT_D75_DEV_SEEDS[0];
    for (const c of commanders) {
      for (const t of theaters) {
        const res = runD75Match({
          seed: mirrorSeed,
          split: 'dev',
          theater: t,
          seat0: c,
          seat1: c,
          pairId: `mirror:${t}:${mirrorSeed}:${c}`,
          isSwapped: false,
          decisionBudgetMs,
        });
        mirrorSelfPlayCheck.push({
          commander: c,
          theater: t,
          seat0Score: res.seat0Score,
          seat1Score: res.seat1Score,
          scoreDelta: res.scoreMargin,
          outcome: res.outcome,
          conservationViolations: res.conservationViolations,
          fogLeakViolations: res.fogLeakViolations,
        });
      }
    }
  }

  return {
    delivery: '75-multi-theater-elo-ladder',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedRange: {
      min: D75_SEED_MIN,
      max: D75_SEED_MAX,
      devMin: D75_DEV_SEED_MIN,
      devMax: D75_DEV_SEED_MAX,
      sealedMin: D75_SEALED_SEED_MIN,
      sealedMax: D75_SEALED_SEED_MAX,
    },
    envFlagsUsed: 0,
    dev,
    sealed,
    mirrorSelfPlayCheck,
    overallConservationViolations:
      dev.conservationViolations +
      sealed.conservationViolations +
      mirrorSelfPlayCheck.reduce((acc, r) => acc + r.conservationViolations, 0),
    overallFogLeakViolations:
      dev.fogLeakViolations +
      sealed.fogLeakViolations +
      mirrorSelfPlayCheck.reduce((acc, r) => acc + r.fogLeakViolations, 0),
  };
}
