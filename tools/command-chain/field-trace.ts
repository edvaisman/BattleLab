/** On development games, inspect exactly one changed order, starting from
 * the same deployed state and keeping the original continuation on both sides. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BattleSimulation, digestState, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import original from '../../packages/simulation-core/src/v3/chain/weights.json';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { chooser, dispatch, reference, result, setup, type Fixture } from './field-menu.js';
import type { matchField } from './field-race.js';

const root = 'benchmarks/v3/chain/field-credit/';
type Row = ReturnType<typeof matchField>;
const json = (name: string) => JSON.parse(readFileSync(root + name + '.json', 'utf8'));
const selection = json('selection'),
  head = json(selection.team + '/head');
assert.equal(selection.weights, head.team);
assert.deepEqual(Object.keys(head.layers).sort(), ['actor', 'logit']);
const challenger = council({ ...original, commander: { ...original.commander, ...head.layers } });
function rows(team: string): Row[] {
  const files = json('dev/' + team).files as Array<{ file: string }>;
  return files.flatMap((f) =>
    gunzipSync(readFileSync(root + 'dev/' + f.file))
      .toString()
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line)),
  );
}
const baseline = rows('released'),
  trial = rows('once'),
  full = rows(selection.team);
assert(baseline.length === 576 && trial.length === 576 && full.length === 576);

function inspect(i: number) {
  const a = baseline[i],
    b = trial[i],
    c = full[i];
  const d = b.change!;
  assert.deepEqual(c.change, d);
  const job: Fixture = { id: b.id, seat: b.seat, seed: b.seed, rival: b.rival };
  for (const r of [a, b, c]) assert.deepEqual({ id: r.id, seat: r.seat, seed: r.seed, rival: r.rival }, job);
  const side = job.seat,
    t = d.tick,
    other = 1 - side;
  let seen = 0;
  let decision: unknown;
  let members: number[] = [];
  const normal = chooser(job, reference, 'released');
  const changed: Council = {
    fingerprint: normal.fingerprint,
    pick(...args) {
      const p = normal.pick(...args);
      const [board, slot, duty, units, options, old] = args;
      if (board.v.side !== side || slot < 0 || seen) return p;
      const q = challenger.pick(...args);
      assert.deepEqual(p.memory, q.memory);
      if (p.index === q.index) return p;
      seen++;
      const input = observe(board, slot, duty, units, options);
      assert.equal(digestState([input, old, p.memory]), d.input);
      assert.deepEqual(
        [board.v.tick, slot, duty, options[p.index].id, options[q.index].id],
        [t, d.slot, d.duty, d.from, d.to],
      );
      members = units.map((u) => u.index);
      decision = {
        ...d,
        units: units.map((u) => ({ id: u.id, people: u.people, role: u.role, inside: u.inside })),
        reports: board.v.dispatches.filter((r) => members.includes(r.source)),
        proposals: options.map((o, k) => ({ action: o.id, old: p.logits[k], candidate: q.logits[k] })),
      };
      // Use the original score record and recurrent state, as in matchField('once').
      return { ...p, index: q.index };
    },
  };
  type Work = ReturnType<typeof dispatch>;
  const armies = [normal, changed].map((policy) => {
    const orders = new Map<number, Work[]>();
    const w = new BattleSimulation(setup(job), false, undefined, undefined, policy, () => {
      orders.set(w.tick, [dispatch(w, 0), dispatch(w, 1)]);
    });
    return { w, orders };
  });
  const [x, y] = armies.map((run) => run.w);
  const first: Record<string, { tick: number; group?: string; formation?: string; values?: unknown }> = {};
  const orderTrace: unknown[] = [];
  let prefix = '';
  while (x.winnerArmyId < 0 && y.winnerArmyId < 0) {
    x.step();
    y.step();
    const tick = x.tick;
    assert(tick === y.tick && tick <= Math.min(a.base.ticks, b.base.ticks));
    if (tick === t - 1) {
      prefix = x.getStateDigest();
      assert.equal(y.getStateDigest(), prefix);
    }
    if (tick < t) continue;
    const left = armies[0].orders.get(tick);
    if (left) {
      const right = armies[1].orders.get(tick)!;
      if (tick === t) {
        assert.deepEqual(left[other], right[other]);
        assert.deepEqual(left[side].members![d.slot], members);
        const rest = (r: Work) => ({ ...r, work: r.work.filter((o) => !members.includes(o.j)) });
        assert.deepEqual(rest(left[side]), rest(right[side]));
        assert.notDeepEqual(left[side].work, right[side].work);
      }
      for (const s of [side, other]) {
        if (digestState(left[s].work) !== digestState(right[s].work)) {
          const key = tick === t ? 'issued' : s === side ? 'follow' : 'reply';
          if (!first[key]) {
            first[key] = { tick };
            const info = (o: Work) => ({ plan: o.plan, focus: o.focus, work: o.work });
            orderTrace.push({ tick, side: s, old: info(left[s]), once: info(right[s]) });
          }
        }
      }
    }
    const A = x.mission!.current,
      B = y.mission!.current;
    if (!first.motion)
      for (const f of x.formations) {
        let found = false;
        for (let k = f.startAgentIdx; k < f.startAgentIdx + f.initialCount; k++) {
          if (
            unpackLifecycle(x.identityPacked[k]) > LifecycleState.ROUTING ||
            unpackLifecycle(y.identityPacked[k]) > LifecycleState.ROUTING
          )
            continue;
          if (
            x.kinematicsA[4 * k] !== y.kinematicsA[4 * k] ||
            x.kinematicsA[4 * k + 1] !== y.kinematicsA[4 * k + 1]
          ) {
            first.motion = {
              tick,
              group: f.id,
              formation: f.name,
              values: [x, y].map((w) => [w.kinematicsA[4 * k], w.kinematicsA[4 * k + 1]]),
            };
            found = true;
            break;
          }
        }
        if (found) break;
      }
    for (const k of ['inside', 'controlTicks', 'present'] as const) {
      const u = A.score[k]!,
        v = B.score[k]!;
      if (!first[k] && (u[0] !== v[0] || u[1] !== v[1])) first[k] = { tick, values: [u.slice(), v.slice()] };
    }
  }
  assert.equal(seen, 1);
  for (const [w, r] of [
    [x, a],
    [y, b],
  ] as const) {
    while (w.winnerArmyId < 0 && w.tick < r.base.ticks) w.step();
    assert.deepEqual(result(w, side), r.base);
  }
  return {
    i,
    ...job,
    prefix,
    decision,
    first,
    orderTrace,
    original: a.base,
    oneChange: b.base,
    full: c.base,
  };
}

function flips(sign: number) {
  return trial
    .map((r, i) => (Math.sign(r.base.score - baseline[i].base.score) === sign ? i : -1))
    .filter((i) => i >= 0);
}
const up = flips(1),
  down = flips(-1);
// Prefer a gain and loss from the same board, opponent and action switch.
// Use fixed schedule order to break ties. Do not use the final suite.
const category = (i: number) => {
  const r = trial[i];
  return [r.id, r.rival, r.change!.from, r.change!.to].join('/');
};
const gain = up.find((i) => down.some((j) => category(i) === category(j))) ?? up[0];
const loss = down.find((j) => gain !== undefined && category(gain) === category(j)) ?? down[0];
const examples = [gain, loss].filter((i) => i !== undefined).map(inspect);
const cross: Record<string, number> = {};
for (const [i, r] of trial.entries()) {
  const key = [r, full[i]]
    .map((x) => ['loss', 'same', 'gain'][Math.sign(x.base.score - baseline[i].base.score) + 1])
    .join('-');
  cross[key] = (cross[key] ?? 0) + 1;
}
console.log(
  JSON.stringify(
    { team: selection.weights, oneGain: up.length, oneLoss: down.length, oneThenFull: cross, examples },
    null,
    2,
  ),
);
