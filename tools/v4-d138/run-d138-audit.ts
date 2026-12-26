import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D138_DEFAULT_DECISION_INTERVAL_TICKS,
  D138_DEFAULT_MAX_TICKS,
  D138_SEALED_SEEDS,
  runD138Audit,
} from '../../packages/simulation-core/src/v4/d138_ridge_symmetry_fix/index.js';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const outPath = parseArg('out', 'evidence/d138-audit-report.json');
const maxTicks = Number(parseArg('max-ticks', String(D138_DEFAULT_MAX_TICKS)));
const decisionInterval = Number(
  parseArg('decision-interval', String(D138_DEFAULT_DECISION_INTERVAL_TICKS)),
);
const seedsRaw = parseArg('seeds', '');
const seeds = seedsRaw
  ? seedsRaw.split(',').map((s) => Number(s.trim()))
  : [...D138_SEALED_SEEDS];

const report = runD138Audit(seeds, maxTicks, decisionInterval);

mkdirSync(dirname(resolve(outPath)), { recursive: true });
writeFileSync(resolve(outPath), JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(`=== BattleLab D138 Ridge Symmetry Audit ===`);
console.log(`Report Digest : ${report.reportDigest}`);
console.log(
  `V3 Parity     : ${report.v3ParityDigest} (expected ${report.v3ParityExpected}) -> ${report.v3ParityPass ? 'PASS' : 'FAIL'}`,
);
console.log(`Divergence (Before v4_symmetric_ridge, seed ${report.divergenceBefore.seed}):`);
console.log(
  `  spawnMax=(${report.divergenceBefore.spawnMaxDx}, ${report.divergenceBefore.spawnMaxDz}) pos@t=${report.divergenceBefore.firstPosDivTick} morale@t=${report.divergenceBefore.firstMoraleDivTick} dmg@t=${report.divergenceBefore.firstDmgDivTick} ctrl@t=${report.divergenceBefore.firstCtrlDivTick}`,
);
console.log(`Divergence (After v4_true_symmetric_ridge, seed ${report.divergenceAfter.seed}):`);
console.log(
  `  spawnMax=(${report.divergenceAfter.spawnMaxDx}, ${report.divergenceAfter.spawnMaxDz}) pos@t=${report.divergenceAfter.firstPosDivTick} morale@t=${report.divergenceAfter.firstMoraleDivTick} dmg@t=${report.divergenceAfter.firstDmgDivTick} ctrl@t=${report.divergenceAfter.firstCtrlDivTick}`,
);
console.log(
  `Before (${report.before.seeds} seeds): S0-D-S1=${report.before.seat0Wins}-${report.before.draws}-${report.before.seat1Wins} | seat0Bias=${report.before.seat0Bias.toFixed(4)} | meanCtrlDiff=${report.before.meanControlDiff.toFixed(2)} | meanMargin=${report.before.meanScoreMargin.toFixed(6)}`,
);
console.log(
  `After  (${report.after.seeds} seeds): S0-D-S1=${report.after.seat0Wins}-${report.after.draws}-${report.after.seat1Wins} | seat0Bias=${report.after.seat0Bias.toFixed(4)} | meanCtrlDiff=${report.after.meanControlDiff.toFixed(2)} | meanMargin=${report.after.meanScoreMargin.toFixed(6)}`,
);
console.log(
  `Violations (After): cons=${report.after.conservationViolations} trueDead=${report.after.trueDeadViolations} fog=${report.after.fogLeakViolations} nan=${report.after.nanViolations}`,
);
console.log(`Saved report  : ${resolve(outPath)}`);
