import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D142_AUDIT_SEEDS,
  D142_DEFAULT_MAX_TICKS,
  runD142SymmetryAudit,
} from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/index.js';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const outPath = parseArg('out', 'evidence/d142-audit-report.json');
const maxTicks = Number(parseArg('max-ticks', String(D142_DEFAULT_MAX_TICKS)));
const seedsRaw = parseArg('seeds', '');
const seeds = seedsRaw
  ? seedsRaw.split(',').map((s) => Number(s.trim()))
  : [...D142_AUDIT_SEEDS];

const report = runD142SymmetryAudit(seeds, maxTicks);

mkdirSync(dirname(resolve(outPath)), { recursive: true });
writeFileSync(resolve(outPath), JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log('=== BattleLab D142 Crossing & Supply Mirror Symmetry Audit ===');
console.log(`Report Digest : ${report.reportDigest}`);
console.log(
  `V3 Parity     : ${report.v3Parity.digest} (expected ${report.v3Parity.expected}) -> ${report.v3Parity.pass ? 'PASS' : 'FAIL'}`,
);
for (const [label, b] of [
  ['Crossing BEFORE', report.crossingBefore],
  ['Crossing AFTER ', report.crossingAfter],
  ['Supply   BEFORE', report.supplyBefore],
  ['Supply   AFTER ', report.supplyAfter],
] as const) {
  console.log(
    `${label} (${b.scenarioId}, symExec=${b.symmetricExecution}): S0-D-S1=${b.seat0Wins}-${b.draws}-${b.seat1Wins} | seat0Bias=${b.seat0Bias.toFixed(4)} | meanCtrl=${b.meanCtrlDiff.toFixed(2)} | meanMargin=${b.meanMargin.toFixed(6)} | spawnMax=(${b.maxSpawnAbsDx.toFixed(6)}, ${b.maxSpawnAbsDz.toFixed(6)}) | viol=(${b.conservationViolations},${b.trueDeadViolations},${b.fogLeakViolations},${b.nanViolations})`,
  );
}
console.log(`Saved report  : ${resolve(outPath)}`);
