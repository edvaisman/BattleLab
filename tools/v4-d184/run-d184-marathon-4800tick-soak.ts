import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D184_DEFAULT_CHECKPOINT_TICKS,
  D184_DEFAULT_MAX_TICKS,
  D184_SNAPSHOT_INTERVAL_TICKS,
  D184_SOLDIERS_PER_ARMY,
  runD184MarathonSoak,
} from '../../packages/simulation-core/src/v4/d184_marathon_4800tick_soak/index.js';

const outPath = resolve(
  process.argv[2] ?? 'evidence/d184-marathon-4800tick-soak-report.json',
);

const report = runD184MarathonSoak({
  soldiersPerArmy: D184_SOLDIERS_PER_ARMY,
  maxTicks: D184_DEFAULT_MAX_TICKS,
  checkpointTicks: D184_DEFAULT_CHECKPOINT_TICKS,
  snapshotIntervalTicks: D184_SNAPSHOT_INTERVAL_TICKS,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(
  JSON.stringify(
    {
      delivery: report.delivery,
      arena: report.arena,
      championRouterDigest: report.championRouterDigest,
      challengerRouterDigest: report.challengerRouterDigest,
      allGatesPass: report.allGatesPass,
      summary: report.summary,
      v3Parity: report.v3Parity,
      marathonDigest: report.marathonDigest,
      outputPath: outPath,
    },
    null,
    2,
  ),
);

if (!report.allGatesPass) {
  process.exitCode = 1;
}
