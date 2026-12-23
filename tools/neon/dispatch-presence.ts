/** Measure friendly feet inside the objective, irrespective of the group's
 * current assignment. Useful when an ordered unit changes posts in place.
 * The scripts that choose an order never read these results. */
import assert from 'node:assert/strict';
import { profileGame, SUPPLY_POSTS } from '@battlelab/scenario-schema';
import { BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const opponents = ['daring-v1', 'disciplined-v1', 'maneuvering-v1', 'economical-v1'] as const;
for (let i = 0; i < 8; i++)
  for (const seat of [0, 1] as const) {
    const seed = 68970000 + i,
      foe = opponents[Math.floor(i / 2)];
    const game = profileGame('v4_supply_lines', seed)!;
    game.mission!.generals = seat === 0 ? ['balanced-v1', foe] : [foe, 'balanced-v1'];
    const w = new BattleSimulation(game, false),
      api = new MatchContinuityAdapter();
    api.setUiState({ controlledSide: seat });
    const roster = w.formations.filter((f) => f.armyId === seat);
    const spears = roster.find((f) => f.id === 'side' + seat + '_9')!;
    const mounted = roster.find((f) => f.id === 'side' + seat + '_10')!;
    const center = SUPPLY_POSTS[1];
    function presence(f: typeof mounted) {
      const g = w.mission!.current.groups[f.index];
      let inside = 0;
      for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++) {
        if (unpackLifecycle(w.identityPacked[j]) !== LifecycleState.ALIVE || w.mission!.carried[j]) continue;
        const x = w.kinematicsA[4 * j] - center.x,
          z = w.kinematicsA[4 * j + 1] - center.z;
        if (x * x + z * z <= center.radius ** 2) inside++;
      }
      return { inside, people: f.aliveCount, post: g.post, atPost: g.field!.inside, locked: g.lock };
    }
    while (w.tick < 520) w.step();
    const root = w.getStateDigest();
    assert.ok(api.issueOrder(w, mounted.id, 'reinforce-center').ok);
    while (w.tick < 3600 && w.winnerArmyId < 0) {
      w.step();
      const event = w.mission!.current.reinforcements?.[0];
      if (event?.status !== 'waiting') break;
    }
    const event = w.mission!.current.reinforcements![0];
    assert.equal(event.status, 'called');
    const call = structuredClone(event);
    const before = presence(mounted),
      other = presence(spears);
    assert.equal(before.locked, null);
    w.step();
    const after = presence(mounted);
    if (event.sent) {
      assert.equal(after.post, 1);
      assert.equal(after.inside, after.atPost);
    }
    console.log(JSON.stringify({ seed, seat, root, call, before, other, after, reaction: event }));
  }
