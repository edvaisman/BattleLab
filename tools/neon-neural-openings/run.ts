/**
 * PR #109 CLI runner — Fair vs Neural against matching opponent openings
 * (none, spread-abcd, spread-dcba) on Market District, seeds 15450000..15450003.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-openings/run.ts [--first-seed 15450000] [--count 4] [--skip-checks]
 */
import assert from 'node:assert/strict';
import {
  buildOpponentTapeScenario,
  checkMatchedOpponentTapeGuard,
  getOpeningsWeightsSha256,
  OPENING_TAPES,
  runOpeningGame,
  verifyOpponentTapeExecution,
  verifyPortabilityRoundTrip,
  type OpeningGameResult,
} from './study.js';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const firstSeed = Number(arg('--first-seed', '15450000'));
const count = Number(arg('--count', '4'));
const skipChecks = process.argv.includes('--skip-checks');
assert(firstSeed >= 15_450_000 && firstSeed + count - 1 <= 15_999_999, 'Seeds must stay in development split');

const weightsSha256 = getOpeningsWeightsSha256();
const tapeChecks = [];
let mutatedGuardCaught = false;
let duplicateMatches = false;
let portability: ReturnType<typeof verifyPortabilityRoundTrip> | null = null;

if (!skipChecks) {
  for (const seat of [0, 1] as const) {
    for (const tapeId of OPENING_TAPES) {
      const chk = verifyOpponentTapeExecution(firstSeed, seat, tapeId);
      assert.equal(chk.deliveredAt121, tapeId === 'none' ? 0 : 8);
      assert.equal(chk.allReleasedDuringLock, true);
      assert.equal(chk.allJoinLockedThrough120, true);
      assert.equal(chk.allReleasedAt121, true);
      assert.equal(chk.postsMatchedAtTick20, true);
      tapeChecks.push(chk);
    }
  }
  const a = buildOpponentTapeScenario(firstSeed, 0, 'spread-abcd', 'fair').scenario;
  const b = buildOpponentTapeScenario(firstSeed, 0, 'spread-abcd', 'neural-v1').scenario;
  assert.equal(checkMatchedOpponentTapeGuard(a, b).matched, true);
  const mutated = structuredClone(b);
  mutated.mission!.orders[0].order = 'plaza-d';
  mutatedGuardCaught = !checkMatchedOpponentTapeGuard(a, mutated).matched;
  assert.equal(mutatedGuardCaught, true);

  portability = verifyPortabilityRoundTrip(firstSeed, 0, 'spread-abcd');
  assert.equal(portability.portableDigestMatches, true);
}

const games: OpeningGameResult[] = [];
for (let i = 0; i < count; i++) {
  const seed = firstSeed + i;
  for (const seat of [0, 1] as const) {
    for (const tapeId of OPENING_TAPES) {
      const builtFair = buildOpponentTapeScenario(seed, seat, tapeId, 'fair');
      const builtNeural = buildOpponentTapeScenario(seed, seat, tapeId, 'neural-v1');
      assert.equal(checkMatchedOpponentTapeGuard(builtFair.scenario, builtNeural.scenario).matched, true);

      const gFair = runOpeningGame(seed, seat, tapeId, 'fair', builtFair.scenario);
      const gNeural = runOpeningGame(seed, seat, tapeId, 'neural-v1', builtNeural.scenario);
      games.push(gFair, gNeural);

      if (!skipChecks && i === 0 && seat === 0 && tapeId === 'spread-abcd') {
        const dup = runOpeningGame(seed, seat, tapeId, 'neural-v1', builtNeural.scenario);
        duplicateMatches = dup.digest === gNeural.digest;
        assert.equal(duplicateMatches, true);
      }
    }
  }
}

console.log(
  JSON.stringify(
    {
      weightsSha256,
      firstSeed,
      count,
      tapeChecks,
      mutatedGuardCaught,
      duplicateMatches,
      portability,
      games,
    },
    null,
    2,
  ),
);
