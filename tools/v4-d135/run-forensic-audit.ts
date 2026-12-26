import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D135_DEFAULT_DECISION_INTERVAL_TICKS,
  D135_DEFAULT_MAX_TICKS,
  D135_SEALED_SEEDS,
  runD135ForensicAudit,
} from '../../packages/simulation-core/src/v4/d135_seat_bias_audit/index.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const outPath = resolve(getArg('--out', 'artifacts/d135/d135-forensic-report.json'));
const maxTicks = Number(getArg('--max-ticks', String(D135_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  getArg('--decision-interval', String(D135_DEFAULT_DECISION_INTERVAL_TICKS)),
);
const seedsArg = getArg('--seeds', '');
const seeds = seedsArg
  ? seedsArg.split(',').map((s) => Number(s.trim()))
  : D135_SEALED_SEEDS;

const t0 = Date.now();
const report = runD135ForensicAudit({
  seeds,
  maxTicks,
  decisionIntervalTicks,
});
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(`D135 Forensic Audit complete in ${elapsedSec}s`);
console.log(`Report digest: ${report.reportDigest}`);
console.log(`Output: ${outPath}`);
console.log('\nMirror Match Seat-0 Bias (rules_baseline vs rules_baseline):');
for (const batch of Object.values(report.mirrorBatches)) {
  console.log(
    `  ${batch.label.padEnd(40)} gens=[${batch.generals.join(',')}] ` +
      `S0=${batch.seat0Wins} S1=${batch.seat1Wins} D=${batch.draws} ` +
      `seat0Bias=${batch.seat0Bias.toFixed(4)} meanMargin=${batch.meanScoreMargin.toFixed(6)}`,
  );
}
console.log('\nRoot Causes:');
for (const rc of report.rootCauses) {
  console.log(`- ${rc}`);
}
