/**
 * CLI runner for PR #115 — Offline Matched-Opening Handoff to Fair General.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-handoff/run.ts
 *   node --import tsx tools/neon-neural-handoff/run.ts --board neon_long_orchard_wooded
 *   node --import tsx tools/neon-neural-handoff/run.ts --board v3_district --first-seed 15750000 --count 6
 */
import {
  getHandoffWeightsSha256,
  HANDOFF_FIRST_SEED,
  HANDOFF_LAYOUTS,
  HANDOFF_SEED_COUNT,
  runHandoffControlsForSeed,
  runHandoffMatch,
  runNoReserveHandoffControl,
  type HandoffLayout,
} from './study.js';

function parseArgs(argv: string[]) {
  let boards: HandoffLayout[] = [...HANDOFF_LAYOUTS];
  let firstSeed = HANDOFF_FIRST_SEED;
  let count = HANDOFF_SEED_COUNT;
  let skipControls = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--board' && argv[i + 1]) boards = [argv[++i] as HandoffLayout];
    else if (a === '--first-seed' && argv[i + 1]) firstSeed = Number(argv[++i]);
    else if (a === '--count' && argv[i + 1]) count = Number(argv[++i]);
    else if (a === '--skip-controls') skipControls = true;
  }
  return { boards, firstSeed, count, skipControls };
}

const args = parseArgs(process.argv.slice(2));
const weightsSha256 = getHandoffWeightsSha256();

const noReserveControl = args.skipControls ? null : runNoReserveHandoffControl(HANDOFF_FIRST_SEED);
const perBoard = args.boards.map((boardId) => {
  const controls = args.skipControls
    ? []
    : [HANDOFF_FIRST_SEED, HANDOFF_FIRST_SEED + 1].map((seed) =>
        runHandoffControlsForSeed(boardId, seed),
      );

  const runs = [];
  for (let i = 0; i < args.count; i++) {
    const seed = args.firstSeed + i;
    for (const treatment of [
      'offline-handoff-fair-seat0',
      'offline-handoff-fair-seat1',
    ] as const) {
      const r = runHandoffMatch(boardId, seed, treatment);
      runs.push({
        treatment: r.treatment,
        seed: r.seed,
        fairSide: r.fairSides[0],
        neuralSide: 1 - r.fairSides[0],
        openingSnapshotDigest: r.openingSnapshotDigest,
        allReservesReleasedAt20: r.allReservesReleasedAt20,
        winner: r.winner,
        outcomeForNeural: r.outcomeForNeural,
        isDraw: r.isDraw,
        reason: r.reason,
        endTick: r.endTick,
        points: r.points,
        neuralPointDiff: r.neuralPointDiff,
        fairRetainedReportsVision: r.fairRetainedReportsVision,
        fairObservedLock: r.fairObservedLock,
        activeNeuralNormalInference: r.activeNeuralNormalInference,
        acceptedBySide: r.acceptedBySide,
        finalStateDigest: r.finalStateDigest,
      });
    }
  }
  return { boardId, controls, runs };
});

console.log(JSON.stringify({ weightsSha256, noReserveControl, perBoard }, null, 2));
