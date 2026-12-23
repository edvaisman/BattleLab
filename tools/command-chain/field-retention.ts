/** What if a commander had finished the current advance? Replay every
 * eligible historical choice once. An offline intervention on one pick,
 * never a new option or access to a future measurement during play. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { type ArmyId, FIELD_RULES } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { dispatch, reference, result } from './field-menu.js';

const root = 'benchmarks/v3/chain/field-credit/neon-timing/';
type Update = {
  unit: string;
  tick: number;
  progress: boolean;
  noOrders: number;
  age: number;
  oldX: number;
  oldZ: number;
};
type Game = { id: string; seed: number; seat: ArmyId; digest: string; updates: Update[] };
type Work = ReturnType<typeof dispatch>['work'][number];
interface Fork {
  tick: number;
  slot: number;
  from: string;
  to: string;
  accepted: number[];
  earlier: { id: string; j: number; x: number; z: number; issued: number; distance: number }[];
}
type Order = ReturnType<typeof dispatch>;
interface Mark {
  prefix: string;
  choice: string;
  work: Work[];
  unchanged: string;
  time: number;
}
const games: Game[] = JSON.parse(readFileSync(root + 'updates.json', 'utf8'));
const all = games.map((g) => g.updates.filter((r) => r.progress && r.noOrders > 0));
assert.equal(all.flat().length, 21);
assert.equal(games.length, 6);
const norm = (x: number, z: number, p: { x: number; z: number }) => Math.hypot(x - p.x, z - p.z);
function bySlot(d: Order, k: number) {
  return d.work.filter((a) => d.members![k].includes(a.j));
}
const sign = (p: Fork) => p.tick + '-' + p.slot;
function run(index: number, mode: 'stock' | 'copy' | 'keep', at?: Fork) {
  const r = games[index],
    side = r.seat;
  const wgame = loadGame(r.id);
  assert(wgame?.mission && FIELD_RULES === 'profiles-v8');
  wgame.seed = r.seed;
  wgame.mission.commandRules = FIELD_RULES;
  wgame.mission.generals = side === 0 ? ['neural-v2', 'balanced-v1'] : ['balanced-v1', 'neural-v2'];
  const rows = all[index].filter(
    (u) => !at || (at.tick === u.tick && at.earlier.some((e) => e.id === u.unit)),
  );
  const forks: Fork[] = [],
    marks = new Map<string, Mark>(),
    history = new Map<number, string>();
  const choices = new Map<string, string>();
  let swaps = 0;
  const council: Council = {
    fingerprint: reference.fingerprint,
    pick(...args) {
      const [b, slot, , members, options] = args;
      assert(b.fieldRevision === FIELD_RULES && b.v.vision === 'fair-reports');
      if (b.v.side !== side) return scripted.pick(...args);
      const vote = reference.pick(...args);
      if (slot < 0 || !rows.some((u) => u.tick === b.v.tick) || (at && at.slot !== slot)) return vote;
      const old = options[vote.index];
      assert('orders' in old);
      // Only the frozen address selects the decision. Read targets and
      // available options from this commander's own request, never from the field observer.
      const earlier = members.flatMap((g) => {
        const row = rows.find((u) => u.tick === b.v.tick && u.unit === g.id);
        if (!row || !old.orders.some((o) => o.groupIndex === g.index)) return [];
        assert.equal(g.lastAssigned, b.v.tick - row.age);
        assert(norm(g.goal.x, g.goal.z, { x: row.oldX, z: row.oldZ }) < 1e-5);
        return [
          {
            id: g.id,
            j: g.index,
            x: g.goal.x,
            z: g.goal.z,
            issued: g.lastAssigned,
            distance: norm(g.x, g.z, g.goal),
          },
        ];
      });
      if (!earlier.length) return vote;
      const ids = options.flatMap((o, k) => ('orders' in o && !o.orders.length ? [k] : []));
      assert.equal(ids.length, 1);
      const k = ids[0];
      assert.equal(options[k].id, 'continue');
      const fork: Fork = {
        tick: b.v.tick,
        slot,
        from: old.id,
        to: options[k].id,
        accepted: old.orders.map((o) => o.groupIndex).sort((a, b) => a - b),
        earlier,
      };
      if (at) assert.deepEqual(fork, at);
      forks.push(fork);
      choices.set(sign(fork), digestState({ args, vote }));
      if (mode === 'stock') return vote;
      swaps++;
      return { ...vote, index: mode === 'copy' ? vote.index : k };
    },
  };
  const w = new BattleSimulation(wgame, false, undefined, undefined, council, () => {
    const tick = w.tick;
    for (const fork of forks.filter((f) => f.tick === tick)) {
      const d = dispatch(w, side),
        k = fork.slot;
      const memory = w.mission!.current.generalDecision!.sides[side].chain!;
      const work = bySlot(d, k);
      assert.deepEqual(
        work.map((a) => a.j),
        mode === 'keep' ? [] : fork.accepted,
      );
      const other = {
        ...d,
        work: d.work.filter((a) => !d.members![k].includes(a.j)),
        directive: memory.directive,
        siblings: memory.commanders.filter((c) => c.slot !== k),
        army: memory.memory,
        field: memory.commanders[k].memory,
        duty: memory.commanders[k].duty,
        enemy: dispatch(w, (1 - side) as ArmyId),
      };
      const tag = sign(fork);
      marks.set(tag, {
        prefix: history.get(tick)!,
        choice: choices.get(tag)!,
        unchanged: digestState(other),
        work,
        time: tick,
      });
    }
  });
  const goals = r.updates.filter((u) => u.progress && u.noOrders > 0);
  const tracked = [...new Set(goals.map((u) => u.unit))].map((id) => w.formations.find((f) => f.id === id)!);
  const watch = () => {
    const s = w.mission!.current,
      clock = s.score.controlTicks!;
    return {
      clock: clock.slice(),
      states: tracked.map((f) => {
        const g = s.groups[f.index];
        return {
          x: f.centroidX,
          z: f.centroidZ,
          inside: g.field!.inside,
          alive: f.aliveCount,
          ready: !!f.aliveCount && !f.isRouting && !g.lock && g.released,
          issued: g.assignedAt,
        };
      }),
    };
  };
  const samples = new Map<number, ReturnType<typeof watch>>();
  while (w.winnerArmyId < 0 && w.tick < wgame.mission.seconds * 20) {
    const tick = w.tick + 1;
    if (rows.some((u) => u.tick === tick)) history.set(tick, w.getStateDigest());
    w.step();
    if (rows.some((u) => tick >= u.tick && tick < u.tick + 600)) samples.set(tick, watch());
  }
  const outcome = result(w, side);
  if (mode !== 'keep') assert.equal(outcome.digest, r.digest);
  if (at) assert.equal(swaps, 1);
  assert.equal(forks.flatMap((f) => f.earlier).length, rows.length);
  for (const m of marks.values()) assert(m.prefix && m.choice && m.unchanged);
  assert.equal(marks.size, forks.length);
  return { forks, outcome, marks, samples, ids: tracked.map((f) => f.index) };
}
type Run = ReturnType<typeof run>;
function compare(a: Run, b: Run, f: Fork, seat: ArmyId) {
  const key = sign(f);
  const first = a.marks.get(key)!,
    opposite = b.marks.get(key)!;
  assert.deepEqual({ ...first, work: [] }, opposite);
  assert(first.work.length > 0);
  assert.deepEqual(a.ids, b.ids);
  const start = f.tick,
    n = Math.min(600, a.outcome.ticks - start + 1, b.outcome.ticks - start + 1);
  const windows = [100, 200, 600].filter((t) => t <= n);
  if (!windows.includes(n)) windows.push(n);
  const dim = (run: Run, limit: number) => {
    const squad = f.earlier.map((g) => {
      const k = run.ids.indexOf(g.j);
      assert(k >= 0);
      let nearest = Infinity,
        arrived = -1,
        assigned = -1,
        peopleTicks = 0,
        active = true,
        valid = 0;
      for (let dt = 0; dt < limit; dt++) {
        const it = run.samples.get(start + dt)!.states[k];
        if (dt === 0) assert.equal(it.issued, run === a ? start : g.issued);
        peopleTicks += it.inside;
        if (dt > 0 && assigned < 0 && it.issued > start) assigned = dt;
        if (!it.ready) active = false;
        if (!active) continue;
        valid++;
        nearest = Math.min(nearest, norm(it.x, it.z, g));
        if (nearest <= 12 && arrived < 0) arrived = dt;
      }
      return {
        unit: g.id,
        peopleTicks,
        nearest: valid ? nearest : null,
        arrived,
        valid,
        nextOrder: assigned,
      };
    });
    const before = run.samples.get(start)!.clock,
      last = run.samples.get(start + limit - 1)!.clock;
    return { squad, own: last[seat] - before[seat], enemy: last[1 - seat] - before[1 - seat] };
  };
  let moves = -1;
  for (let dt = 0; dt < n; dt++) {
    const q = a.samples.get(start + dt)!,
      r = b.samples.get(start + dt)!;
    if (
      f.earlier.some((g) => {
        const j = a.ids.indexOf(g.j),
          p = q.states[j];
        return norm(p.x, p.z, r.states[j]) > 1e-5;
      })
    ) {
      moves = dt;
      break;
    }
  }
  return {
    fork: f,
    initial: first,
    kept: b.outcome,
    moves,
    windows: windows.map((t) => ({ ticks: t, stock: dim(a, t), keep: dim(b, t) })),
  };
}

const dir = process.argv.includes('--write');
const only = process.argv.find((s) => s.startsWith('--case='))?.slice(7);
if (only) assert(/^[0-5]$/.test(only));
for (const [i, r] of games.entries()) {
  if (only && i !== Number(only)) continue;
  const a = run(i, 'stock');
  console.log(i, r.id, r.seat, a.forks.length, a.outcome.margin);
  const twin = run(i, 'copy', a.forks[0]);
  assert.deepEqual(twin.outcome, a.outcome);
  assert.deepEqual(twin.marks.get(sign(a.forks[0])), a.marks.get(sign(a.forks[0])));
  for (const [t, frame] of twin.samples) assert.deepEqual(a.samples.get(t), frame);
  const forked = a.forks.map((f) => {
    const change = compare(a, run(i, 'keep', f), f, r.seat);
    console.log(
      i,
      f.tick,
      f.slot,
      f.from,
      f.earlier.map((g) => g.id),
      change.moves,
      change.kept.margin,
    );
    return change;
  });
  const file = root + 'continue-' + i + '.json';
  const report =
    JSON.stringify(
      { id: r.id, seed: r.seed, seat: r.seat, base: a.outcome, nullDigest: twin.outcome.digest, forked },
      (_k, v) => (typeof v === 'number' ? Number(v.toFixed(7)) : v),
    ) + '\n';
  if (dir) writeFileSync(file, report);
  else assert.equal(readFileSync(file, 'utf8'), report);
}
