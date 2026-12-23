/** Second observer for the registered 40 s window. Strip directive/tactic
 * labels, issuer, slot and receipt ordering. Include the posted objective.
 * The caller supplies only setup. No recorded outcomes reach the votes. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { gameFor, type Game } from './trial.js';

const start = 920,
  stop = 1720;
const learned = policyFor('neural-v2');

function work(w: BattleSimulation, side: number) {
  const state = w.mission!.current,
    m = state.generalDecision!.sides[side],
    c = m.chain;
  assert(c && m.lastReviewTick === w.tick && !m.neuralFallback && m.vision === 'fair-reports');
  return m.recipients
    .filter((r) => r.accepted)
    .map((r) => {
      const j = r.groupIndex,
        g = state.groups[j],
        o = g.field!.order;
      assert(w.formations[j].armyId === side && !g.lock && g.assignedAt === w.tick);
      assert(o.issuer && c.commanders[o.issuer.slot].members.includes(j));
      assert.equal(o.task, r.task);
      return { j, task: r.task, post: r.post, x: g.goalX, z: g.goalZ, method: o.method, partner: o.partner };
    })
    .sort((a, b) => a.j - b.j);
}

type Work = ReturnType<typeof work>;
type Turn = { tick: number; own: Work; enemy: Work };
function effects(a: Turn[], b: Turn[], side: 'own' | 'enemy') {
  const changed = a.find((t, i) => i < b.length && digestState(t[side]) !== digestState(b[i][side]));
  if (!changed) return null;
  const i = a.indexOf(changed);
  assert.equal(a[i].tick, b[i].tick);
  return { tick: a[i].tick, normal: a[i][side], pressed: b[i][side] };
}

export function actions(g: Game) {
  const { seat } = g,
    other = 1 - seat;
  let pressed = false,
    chosen = -1;
  const votes: string[] = [],
    turns: Turn[] = [];
  const route: Council = {
    fingerprint: learned.fingerprint,
    pick(...args) {
      const [b, slot, , , menu] = args;
      assert.equal(b.v.vision, 'fair-reports');
      const actor = b.v.side === seat || g.opponent === 'neural-v2' ? learned : scripted;
      const vote = actor.pick(...args);
      if (b.v.tick === start && (b.v.side !== seat || slot === -1)) votes.push(digestState([args, vote]));
      if (b.v.side !== seat || b.v.tick !== start || slot !== -1) return vote;
      assert.equal(chosen, -1);
      const right = menu.findIndex((p) => 'focus' in p && p.focus === 2 && p.id === 'press');
      chosen = pressed && right >= 0 ? right : vote.index;
      return { ...vote, index: chosen };
    },
  };
  const w = new BattleSimulation(
    gameFor({ ...g, legacy: false, arm: 'baseline' }),
    false,
    undefined,
    undefined,
    route,
    () => {
      if (w.tick >= start) turns.push({ tick: w.tick, own: work(w, seat), enemy: work(w, other) });
    },
  );
  while (w.tick < start - 1) {
    assert(w.winnerArmyId < 0);
    w.step();
  }
  const prefix = w.getStateDigest(),
    state = w.captureSnapshot();
  const take = () => {
    chosen = -1;
    votes.length = turns.length = 0;
    const troopTicks = w.formations.map(() => 0);
    while (w.tick < stop && w.winnerArmyId < 0) {
      w.step();
      if (w.tick < start + 100)
        for (const f of w.formations) troopTicks[f.index] += w.mission!.current.groups[f.index].field!.inside;
    }
    assert(turns[0].tick === start);
    return { history: turns.slice(), votes: digestState(votes), chosen, troopTicks, end: w.getStateDigest() };
  };
  const a = take();
  w.restoreSnapshot(state);
  assert.equal(w.getStateDigest(), prefix);
  pressed = true;
  const b = take();
  assert.equal(a.votes, b.votes);
  assert.deepEqual(a.history[0].enemy, b.history[0].enemy);
  if (a.chosen === b.chosen) assert.deepEqual(a, b);
  const own = effects(a.history, b.history, 'own'),
    enemy = effects(a.history, b.history, 'enemy');
  const index =
    own?.tick === start
      ? [...new Set([...own.normal, ...own.pressed].map((o) => o.j))]
          .filter(
            (j) =>
              JSON.stringify(own.normal.find((o) => o.j === j)) !==
              JSON.stringify(own.pressed.find((o) => o.j === j)),
          )
          .sort((x, y) => x - y)
      : [];
  const touched = index.map((j) => ({
    j,
    id: w.formations[j].id,
    role: w.mission!.current.groups[j].profile.role,
    normal: a.troopTicks[j],
    pressed: b.troopTicks[j],
  }));
  return {
    g,
    prefix,
    inputs: a.votes,
    normal: a.chosen,
    pressed: b.chosen,
    ends: [a.end, b.end],
    own,
    enemy,
    touched,
  };
}
