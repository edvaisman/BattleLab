/** Is sending the other spear group enough? Check both seats and four rivals.
 * This is a fixed schedule. The only casualty signal comes from our own side. */
import assert from 'node:assert/strict';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const foes = ['daring-v1', 'disciplined-v1', 'maneuvering-v1', 'economical-v1'] as const;
const checks = ['only9', 'onLoss'] as const;
const full = ['delegate', 'only2', 'only9', 'onLoss', 'standTogether', 'release2'] as const;
for (let i = 0; i < 14; i++)
  for (const seat of [0, 1] as const) {
    const revisit = i < 6;
    const seed = revisit ? 68930000 + i : 68940000 + i - 6;
    const opponent = foes[revisit ? Math.floor(i / 3) : Math.floor((i - 6) / 2)];
    const game = profileGame('v4_supply_lines', seed)!;
    game.mission!.generals = seat === 0 ? ['balanced-v1', opponent] : [opponent, 'balanced-v1'];
    const start = () => new BattleSimulation(structuredClone(game), false);
    const initial = start();
    while (initial.tick < 520) initial.step();
    const root = initial.getStateDigest(),
      snap = initial.captureSnapshot();
    for (const arm of revisit ? checks : full) {
      const w = start();
      w.resumeMission(structuredClone(snap));
      assert.equal(w.getStateDigest(), root);
      const get = (k: 2 | 9) => w.formations.find((f) => f.id === 'side' + seat + '_' + k)!;
      const main = get(2),
        relief = get(9);
      const input = new MatchContinuityAdapter();
      input.setUiState({ controlledSide: seat });
      const orders: unknown[] = [];
      function issue(group: 2 | 9, directive: 'supply-center' | 'release') {
        const unit = get(group);
        const g = w.mission!.current.groups[unit.index];
        const outcome = input.issueOrder(w, unit.id, directive);
        orders.push({
          tick: w.tick,
          group: unit.id,
          order: directive,
          from: g.post,
          assigned: g.released,
          n: unit.aliveCount,
          ok: outcome.ok,
          error: outcome.error ?? null,
        });
        if (outcome.ok) assert.equal(outcome.value!.tick, w.tick + 1);
      }
      const bind = arm === 'only2' || arm === 'standTogether' || arm === 'release2';
      if (bind) issue(2, 'supply-center');
      if (arm === 'only9') issue(9, 'supply-center');
      let atLoss: number | null = null;
      let entered: number | null = null,
        firstHalf: number | null = null;
      let ownControl = 0;
      const control = [0, 0, 0, 0, 0];
      const initialPost = w.mission!.current.groups[relief.index].post;
      while (w.tick < 3600 && w.winnerArmyId < 0) {
        w.step();
        const state = w.mission!.current;
        state.score.zones.forEach((z, k) => {
          if (z.leader === seat) control[k]++;
        });
        const reserve = state.groups[relief.index],
          front = state.groups[main.index];
        if (front.lock) ownControl++;
        if (reserve.post === 1) {
          if (entered === null && reserve.field!.inside > 0) entered = w.tick;
          if (firstHalf === null && reserve.field!.inside >= 100) firstHalf = w.tick;
        }
        if (w.winnerArmyId < 0 && atLoss === null && main.aliveCount <= 160) {
          atLoss = w.tick;
          if (arm === 'onLoss' || arm === 'standTogether' || arm === 'release2') issue(9, 'supply-center');
          if (arm === 'release2') issue(2, 'release');
        }
      }
      const score = w.mission!.current.score;
      assert(w.winnerArmyId >= 0 && score.reason);
      console.log(
        JSON.stringify({
          seed,
          seat,
          opponent,
          arm,
          root,
          initialPost,
          orders,
          tape: w.mission!.spec.orders,
          atLoss,
          entered,
          firstHalf,
          ownControl,
          control,
          points: controlPoints(score.controlTicks!),
          tick: w.tick,
          reason: score.reason,
          winner: w.winnerArmyId,
          main: main.aliveCount,
          relief: relief.aliveCount,
          army: w.formations.filter((g) => g.armyId === seat).reduce((x, u) => x + u.aliveCount, 0),
          digest: w.getStateDigest(),
        }),
      );
    }
  }
