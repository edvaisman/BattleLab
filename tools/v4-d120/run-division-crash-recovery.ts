import fs from 'node:fs';
import path from 'node:path';
import {
  D120_DEFAULT_SEED,
  runD120DivisionCrashRecoveryAudit,
} from '../../packages/simulation-core/src/v4/d120_division_crash_recovery/index.js';

function main(): void {
  const args = process.argv.slice(2);
  let seed = D120_DEFAULT_SEED;
  let outPath: string | null = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--seed' && args[i + 1]) {
      seed = Number(args[++i]);
    } else if (a === '--out' && args[i + 1]) {
      outPath = args[++i];
    }
  }

  const report = runD120DivisionCrashRecoveryAudit(seed);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  console.log(JSON.stringify(report, null, 2));
  if (!report.allChecksPassed) {
    process.exitCode = 1;
  }
}

main();
