import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  D117_PAIRED_SEEDS,
  runD117Ashford8DayMatrix,
} from '../../packages/simulation-core/src/v4/d117_ashford_v3_nemesis/index.js';

function main(): void {
  const outDir = process.argv[2] ?? 'evidence';
  mkdirSync(outDir, { recursive: true });

  const report = runD117Ashford8DayMatrix(D117_PAIRED_SEEDS, 'attention_memory_v3');
  const reportPath = join(outDir, 'd117-ashford-8day-report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  const summary = {
    delivery: report.delivery,
    baseCommit: report.baseCommit,
    seedPartition: report.seedPartition,
    nemesis: report.nemesis,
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
  const summaryPath = join(outDir, 'd117-ashford-8day-summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        status: 'ok',
        reportPath,
        summaryPath,
        nemesis: report.nemesis,
        totalCampaigns: report.scale.totalCampaigns,
        totalSimulatedCampaignDays: report.scale.totalSimulatedCampaignDays,
        bootstrapResamples: report.bootstrapResamples,
        baselineSurvivalMeanPct: report.baselineAggregate.veteranSurvivalPct.mean,
        combinedOpsSurvivalMeanPct: report.combinedOpsAggregate.veteranSurvivalPct.mean,
        survivalDeltaPp: report.deltaAggregate.veteranSurvivalPp,
        downedRescued: report.combinedOpsAggregate.downedSoldiersRescued,
        refusalsTriggered: report.combinedOpsAggregate.activeRefusalsTriggered,
        bridgeDeadlocksEliminated: report.deltaAggregate.bridgeDeadlocksEliminated,
        supplyDeliveryDelta: report.deltaAggregate.supplyDeliveryRatio,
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
