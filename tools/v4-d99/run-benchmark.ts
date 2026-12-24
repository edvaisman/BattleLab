import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../../packages/simulation-core/src/types.js';
import { runD99BenchmarkMatrix } from '../../packages/simulation-core/src/v4/d99_combined_ops_live_campaign/index.js';

const outDir = process.argv[2] ?? 'evidence';
mkdirSync(outDir, { recursive: true });

const report = runD99BenchmarkMatrix();
writeFileSync(join(outDir, 'd99-benchmark-report.json'), JSON.stringify(report, null, 2));
writeFileSync(
  join(outDir, 'd99-matrix-summary.json'),
  JSON.stringify(
    {
      seedPartition: report.seedPartition,
      devSeeds: report.devSeeds,
      sealedSeeds: report.sealedSeeds,
      survivalLift: report.survivalLift,
      matrixSummary: report.matrixSummary,
    },
    null,
    2,
  ),
);

// V3 parity check
const v3Sim = new BattleSimulation(contestedRidge(133_000_010));
for (let t = 0; t < 200; t++) v3Sim.step(FIXED_DT);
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
  ),
);

console.log('D99 matrix complete. Survival lift:', JSON.stringify(report.survivalLift));
console.log('V3 digest:', v3Digest);
