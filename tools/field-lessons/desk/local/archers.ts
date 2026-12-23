/** Isolate the two legal choices in the Ridge example. No direct edits to
 * movement, tasks, memory, or a directive's menu of permitted actions. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { BattleSimulation } from '@battlelab/simulation-core';
import { unpackFormationIdx } from '../../../../packages/simulation-core/src/types.js';
import { policyFor } from '../../../../packages/simulation-core/src/v3/chain/controller.js';
import type { Council } from '../../../../packages/simulation-core/src/v3/chain/review.js';
import { field } from '../../../../apps/web/src/desk/engine.js';
import { finish } from '../../../../apps/web/src/desk/report.js';
import { Watch } from '../../../../apps/web/src/desk/standing.js';
import { suggestion } from '../../../../apps/web/src/desk/standing-panel.js';
import type { Setup } from '../../../../apps/web/src/desk/rules.js';

const issue = 1220,
  left = 3,
  right = 4;
const arms = ['protect_drive', 'protect_spread', 'press_drive', 'press_spread'] as const;
type Arm = (typeof arms)[number];
type World = BattleSimulation;
type State = ReturnType<World['captureSnapshot']>;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const compact = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

function accepted(w: World) {
  const mission = w.mission!.current;
  return mission.generalDecision!.sides.map((s) => {
    assert(s.vision === 'fair-reports' && s.lastReviewTick === w.tick && !s.neuralFallback);
    return s.recipients
      .filter((r) => r.accepted)
      .map((r) => {
        const unit = r.groupIndex,
          g = mission.groups[unit],
          o = g.field!.order;
        assert(g.assignedAt === w.tick && !g.lock && o.issuer);
        return {
          unit,
          slot: o.issuer.slot,
          task: r.task,
          method: o.method,
          partner: o.partner,
          x: g.goalX,
          z: g.goalZ,
        };
      })
      .sort((a, b) => a.unit - b.unit);
  });
}
function read(w: World, i: number) {
  const g = w.mission!.current.groups[i],
    f = w.formations[i],
    field = g.field!,
    l = field.leg;
  return {
    unit: i,
    x: f.centroidX,
    z: f.centroidZ,
    anchor: [f.anchorX, f.anchorZ],
    assigned: g.assignedAt,
    post: [g.goalX, g.goalZ],
    partner: field.order.partner,
    method: field.order.method,
    leg: l ? [l.intent, l.x, l.z, l.facing, l.expires] : null,
    intent: g.intent,
    reason: g.reason,
    alive: f.aliveCount,
    spent: g.stats.spent,
    supported: field.stats.supported,
    inside: field.inside,
  };
}
function create(setup: Setup, arm: Arm, saved?: State) {
  const press = arm.startsWith('press'),
    local = arm.endsWith('drive') ? 'drive' : 'spread';
  const watch = new Watch({ ...suggestion, fallback: 'local' }, setup.start, setup.side, press);
  const player = policyFor('neural-v2'),
    enemy = policyFor(setup.rival);
  const proof: {
    hq?: string;
    hqMemory?: string;
    local?: string;
    localMemory?: string;
    choices?: string[];
    normal?: string;
    duty?: string;
  } = {};
  const policy: Council = {
    fingerprint: 'command-desk-v1',
    pick(...args) {
      const [b, slot, duty, , menu] = args;
      assert(b.v.vision === 'fair-reports' && b.fieldRevision === 'profiles-v8');
      if (b.v.side !== setup.side) return enemy.pick(...args);
      const vote = player.pick(...args),
        requested = watch.decide(b, slot, menu, vote);
      if (b.v.tick !== issue) return requested;
      assert(vote.memory);
      if (slot === -1) {
        assert(!proof.hq && watch.receipt.order?.tick === issue);
        assert(watch.receipt.order.local?.choice === 'press');
        assert.equal(menu[vote.index].id, 'protect');
        proof.hq = digest([args, vote]);
        proof.hqMemory = digest(vote.memory);
        return requested;
      }
      // There is no menu for left or right. Only the center commander votes.
      assert(slot === 1 && !proof.local && duty === (press ? 'press' : 'continue'));
      const index = menu.findIndex((q) => q.id === local);
      assert(index >= 0);
      const option = menu[index];
      assert('orders' in option && option.orders.length === 1 && option.orders[0].groupIndex === right);
      proof.local = digest([args, vote]);
      proof.localMemory = digest(vote.memory);
      proof.duty = duty;
      proof.choices = menu.map((q) => q.id);
      proof.normal = menu[vote.index].id;
      assert.equal(proof.normal, press ? 'spread' : 'drive');
      return { ...vote, index };
    },
  };
  const w = new BattleSimulation(field(setup), false, undefined, undefined, policy);
  if (saved) w.restoreSnapshot(structuredClone(saved));
  while (w.tick < issue - 1) w.step();
  assert.equal(w.tick, issue - 1);
  assert(!watch.receipt.order);
  const prefix = w.getStateDigest();
  const before = [read(w, left), read(w, right)];
  w.step();
  const chain = w.mission!.current.generalDecision!.sides[setup.side].chain!;
  assert(proof.hq && proof.local);
  assert.equal(chain.directive, press ? 'press' : 'protect');
  assert.equal(chain.focus, press ? 1 : 0);
  assert.equal(chain.transfers.length, 0);
  assert.equal(digest(chain.memory), proof.hqMemory);
  assert.equal(digest(chain.commanders[1].memory), proof.localMemory);
  assert.equal(chain.commanders[1].tactic, local);
  assert.equal(chain.commanders[0].choices, 1);
  assert.equal(chain.commanders[2].choices, 1);
  const initial = {
    arm,
    prefix,
    proof,
    before,
    order: watch.receipt.order,
    orders: accepted(w),
    after: [read(w, left), read(w, right)],
  };
  return { w, initial };
}
type Branch = ReturnType<typeof create>;

function differenceIndex(x: Float32Array | Uint32Array | Int32Array | Uint16Array, y: typeof x) {
  if (
    Buffer.from(x.buffer, x.byteOffset, x.byteLength).equals(
      Buffer.from(y.buffer, y.byteOffset, y.byteLength),
    )
  )
    return -1;
  return x.findIndex((v, i) => !Object.is(v, y[i]));
}
function pair(a: Branch, b: Branch) {
  const x = a.w,
    y = b.w;
  const changes: Record<
    string,
    { tick: number; unit?: number; agent?: number; before?: unknown; after?: unknown }
  > = {};
  const samples: { tick: number; left: unknown; right: unknown }[] = [];
  let through = 0;
  const fields = [
    'kinematicsA',
    'kinematicsB',
    'steeringMeta',
    'identityPacked',
    'stamina',
    'hp',
    'ammo',
    'targetId',
    'attackCooldown',
  ] as const;
  function compare() {
    const tick = x.tick;
    if (tick !== y.tick) return;
    through = tick;
    for (const k of fields) {
      if (changes[k]) continue;
      const idx = differenceIndex(x[k], y[k]);
      if (idx < 0) continue;
      const agent = Math.floor(idx / (x[k].length / x.agentCount));
      changes[k] = {
        tick,
        agent,
        unit: unpackFormationIdx(x.identityPacked[agent]),
        before: x[k][idx],
        after: y[k][idx],
      };
    }
    for (const u of [left, right]) {
      const t = u === left ? 'left' : 'right';
      const p = read(x, u),
        q = read(y, u);
      for (const key of [
        'post',
        'assigned',
        'anchor',
        'leg',
        'intent',
        'spent',
        'supported',
        'alive',
        'inside',
      ] as const) {
        const name = t + '_' + key;
        if (!changes[name] && !same(p[key], q[key]))
          changes[name] = { tick, unit: u, before: p[key], after: q[key] };
      }
      if (!changes[t + '_marker'] && (p.x !== q.x || p.z !== q.z))
        changes[t + '_marker'] = { tick, unit: u, before: [p.x, p.z], after: [q.x, q.z] };
    }
    if (tick % 100 === 20) {
      const off = accepted(x),
        on = accepted(y);
      for (const [name, j] of [
        ['army', 0],
        ['opponent', 1],
        ['laterArmy', 0],
        ['answer', 0],
      ] as const) {
        if (changes[name] || same(off[j], on[j])) continue;
        if (name === 'laterArmy' && tick === issue) continue;
        if (name === 'answer' && (!changes.opponent || tick <= changes.opponent.tick)) continue;
        changes[name] = { tick, before: off[j], after: on[j] };
      }
    }
    if (!changes.score && !same(x.mission!.current.score.controlTicks, y.mission!.current.score.controlTicks))
      changes.score = { tick };
    if (!changes.deaths) {
      const i = x.formations.findIndex((f, j) => f.aliveCount !== y.formations[j].aliveCount);
      if (i !== -1) changes.deaths = { tick, unit: i };
    }
    if ([issue, issue + 5, issue + 99, issue + 399].includes(tick))
      samples.push({ tick, left: [read(x, left), read(y, left)], right: [read(x, right), read(y, right)] });
  }
  return {
    compare,
    result: () => ({ before: a.initial.arm, after: b.initial.arm, changes, through, samples }),
  };
}

function run(example: string, restore: boolean) {
  const source = JSON.parse(readFileSync(example, 'utf8'));
  const setup: Setup = source.setup;
  assert.deepEqual(setup, {
    field: 'v3_contested_ridge',
    seed: 56001000,
    side: 0,
    start: 920,
    rival: 'balanced-v1',
  });
  const first = create(setup, arms[0]);
  let saved: State | undefined;
  if (restore) {
    const rival = policyFor(setup.rival),
      ours = policyFor('neural-v2');
    const w = new BattleSimulation(field(setup), false, undefined, undefined, {
      fingerprint: 'command-desk-v1',
      pick(...args) {
        return (args[0].v.side === 0 ? ours : rival).pick(...args);
      },
    });
    while (w.tick < issue - 1) w.step();
    saved = w.captureSnapshot();
  }
  const branches = arms.map((name, i) => (i === 0 && !restore ? first : create(setup, name, saved)));
  const initial = branches.map((r) => r.initial);
  for (const [k, t] of initial.entries()) {
    const other = initial[k < 2 ? 0 : 3],
      p = first.initial;
    assert.equal(t.prefix, p.prefix);
    assert.deepEqual(t.before, p.before);
    assert.deepEqual(t.order, source.local.record.order);
    assert.equal(t.proof.hq, p.proof.hq);
    assert.equal(t.proof.hqMemory, p.proof.hqMemory);
    assert.deepEqual(t.proof, other.proof);
    assert.deepEqual(t.orders[1], p.orders[1]);
    const baseline = source.local.without,
      actual = source.local.assigned;
    assert.deepEqual(t.orders[0], [
      ...(k < 2 ? baseline.filter((o: { unit: number }) => o.unit === left) : []),
      ...(k % 2 === 0 ? baseline : actual).filter((o: { unit: number }) => o.unit === right),
    ]);
  }
  const pairs = [
    [0, 1],
    [2, 3],
    [0, 2],
    [1, 3],
    [0, 3],
  ].map(([a, b]) => pair(branches[a], branches[b]));
  console.log('Verified all four accepted orders', restore ? 'restored' : 'from start');
  for (;;) {
    for (const trial of pairs) trial.compare();
    if (branches.every((b) => b.w.winnerArmyId >= 0)) break;
    for (const { w } of branches)
      if (w.winnerArmyId < 0) {
        assert(w.tick < w.mission!.spec.seconds * 20);
        w.step();
      }
  }
  const outcomes = branches.map(({ w, initial }) => ({
    arm: initial.arm,
    ending: finish(w, 0),
    state: w.getStateDigest(),
  }));
  assert.deepEqual(outcomes[0].ending, source.released.ending);
  assert.deepEqual(outcomes[3].ending, source.local.ending);
  const compare = pairs.map((p) => p.result());
  for (const q of compare) {
    const a = outcomes.find((x) => x.arm === q.before)!,
      b = outcomes.find((x) => x.arm === q.after)!;
    assert.equal(q.through, Math.min(a.ending.tick, b.ending.tick));
    assert.equal(q.changes.army.tick, issue);
    assert(!q.changes.opponent || q.changes.opponent.tick > issue);
  }
  for (const q of outcomes)
    console.log(q.arm, q.ending.winner, q.ending.own, q.ending.other, q.ending.losses);
  return compact({ setup, issue, initial, outcomes, compare });
}
const example = process.argv[2],
  target = process.argv[3];
assert(example && target);
const result = run(example, false);
const again = run(example, true);
assert.deepEqual(result, again);
writeFileSync(target, JSON.stringify({ ...result, duplicate: digest(again) }) + '\n', { flag: 'wx' });
console.log('Verified from the start and a checkpoint', digest(again));
