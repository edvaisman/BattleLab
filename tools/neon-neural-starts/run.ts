/**
 * CLI runner for PR #114 — Equal-Opening Comparison of Training Starts (173, 174, 175).
 *
 * Usage:
 *   node --import tsx tools/neon-neural-starts/run.ts
 *   node --import tsx tools/neon-neural-starts/run.ts --first-seed 15700000 --count 4
 *   node --import tsx tools/neon-neural-starts/run.ts --first-seed 15700004 --count 4 --skip-controls
 */
import {
  findFirstDifferingDispatch,
  loadVerifiedActors,
  runStartsStudy,
  runStartsVerificationControls,
  STARTS_FIRST_SEED,
  STARTS_SEED_COUNT,
} from './study.js';

function parseArgs(argv: string[]) {
  let firstSeed = STARTS_FIRST_SEED;
  let count = STARTS_SEED_COUNT;
  let skipControls = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--first-seed' && argv[i + 1]) firstSeed = Number(argv[++i]);
    else if (a === '--count' && argv[i + 1]) count = Number(argv[++i]);
    else if (a === '--skip-controls') skipControls = true;
  }
  return { firstSeed, count, skipControls };
}

const args = parseArgs(process.argv.slice(2));
const actors = loadVerifiedActors();
const controls = args.skipControls ? null : runStartsVerificationControls([15_700_000, 15_700_001]);
const results = runStartsStudy(args.firstSeed, args.count);

// Capture first differing dispatches on the first seed in this slice (seat 0) for 174 vs 173 and 175 vs 173.
const findRun = (start: 173 | 174 | 175, opening: 'keep' | 'reinforce') =>
  results.find(
    (r) => r.seed === args.firstSeed && r.side === 0 && r.start === start && r.forcedOpening === opening,
  );

const firstDiffs = {
  seed: args.firstSeed,
  side: 0,
  reinforce_174_vs_173:
    findRun(174, 'reinforce') && findRun(173, 'reinforce')
      ? findFirstDifferingDispatch(findRun(173, 'reinforce')!, findRun(174, 'reinforce')!)
      : null,
  reinforce_175_vs_173:
    findRun(175, 'reinforce') && findRun(173, 'reinforce')
      ? findFirstDifferingDispatch(findRun(173, 'reinforce')!, findRun(175, 'reinforce')!)
      : null,
  keep_174_vs_173:
    findRun(174, 'keep') && findRun(173, 'keep')
      ? findFirstDifferingDispatch(findRun(173, 'keep')!, findRun(174, 'keep')!)
      : null,
  keep_175_vs_173:
    findRun(175, 'keep') && findRun(173, 'keep')
      ? findFirstDifferingDispatch(findRun(173, 'keep')!, findRun(175, 'keep')!)
      : null,
};

console.log(
  JSON.stringify(
    {
      checksums: {
        173: actors[173].checksum,
        174: actors[174].checksum,
        175: actors[175].checksum,
      },
      controls,
      firstDiffs,
      results: results.map(({ dispatches: _d, ...rest }) => rest),
    },
    null,
    2,
  ),
);
