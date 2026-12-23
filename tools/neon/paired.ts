/** Paired terrain check. Do not infer equal odds from equal heights. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { FIELD_RULES, profileGame, type GeneralMode } from '@battlelab/scenario-schema';

const maps = [
  ['v3_contested_ridge', 'v4_paired_ridge'],
  ['v3_mixed_crossing', 'v4_paired_crossing'],
  ['v4_wooded_valley', 'v4_paired_valley'],
  ['v4_open_steppe', 'v4_paired_steppe'],
] as const;
function run(board: string, seed: number, generals: [GeneralMode, GeneralMode]) {
  const game = profileGame(board, seed)!;
  game.mission!.generals = generals;
  game.mission!.commandRules = FIELD_RULES;
  const w = new BattleSimulation(game, false);
  const limit = game.mission!.seconds * 20;
  const first: number[] = [];
  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (w.tick === 20) for (const i of [1, 11]) first.push(w.mission!.current.groups[i].goalX);
  }
  const score = w.mission!.current.score;
  assert(score.reason && w.winnerArmyId >= 0);
  for (const side of w.mission!.current.generalDecision!.sides)
    assert(!side.neuralFallback && side.vision === 'fair-reports');
  return {
    board,
    seed,
    generals,
    first,
    winner: w.winnerArmyId,
    points: controlPoints(score.controlTicks!),
    remaining: score.present,
    tick: w.tick,
    reason: score.reason,
    digest: w.getStateDigest(),
  };
}
// Same map, seed and seats as the fresh league. Baseline matches for the
// neural comparison already exist there, so only run the rotated variant.
for (let seed = 67000000; seed < 67000032; seed++) {
  const [old, paired] = maps[(seed - 67000000) % maps.length];
  for (const field of [old, paired])
    console.log(JSON.stringify(run(field, seed, ['balanced-v1', 'balanced-v1'])));
  for (const seat of [0, 1])
    console.log(
      JSON.stringify(
        run(paired, seed, seat === 0 ? ['neon-45-v1', 'neural-v2'] : ['neural-v2', 'neon-45-v1']),
      ),
    );
}
