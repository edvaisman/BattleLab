import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D170_DEFAULT_CHECKPOINT_TICK,
  D170_DEFAULT_MAX_TICKS,
  D170_SOLDIERS_PER_ARMY,
  runD170DivisionSoak,
} from '../../packages/simulation-core/src/v4/d170_division_scale_router_v4_soak/index.js';

const outPath = resolve(
  process.argv[2] ?? 'evidence/d170-division-soak-report.json',
);

const maxTicks = D170_DEFAULT_MAX_TICKS;
const checkpointTick = D170_DEFAULT_CHECKPOINT_TICK;

const report = runD170DivisionSoak({
  soldiersPerArmy: D170_SOLDIERS_PER_ARMY,
  maxTicks,
  checkpointTick,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(
  JSON.stringify(
    {
      delivery: report.delivery,
      routerDigest: report.routerDigest,
      allGatesPass: report.allGatesPass,
      summary: report.summary,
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
