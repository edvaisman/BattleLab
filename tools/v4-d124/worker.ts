import { writeFileSync } from 'node:fs';
import {
  runD124LongHorizonCampaign,
  toD124SeedRecord,
  type D124OpponentMode,
} from '../../packages/simulation-core/src/v4/d124_long_horizon_nemesis/index.js';

const args = process.argv.slice(2);
const seed = Number(args[0]);
const doctrine = args[1] as D124OpponentMode;
const outFile = args[2];

if (!Number.isInteger(seed) || !doctrine || !outFile) {
  console.error('Usage: worker.ts <seed> <doctrine> <outFile>');
  process.exit(1);
}

const res = runD124LongHorizonCampaign({
  seed,
  opponentMode: doctrine,
  friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
});
const rec = toD124SeedRecord(res);
writeFileSync(outFile, JSON.stringify({ record: rec, daySummaries: res.days.map((d) => ({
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
  enemyStanceCounts: d.enemyStanceCounts,
  bridgeStatusEnd: d.bridgeStatusEnd,
  rosterDrift: d.rosterDrift,
  supplyDriftMax: d.supplyDriftMax,
  meanTickMs: d.meanTickMs,
})) }), 'utf8');
