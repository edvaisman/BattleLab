import { writeFileSync } from 'node:fs';
import {
  runD132AblationCampaign,
  toD132SeedRecord,
  type D132AblationConfigId,
} from '../../packages/simulation-core/src/v4/d132_division_ablation/index.js';

const args = process.argv.slice(2);
const seed = Number(args[0]);
const configId = args[1] as D132AblationConfigId;
const outFile = args[2];

if (!Number.isInteger(seed) || !configId || !outFile) {
  console.error('Usage: worker.ts <seed> <configId> <outFile>');
  process.exit(1);
}

const res = runD132AblationCampaign({ seed, configId });
const rec = toD132SeedRecord(res);
writeFileSync(
  outFile,
  JSON.stringify({
    record: rec,
    daySummaries: res.days.map((d) => ({
      dayNumber: d.dayNumber,
      terrainPreset: d.terrainPreset,
      ticksRun: d.ticksRun,
      xOffsetMeters: d.xOffsetMeters,
      blueStartAlive: d.blueStartAlive,
      blueEndAlive: d.blueEndAlive,
      blueSimDeaths: d.blueSimDeaths,
      enemyStartAlive: d.enemyStartAlive,
      enemyEndAlive: d.enemyEndAlive,
      enemySimDeaths: d.enemySimDeaths,
      peakEngagedCount: d.peakEngagedCount,
      downsThisDay: d.downsThisDay,
      rescuesThisDay: d.rescuesThisDay,
      evacuationsThisDay: d.evacuationsThisDay,
      permanentKiaThisDay: d.permanentKiaThisDay,
      bleedoutDeathsThisDay: d.bleedoutDeathsThisDay,
      combatKiaWhileDownedThisDay: d.combatKiaWhileDownedThisDay,
      nonEvacuatedWoundedThisDay: d.nonEvacuatedWoundedThisDay,
      refusalsThisDay: d.refusalsThisDay,
      bridgeStatusEnd: d.bridgeStatusEnd,
      bridgeDeadlockTicksThisDay: d.bridgeDeadlockTicksThisDay,
      rosterDrift: d.rosterDrift,
      supplyDriftMax: d.supplyDriftMax,
      meanTickMs: d.meanTickMs,
    })),
  }),
  'utf8',
);
