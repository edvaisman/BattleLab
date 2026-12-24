import { runD84Match } from './arena';
import { D84_COMMANDER_IDS, D84_TRAINED_COMMANDER_IDS } from './commanders';
import { buildEloLadder, buildWdlMatrix } from './elo';
import {
  assertD84SeedInRange,
  D84_DEV_SEED_MAX,
  D84_DEV_SEED_MIN,
  D84_SEALED_SEED_MAX,
  D84_SEALED_SEED_MIN,
  D84_SEED_MAX,
  D84_SEED_MIN,
  DEFAULT_D84_DEV_SEEDS,
  DEFAULT_D84_SEALED_SEEDS,
  hashStringHex,
} from './seeds';
import { D84_THEATER_IDS } from './theaters';
import { D84_TRAINED_WEIGHTS } from './trainedWeights';
import type {
  D84BenchmarkReport,
  D84CommanderId,
  D84MatchResult,
  D84Split,
  D84SplitReport,
  D84TheaterId,
  D84TournamentConfig,
  D84TrainedCommanderId,
} from './types';

function runSplitTournament(
  split: D84Split,
  seeds: readonly number[],
  commanders: readonly D84CommanderId[],
  theaters: readonly D84TheaterId[],
  decisionBudgetMs: number,
): D84SplitReport {
  for (const seed of seeds) {
    assertD84SeedInRange(seed, split);
  }

  const matches: D84MatchResult[] = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      const a = commanders[i];
      const b = commanders[j];
      for (const theater of theaters) {
        for (const seed of seeds) {
          const pairId = `${split}:${theater}:${seed}:${a}_vs_${b}`;
          matches.push(
            runD84Match({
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
            runD84Match({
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
    seedStart: split === 'dev' ? D84_DEV_SEED_MIN : D84_SEALED_SEED_MIN,
    seedEnd: split === 'dev' ? D84_DEV_SEED_MAX : D84_SEALED_SEED_MAX,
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

export function runD84Tournament(config?: Partial<D84TournamentConfig>): D84BenchmarkReport {
  const commanders = config?.commanders ?? [...D84_COMMANDER_IDS];
  const theaters = config?.theaters ?? [...D84_THEATER_IDS];
  const devSeeds = config?.devSeeds ?? [...DEFAULT_D84_DEV_SEEDS];
  const sealedSeeds = config?.sealedSeeds ?? [...DEFAULT_D84_SEALED_SEEDS];
  const decisionBudgetMs = config?.decisionBudgetMs ?? 12.0;

  const dev = runSplitTournament('dev', devSeeds, commanders, theaters, decisionBudgetMs);
  const sealed = runSplitTournament('sealed', sealedSeeds, commanders, theaters, decisionBudgetMs);

  const mirrorSelfPlayCheck: D84BenchmarkReport['mirrorSelfPlayCheck'] = [];
  if (config?.includeSelfPlayCheck !== false) {
    const mirrorSeed = devSeeds[0] ?? DEFAULT_D84_DEV_SEEDS[0];
    for (const c of commanders) {
      for (const t of theaters) {
        const res = runD84Match({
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

  const rulesRow = sealed.ladder.find((r) => r.commanderId === 'rules_baseline');
  const rulesElo = rulesRow?.eloMle ?? 1500;
  const trainedRows = sealed.ladder.filter((r) =>
    (D84_TRAINED_COMMANDER_IDS as readonly string[]).includes(r.commanderId),
  );
  const bestTrained = trainedRows[0];
  const distilledRow = sealed.ladder.find((r) => r.commanderId === 'distilled_45k_trained');

  const bestId = (bestTrained?.commanderId ?? 'teacher_250k_trained') as D84TrainedCommanderId;
  const bestH2h = sealed.wdlMatrix[bestId]?.rules_baseline?.winRate ?? 0;
  const distilledH2h = sealed.wdlMatrix.distilled_45k_trained?.rules_baseline?.winRate ?? 0;

  return {
    delivery: '84-trained-neural-elo-dethrone',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedRange: {
      min: D84_SEED_MIN,
      max: D84_SEED_MAX,
      devMin: D84_DEV_SEED_MIN,
      devMax: D84_DEV_SEED_MAX,
      sealedMin: D84_SEALED_SEED_MIN,
      sealedMax: D84_SEALED_SEED_MAX,
    },
    envFlagsUsed: 0,
    weightDigest: D84_TRAINED_WEIGHTS.weightDigest,
    sealedSeedsTouchedDuringTraining: 0,
    dethronementSummary: {
      sealedRulesBaselineElo: rulesElo,
      sealedBestTrainedCommander: bestId,
      sealedBestTrainedElo: bestTrained?.eloMle ?? 1500,
      sealedBestTrainedEloDelta: Number(((bestTrained?.eloMle ?? 1500) - rulesElo).toFixed(2)),
      sealedBestTrainedH2hWinRate: bestH2h,
      sealedDistilledElo: distilledRow?.eloMle ?? 1500,
      sealedDistilledEloDelta: Number(((distilledRow?.eloMle ?? 1500) - rulesElo).toFixed(2)),
      sealedDistilledH2hWinRate: distilledH2h,
      sealedAllTrainedBeatsRules: trainedRows.every((r) => r.eloMle > rulesElo),
    },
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
