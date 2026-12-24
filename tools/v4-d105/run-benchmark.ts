import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../../packages/simulation-core/src/types.js';
import {
  D105_DEV_SEEDS,
  D105_SEALED_SEEDS,
  runD105BenchmarkMatrix,
} from '../../packages/simulation-core/src/v4/d105_division_10k_combined_ops/index.js';

const outDir = process.argv[2] ?? 'evidence';
mkdirSync(outDir, { recursive: true });

const report = runD105BenchmarkMatrix(D105_DEV_SEEDS, D105_SEALED_SEEDS);
writeFileSync(join(outDir, 'd105-benchmark-report.json'), JSON.stringify(report, null, 2) + '\n');
writeFileSync(
  join(outDir, 'd105-matrix-summary.json'),
  JSON.stringify(
    {
      seedPartition: report.seedPartition,
      scale: report.scale,
      devSeeds: report.devSeeds,
      sealedSeeds: report.sealedSeeds,
      survivalLift: report.survivalLift,
      structuredCloneParity: report.structuredCloneParity,
      peakRssBytes: report.peakRssBytes,
      peakHeapUsedBytes: report.peakHeapUsedBytes,
      totalElapsedMs: report.totalElapsedMs,
      matrixSummary: report.matrixSummary,
    },
    null,
    2,
  ) + '\n',
);

const v3Sim = new BattleSimulation(contestedRidge(133_000_010));
for (let t = 0; t < 200; t++) {
  v3Sim.step(FIXED_DT);
}
const v3Digest = v3Sim.getStateDigest();
writeFileSync(
  join(outDir, 'v3-parity.json'),
  JSON.stringify(
    {
      scenario: 'contestedRidge(133000010)',
      tick: 200,
      expectedDigest: '261fe2f9743dce02',
      actualDigest: v3Digest,
      pass: v3Digest === '261fe2f9743dce02',
    },
    null,
    2,
  ) + '\n',
);

console.log(
  JSON.stringify(
    {
      scale: report.scale,
      survivalLift: report.survivalLift,
      structuredCloneParity: report.structuredCloneParity,
      peakRssMB: Number((report.peakRssBytes / (1024 * 1024)).toFixed(2)),
      totalElapsedMs: report.totalElapsedMs,
      v3Digest,
      cells: report.matrixSummary.map((c) => ({
        split: c.split,
        friendlyOpsMode: c.friendlyOpsMode,
        peakSoldiers: c.peakTotalSoldiersOnField,
        vetSurvival: c.meanVeteranSurvivalRate,
        meanAlive: c.meanAlive,
        totalRescues: c.totalRescues,
        totalRefusals: c.totalRefusals,
        meanTickMs: c.meanTickMs,
        maxTickMs: c.maxTickMs,
        deadlocks: c.totalBridgeDeadlockTicks,
        drift: c.maxRosterDrift + c.maxSupplyDrift,
        violations:
          c.totalSimConservationViolations +
          c.totalTrueDeadViolations +
          c.totalNonFiniteViolations +
          c.totalOutOfBoundsViolations +
          c.totalFogLeakViolations,
        digest: c.cellDigest,
      })),
    },
    null,
    2,
  ),
);
