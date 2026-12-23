/** Disaggregate superseded accepted work. A new order can continue the same
 * movement. This observer never changes a vote. Only the untouched team. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { FIELD_RULES, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { dispatch, reference, result } from './field-menu.js';

const root = 'benchmarks/v3/chain/field-credit/neon-timing/';
interface Input {
  seed: number;
  seat: ArmyId;
  id: string;
  orders: string;
  base: ReturnType<typeof result>;
  tally: { accepted: number; superseded: number; fromOutside: number; reached: number };
}
type Work = ReturnType<typeof dispatch>['work'][number];
type Task = Work & {
  tick: number;
  start: number;
  nearest: number;
  arrived: boolean;
  inside: boolean;
  slot: number;
  duty: string;
};
interface Option {
  choices: number;
  keepsUnit: number;
  noOrders: number;
  closest: number;
}
const distance = (x: number, z: number, u: { x: number; z: number }) => Math.hypot(x - u.x, z - u.z);

function follow(r: Input) {
  const s = loadGame(r.id);
  assert(s?.mission && FIELD_RULES === 'profiles-v8');
  const { seat, seed } = r;
  s.seed = seed;
  s.mission.commandRules = FIELD_RULES;
  s.mission.generals = seat === 0 ? ['neural-v2', 'balanced-v1'] : ['balanced-v1', 'neural-v2'];
  const active = new Map<number, Task>(),
    menu = new Map<number, Option>();
  const updates: ReturnType<typeof change>[] = [];
  const all: unknown[] = [];
  let accepted = 0,
    outside = 0,
    reached = 0;
  const c: Council = {
    fingerprint: reference.fingerprint,
    pick(...args) {
      const [b, slot, , , options] = args;
      assert(b.v.vision === 'fair-reports' && b.fieldRevision === FIELD_RULES);
      if (b.v.side !== seat) return scripted.pick(...args);
      const p = reference.pick(...args);
      if (slot < 0) return p;
      const picked = options[p.index];
      assert('orders' in picked);
      for (const o of picked.orders) {
        const j = o.groupIndex,
          prior = active.get(j);
        if (!prior) continue;
        let keepsUnit = 0,
          noOrders = 0,
          closest = Infinity;
        for (const proposal of options) {
          assert('orders' in proposal);
          if (!proposal.orders.length) noOrders++;
          const a = proposal.orders.find((q) => q.groupIndex === j);
          if (!a) keepsUnit++;
          else closest = Math.min(closest, distance(a.x, a.z, prior));
        }
        assert(Number.isFinite(closest) && !menu.has(j));
        menu.set(j, { choices: options.length, keepsUnit, noOrders, closest });
      }
      return p;
    },
  };
  function change(w: BattleSimulation, prior: Task, next: Task, options: Option) {
    const f = w.formations[prior.j];
    const remaining = distance(f.centroidX, f.centroidZ, prior);
    const shift = distance(next.x, next.z, prior);
    const dir =
      (prior.x - f.centroidX) * (next.x - f.centroidX) + (prior.z - f.centroidZ) * (next.z - f.centroidZ);
    const sameAssignment =
      prior.method === next.method && prior.task === next.task && prior.partner === next.partner;
    return {
      unit: f.id,
      tick: next.tick,
      age: next.tick - prior.tick,
      role: f.unitType,
      oldMethod: prior.method,
      newMethod: next.method,
      oldTask: prior.task,
      newTask: next.task,
      oldDuty: prior.duty,
      newDuty: next.duty,
      movedSlot: prior.slot !== next.slot,
      inside: prior.inside,
      started: prior.start,
      nearest: prior.nearest,
      remaining,
      shift,
      sameAssignment,
      sameGoal: shift < 1e-6,
      near: shift <= 12,
      progress: remaining < prior.start - 1,
      newIsNear: next.start <= 12,
      reversal: next.start > 12 && dir < 0,
      ...options,
      oldX: prior.x,
      oldZ: prior.z,
      watch: 0,
      afterArrival: -1,
    };
  }
  const w = new BattleSimulation(s, false, undefined, undefined, c, () => {
    const state = w.mission!.current;
    const own = state.generalDecision!.sides[seat];
    const work = dispatch(w, seat).work;
    if (work.length) all.push([w.tick, work]);
    for (const item of work) {
      const { j } = item,
        f = w.formations[j],
        issuer = state.groups[j].field!.order.issuer!;
      const start = distance(f.centroidX, f.centroidZ, item);
      const now = {
        ...item,
        start,
        tick: w.tick,
        slot: issuer.slot,
        duty: issuer.duty,
        nearest: start,
        arrived: start <= 12,
        inside: false,
      };
      const old = active.get(j);
      if (old && !old.arrived) {
        const n = own.chain!.commanders[now.slot].choices;
        const offer = menu.get(j) ?? {
          choices: 1,
          keepsUnit: 0,
          noOrders: 0,
          closest: distance(item.x, item.z, old),
        };
        assert.equal(offer.choices, n);
        updates.push(change(w, old, now, offer));
      }
      active.set(j, now);
      accepted++;
      if (!now.arrived) outside++;
    }
    menu.clear();
  });
  const index = new Map(w.formations.map((f) => [f.id, f.index]));
  while (w.winnerArmyId < 0 && w.tick < s.mission.seconds * 20) {
    w.step();
    const groups = w.mission!.current.groups;
    for (const [j, u] of active) {
      const f = w.formations[j],
        g = groups[j];
      if (g.lock || !g.released || f.isRouting || !f.aliveCount) {
        active.delete(j);
        continue;
      }
      u.inside ||= g.field!.inside > 0;
      u.nearest = Math.min(u.nearest, distance(f.centroidX, f.centroidZ, u));
      if (!u.arrived && u.nearest <= 12) {
        u.arrived = true;
        reached++;
      }
    }
    for (let i = updates.length - 1; i >= 0 && w.tick - updates[i].tick < 200; i--) {
      const k = updates[i],
        j = index.get(k.unit)!,
        f = w.formations[j];
      if (
        k.afterArrival >= 0 ||
        k.watch !== w.tick - k.tick ||
        f.isRouting ||
        !f.aliveCount ||
        groups[j].lock ||
        !groups[j].released
      )
        continue;
      k.watch++;
      if (Math.hypot(f.centroidX - k.oldX, f.centroidZ - k.oldZ) <= 12) k.afterArrival = w.tick - k.tick;
    }
  }
  assert.equal(digestState(all), r.orders);
  assert.deepEqual(result(w, seat), r.base);
  assert.equal(accepted, r.tally.accepted);
  assert.equal(outside, r.tally.fromOutside);
  assert.equal(reached, r.tally.reached);
  assert.equal(updates.length, r.tally.superseded);
  console.log(r.id, seat, accepted, updates.length);
  return { seed, id: r.id, seat, digest: r.base.digest, updates };
}
const games: Input[] = gunzipSync(readFileSync(root + 'released.jsonl.gz'))
  .toString('utf8')
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s))
  .filter((r) => r.rules === FIELD_RULES);
assert.equal(games.length, 6);
const report = games.map(follow);
assert.equal(
  report.reduce((a, r) => a + r.updates.length, 0),
  270,
);
const text = JSON.stringify(report, (_k, v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)) + '\n';
if (process.argv.includes('--write')) writeFileSync(root + 'updates.json', text);
else assert.equal(text, readFileSync(root + 'updates.json', 'utf8'));
