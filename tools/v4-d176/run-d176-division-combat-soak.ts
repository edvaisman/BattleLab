import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D176_DEFAULT_CHECKPOINT_TICK,
  D176_DEFAULT_MAX_TICKS,
  D176_SNAPSHOT_INTERVAL_TICKS,
  D176_SOLDIERS_PER_ARMY,
  runD176DivisionCombatSoak,
} from '../../packages/simulation-core/src/v4/d176_division_combat_soak/index.js';

const outPath = resolve(
  process.argv[2] ?? 'evidence/d176-division-combat-soak-report.json',
);

const report = runD176DivisionCombatSoak({
  soldiersPerArmy: D176_SOLDIERS_PER_ARMY,
  maxTicks: D176_DEFAULT_MAX_TICKS,
  checkpointTick: D176_DEFAULT_CHECKPOINT_TICK,
  snapshotIntervalTicks: D176_SNAPSHOT_INTERVAL_TICKS,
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
