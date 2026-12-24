import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  D110_PAIRED_SEEDS,
  runD110StressMatrix,
} from '../../packages/simulation-core/src/v4/d110_division_multiseed_stress/index.js';

function main(): void {
  const outDir = process.argv[2] ?? 'evidence';
  mkdirSync(outDir, { recursive: true });

  const report = runD110StressMatrix(D110_PAIRED_SEEDS, 'neural_nemesis');
  const reportPath = join(outDir, 'd110-stress-matrix-report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  const summary = {
    delivery: report.delivery,
    baseCommit: report.baseCommit,
    seedPartition: report.seedPartition,
    scale: report.scale,
    seeds: report.seeds,
    opponentMode: report.opponentMode,
    pairedComparisons: report.pairedComparisons,
    baselineAggregate: report.baselineAggregate,
    combinedOpsAggregate: report.combinedOpsAggregate,
    deltaAggregate: report.deltaAggregate,
    structuredCloneParity: report.structuredCloneParity,
    totalViolations: report.totalViolations,
    peakRssBytes: report.peakRssBytes,
    peakRssMb: report.peakRssMb,
    peakHeapUsedBytes: report.peakHeapUsedBytes,
    totalElapsedMs: report.totalElapsedMs,
  };
  const summaryPath = join(outDir, 'd110-stress-matrix-summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        reportPath,
        summaryPath,
        totalCampaigns: report.scale.totalCampaigns,
        totalSimulatedCampaignDays: report.scale.totalSimulatedCampaignDays,
        baselineSurvivalMeanPct: report.baselineAggregate.veteranSurvivalPct.mean,
        combinedOpsSurvivalMeanPct: report.combinedOpsAggregate.veteranSurvivalPct.mean,
        survivalDeltaPpMean: report.deltaAggregate.veteranSurvivalPp.mean,
        totalDownedRescued: report.combinedOpsAggregate.totalDownedSoldiersRescued,
        totalRefusalsTriggered: report.combinedOpsAggregate.totalActiveRefusalsTriggered,
        totalBridgeDeadlocksEliminated: report.deltaAggregate.totalBridgeDeadlocksEliminated,
        totalViolations: report.totalViolations,
        structuredCloneParityMatch: report.structuredCloneParity.bitExactMatch,
        peakRssMb: report.peakRssMb,
        totalElapsedMs: report.totalElapsedMs,
      },
      null,
      2,
    ),
  );
}

main();
