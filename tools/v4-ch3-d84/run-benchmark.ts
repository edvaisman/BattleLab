import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runD84Tournament } from '../../packages/simulation-core/src/v4/ch3/d84_trained_elo_ladder';

const outDir = process.argv[2] ?? 'evidence';
mkdirSync(outDir, { recursive: true });

const report = runD84Tournament();

writeFileSync(join(outDir, 'd84-benchmark-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
writeFileSync(join(outDir, 'd84-dev-report.json'), JSON.stringify(report.dev, null, 2) + '\n', 'utf8');
writeFileSync(join(outDir, 'd84-sealed-report.json'), JSON.stringify(report.sealed, null, 2) + '\n', 'utf8');
writeFileSync(join(outDir, 'd84-mirror-self-play.json'), JSON.stringify(report.mirrorSelfPlayCheck, null, 2) + '\n', 'utf8');

console.log(
  JSON.stringify(
    {
      delivery: report.delivery,
      weightDigest: report.weightDigest,
      devMatches: report.dev.totalMatches,
      sealedMatches: report.sealed.totalMatches,
      overallConservationViolations: report.overallConservationViolations,
      overallFogLeakViolations: report.overallFogLeakViolations,
      devDigest: report.dev.reportDigest,
      sealedDigest: report.sealed.reportDigest,
      devSeat0Bias: report.dev.sideSwapFairness.seat0Bias,
      sealedSeat0Bias: report.sealed.sideSwapFairness.seat0Bias,
      dethronementSummary: report.dethronementSummary,
      devLadder: report.dev.ladder.map((r) => ({
        rank: r.rank,
        id: r.commanderId,
        eloMle: r.eloMle,
        eloSeq: r.eloSequential,
        w: r.wins,
        d: r.draws,
        l: r.losses,
        wr: r.winRate,
        h2hRulesWr: report.dev.wdlMatrix[r.commanderId]?.rules_baseline?.winRate ?? 0,
        seatBiasAbs: r.seatBiasAbs,
        meanMs: r.latency.meanMs,
      })),
      sealedLadder: report.sealed.ladder.map((r) => ({
        rank: r.rank,
        id: r.commanderId,
        eloMle: r.eloMle,
        eloSeq: r.eloSequential,
        w: r.wins,
        d: r.draws,
        l: r.losses,
        wr: r.winRate,
        h2hRulesWr: report.sealed.wdlMatrix[r.commanderId]?.rules_baseline?.winRate ?? 0,
        seatBiasAbs: r.seatBiasAbs,
        meanMs: r.latency.meanMs,
      })),
    },
    null,
    2,
  ),
);
