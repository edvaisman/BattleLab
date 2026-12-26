import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D188_DEFAULT_CHECKPOINT_TICKS,
  D188_DEFAULT_MAX_TICKS,
  D188_SNAPSHOT_INTERVAL_TICKS,
  D188_SOLDIERS_PER_ARMY,
  runD188CrossingSupplyMarathonSoak,
} from '../../packages/simulation-core/src/v4/d188_crossing_supply_marathon_soak/index.js';

const outPath = resolve(
  process.argv[2] ?? 'evidence/d188-crossing-supply-marathon-soak-report.json',
);

const report = runD188CrossingSupplyMarathonSoak({
  soldiersPerArmy: D188_SOLDIERS_PER_ARMY,
  maxTicks: D188_DEFAULT_MAX_TICKS,
  checkpointTicks: D188_DEFAULT_CHECKPOINT_TICKS,
  snapshotIntervalTicks: D188_SNAPSHOT_INTERVAL_TICKS,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(
  JSON.stringify(
    {
      delivery: report.delivery,
      arenas: report.arenas,
      championRouterDigest: report.championRouterDigest,
      challengerRouterDigest: report.challengerRouterDigest,
      allGatesPass: report.allGatesPass,
      summary: report.summary,
      seatSwapSymmetry: report.seatSwapSymmetry,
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
