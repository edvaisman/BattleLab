import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  D143_AUDIT_SEEDS,
  D143_TICKS,
  runD143ArenaAudit,
  runD143FullAudit,
} from '../../packages/simulation-core/src/v4/d143_army_general_symmetry_fix/index.js';
import type { D143ArenaId } from '../../packages/simulation-core/src/v4/d143_army_general_symmetry_fix/types.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
};

const outPath = arg('--out') ? resolve(arg('--out')!) : null;
const arenaArg = arg('--arena') as D143ArenaId | null;
const modeArg = arg('--mode') as 'before' | 'after' | null;
const ticksArg = arg('--ticks') ? Number(arg('--ticks')) : D143_TICKS;

if (arenaArg && modeArg) {
  const summary = runD143ArenaAudit(arenaArg, modeArg, D143_AUDIT_SEEDS, ticksArg);
  console.log(
    `${summary.arena} [${summary.mode}, symExec=${summary.symmetricExecution}]: S0-D-S1=${summary.s0Wins}-${summary.draws}-${summary.s1Wins}, seat0Bias=${summary.seat0Bias.toFixed(4)}, meanCtrlDiff=${summary.meanCtrlDiff.toFixed(2)}, meanMargin=${summary.meanMargin.toFixed(6)}, firstDiv=[min=${summary.minFirstDivergenceTick}, med=${summary.medianFirstDivergenceTick}, max=${summary.maxFirstDivergenceTick}], spawn=(${summary.maxSpawnDx.toFixed(6)}, ${summary.maxSpawnDz.toFixed(6)}), consViol=${summary.conservationViolations}, nanViol=${summary.nanViolations}`,
  );
  if (outPath) writeFileSync(outPath, JSON.stringify(summary, null, 2));
} else {
  const report = runD143FullAudit(D143_AUDIT_SEEDS, ticksArg);
  console.log(`=== BattleLab Delivery 143 Mirror Symmetry Audit (seeds 212500001-212500012, ${report.ticks} ticks) ===`);
  console.log(`V3 Parity contestedRidge(133000010) tick 200: ${report.v3ParityDigest} (expected ${report.v3ParityExpected}, match=${report.v3ParityMatch})`);
  console.log(`Report Digest: ${report.reportDigest}`);
  console.log('');
  for (const s of report.summaries) {
    console.log(
      `${s.arena} [${s.mode}, symExec=${s.symmetricExecution}]: S0-D-S1=${s.s0Wins}-${s.draws}-${s.s1Wins}, seat0Bias=${s.seat0Bias.toFixed(4)}, meanCtrlDiff=${s.meanCtrlDiff.toFixed(2)}, meanMargin=${s.meanMargin.toFixed(6)}, firstDiv=[min=${s.minFirstDivergenceTick}, med=${s.medianFirstDivergenceTick}, max=${s.maxFirstDivergenceTick}], spawn=(${s.maxSpawnDx.toFixed(6)}, ${s.maxSpawnDz.toFixed(6)}), consViol=${s.conservationViolations}, nanViol=${s.nanViolations}`,
    );
  }
  if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2));
}
