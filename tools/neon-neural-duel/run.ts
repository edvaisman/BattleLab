/**
 * CLI runner for PR #111 — Head-to-Head Duel: Frozen Neural vs `release-only`.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-duel/run.ts
 *   node --import tsx tools/neon-neural-duel/run.ts --board v3_district --first-seed 15600000 --count 6 --skip-controls
 *   node --import tsx tools/neon-neural-duel/run.ts --trace neon_long_orchard_wooded 15600000 0
 */
import type { ArmyId } from '@battlelab/scenario-schema';
import {
  DUEL_LAYOUTS,
  getDuelWeightsSha256,
  runDuelPairs,
  runNoReserveNegativeControl,
  summarizeDuelPairs,
  traceDuelMatch,
  verifyOpeningMatchAgainstSelfPlay,
  verifyDuelPair,
  type DuelLayout,
} from './study.js';

function parseArgs(argv: string[]) {
  let boards: DuelLayout[] = [...DUEL_LAYOUTS];
  let firstSeed = 15_600_000;
  let count = 12;
  let skipControls = false;
  let traceSpec: { boardId: string; seed: number; neuralSeat: ArmyId } | null = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--board' && argv[i + 1]) {
      boards = [argv[++i] as DuelLayout];
    } else if (a === '--first-seed' && argv[i + 1]) {
      firstSeed = Number(argv[++i]);
    } else if (a === '--count' && argv[i + 1]) {
      count = Number(argv[++i]);
    } else if (a === '--skip-controls') {
      skipControls = true;
    } else if (a === '--trace' && argv[i + 3]) {
      traceSpec = {
        boardId: argv[++i],
        seed: Number(argv[++i]),
        neuralSeat: Number(argv[++i]) as ArmyId,
      };
    } else throw new Error('Unknown or incomplete argument ' + a);
  }
  if (boards.some((b) => !DUEL_LAYOUTS.includes(b))) throw new Error('Expected a #111 layout');
  return { boards, firstSeed, count, skipControls, traceSpec };
}

const args = parseArgs(process.argv.slice(2));
const weightsSha256 = getDuelWeightsSha256();

if (args.traceSpec) {
  const { boardId, seed, neuralSeat } = args.traceSpec;
  const trace = traceDuelMatch(boardId, seed, neuralSeat, 'neural-v1', 'release-only');
  console.log(JSON.stringify({ weightsSha256, trace }, null, 2));
} else {
  const controls = args.skipControls
    ? null
    : {
        noReserveNegativeControl: runNoReserveNegativeControl(15_600_000),
        openingMatchChecks: args.boards.flatMap((boardId) =>
          [15_600_000, 15_600_001].map((seed) => verifyOpeningMatchAgainstSelfPlay(boardId, seed)),
        ),
      };

  const summaries = args.boards.map((boardId) => {
    const pairs = runDuelPairs(boardId, args.firstSeed, args.count);
    return { ...summarizeDuelPairs(boardId, pairs), traces: pairs.flatMap(verifyDuelPair) };
  });

  console.log(JSON.stringify({ weightsSha256, controls, summaries }, null, 2));
}
