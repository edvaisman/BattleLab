import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  D112_PAIRED_SEEDS,
  runD112StochasticMatrix,
} from '../../packages/simulation-core/src/v4/d112_stochastic_division_stress/index.js';

function main(): void {
  const outDir = process.argv[2] ?? 'evidence';
  mkdirSync(outDir, { recursive: true });

  const report = runD112StochasticMatrix(D112_PAIRED_SEEDS, 'neural_nemesis');
  const reportPath = join(outDir, 'd112-stochastic-matrix-report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  const summary = {
    delivery: report.delivery,
    baseCommit: report.baseCommit,
    seedPartition: report.seedPartition,
    bootstrapResamples: report.bootstrapResamples,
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
  const summaryPath = join(outDir, 'd112-stochastic-matrix-summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        reportPath,
        summaryPath,
        totalCampaigns: report.scale.totalCampaigns,
        totalSimulatedCampaignDays: report.scale.totalSimulatedCampaignDays,
        bootstrapResamples: report.bootstrapResamples,
        baselineSurvivalMeanPct: report.baselineAggregate.veteranSurvivalPct.mean,
        combinedOpsSurvivalMeanPct: report.combinedOpsAggregate.veteranSurvivalPct.mean,
        survivalDeltaPp: report.deltaAggregate.veteranSurvivalPp,
        downedRescued: report.combinedOpsAggregate.downedSoldiersRescued,
        refusalsTriggered: report.combinedOpsAggregate.activeRefusalsTriggered,
        bridgeDeadlocksEliminated: report.deltaAggregate.bridgeDeadlocksEliminated,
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
