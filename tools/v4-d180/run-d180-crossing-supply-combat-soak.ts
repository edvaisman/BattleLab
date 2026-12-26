import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D180_DEFAULT_CHECKPOINT_TICK,
  D180_DEFAULT_MAX_TICKS,
  D180_SNAPSHOT_INTERVAL_TICKS,
  D180_SOLDIERS_PER_ARMY,
  runD180CrossingSupplyCombatSoak,
} from '../../packages/simulation-core/src/v4/d180_crossing_supply_combat_soak/index.js';

const outPath = resolve(
  process.argv[2] ?? 'evidence/d180-crossing-supply-combat-soak-report.json',
);

const report = runD180CrossingSupplyCombatSoak({
  soldiersPerArmy: D180_SOLDIERS_PER_ARMY,
  maxTicks: D180_DEFAULT_MAX_TICKS,
  checkpointTick: D180_DEFAULT_CHECKPOINT_TICK,
  snapshotIntervalTicks: D180_SNAPSHOT_INTERVAL_TICKS,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(
  JSON.stringify(
    {
      delivery: report.delivery,
      arenas: report.arenas,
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
