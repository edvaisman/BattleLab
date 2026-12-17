import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';

/** Compare the *next* recurrent update. The negative control erases only
 * the neural memory in a separate in-memory copy. Never modify a real save. */
export function checkContinuation(id: string, seed: number) {
  const game = loadGame(id);
  assert(game?.mission?.engine === 'command-v1');
  assert(Number.isInteger(seed) && seed >= 10000000 && seed < 20000000);
  game.seed = seed;
  game.mission.generals = ['neural-v1', 'fair'];
  const live = new BattleSimulation(game);
  const read = (w: BattleSimulation) => w.mission!.current.generalDecision?.sides[0];
  while (live.winnerArmyId < 0 && live.tick < 1200 && !read(live)?.neuralMemory) live.step();
  const snap = live.captureSnapshot();
  const prior = read(live)?.neuralMemory;
  assert(prior, 'No recurrent choice before cut');
  const erased = structuredClone(snap);
  delete erased.mission!.generalDecision!.sides[0].neuralMemory;
  const restored = new BattleSimulation(game),
    negative = new BattleSimulation(game);
  restored.resumeMission(snap);
  negative.resumeMission(erased);
  while (live.tick < snap.tick + 2400 && live.winnerArmyId < 0) {
    live.step();
    restored.step();
    negative.step();
    if (read(live)?.neuralMemory === prior) continue;
    const summarize = (w: BattleSimulation) => {
      const d = read(w)!;
      return {
        tick: w.tick,
        memory: digestState(d.neuralMemory),
        plan: d.planId,
        logit: d.chosenScore,
        orders: d.recipients.filter((r) => r.accepted).map((r) => [r.groupId, r.task, r.post]),
      };
    };
    assert.equal(live.getStateDigest(), restored.getStateDigest(), 'Resume diverged');
    return {
      id,
      seed,
      cut: snap.tick,
      live: summarize(live),
      restored: summarize(restored),
      erased: summarize(negative),
    };
  }
  throw Error('No second choice in the observation window');
}
