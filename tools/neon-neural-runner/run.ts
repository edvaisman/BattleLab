/**
 * CLI runner for PR #112 — First Later Command vs Runner-Up on Salt Plain.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-runner/run.ts
 *   node --import tsx tools/neon-neural-runner/run.ts --first-seed 15650000 --count 24
 *   node --import tsx tools/neon-neural-runner/run.ts --control-only
 */
import {
  getRunnerWeightsSha256,
  runControl15200030,
  runRunnerStudy,
  STUDY_FIRST_SEED,
  STUDY_SEED_COUNT,
} from './study.js';

function parseArgs(argv: string[]) {
  let firstSeed = STUDY_FIRST_SEED;
  let count = STUDY_SEED_COUNT;
  let controlOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--first-seed' && argv[i + 1]) firstSeed = Number(argv[++i]);
    else if (a === '--count' && argv[i + 1]) count = Number(argv[++i]);
    else if (a === '--control-only') controlOnly = true;
    else throw new Error('Unknown or incomplete argument ' + a);
  }
  return { firstSeed, count, controlOnly };
}

const args = parseArgs(process.argv.slice(2));
const weightsSha256 = getRunnerWeightsSha256();
const control = runControl15200030();
const study = args.controlOnly ? null : runRunnerStudy(args.firstSeed, args.count);

console.log(JSON.stringify({ weightsSha256, control, study }, null, 2));
