import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D174_DEFAULT_CHECKPOINT_TICK,
  D174_DEFAULT_MAX_TICKS,
  D174_SOLDIERS_PER_ARMY,
  runD174DivisionSoak,
} from '../../packages/simulation-core/src/v4/d174_division_scale_v4v3_soak/index.js';

const outPath = resolve(
  process.argv[2] ?? 'evidence/d174-division-v4v3-soak-report.json',
);

const report = runD174DivisionSoak({
  soldiersPerArmy: D174_SOLDIERS_PER_ARMY,
  maxTicks: D174_DEFAULT_MAX_TICKS,
  checkpointTick: D174_DEFAULT_CHECKPOINT_TICK,
  includeRidgeH2H: true,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(
  JSON.stringify(
    {
      delivery: report.delivery,
      challengerRouterDigest: report.challengerRouterDigest,
      championRouterDigest: report.championRouterDigest,
      allGatesPass: report.allGatesPass,
      summary: report.summary,
      seatSwapSymmetry: report.seatSwapSymmetry,
      v3Parity: report.v3Parity,
      reportDigest: report.reportDigest,
      outputPath: outPath,
    },
    null,
    2,
  ),
);

if (!report.allGatesPass) {
  process.exitCode = 1;
}
