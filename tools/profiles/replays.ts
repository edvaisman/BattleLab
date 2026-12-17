/** Play portable setups on the uninstrumented engine. Restart at an actual
 * review boundary and check the complete result against the original run.
 * Distinguish a repeated receipt from reattaching a partner after recovery. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseScenarioJson, serializeScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { replacementReady } from '../../packages/simulation-core/src/v3/chain/coordination.js';
import { RecoveryLog } from './strain.js';
import { name, readTrace, schedule } from './league.js';

function current(w: BattleSimulation, i: number) {
  const g = w.mission!.current.groups[i],
    o = g.field!.order;
  return {
    tick: o.tick,
    slot: o.issuer?.slot,
    method: o.method,
    task: o.task,
    post: g.post,
    partner: o.partner,
    x: o.x,
    z: o.z,
    held: !g.released,
  };
}
function replay(root: string, game: ScenarioV1, spot: number) {
  const t = readTrace(root, game),
    s = t.summary;
  const id = name(game),
    out = join(root, 'replays'),
    log = join(out, id + '.inspection.json');
  mkdirSync(out, { recursive: true });
  const data = serializeScenario(game),
    file = join(out, id + '.battlelab.json');
  if (existsSync(log) && JSON.parse(readFileSync(log, 'utf8')).version === 5) {
    assert.equal(JSON.parse(readFileSync(log, 'utf8')).digest, s.digest);
    assert.equal(readFileSync(file, 'utf8'), data);
    return;
  }
  const a = parseScenarioJson(data).value;
  assert.deepEqual(a, game);
  writeFileSync(file, data);
  let w = new BattleSimulation(a, false);
  const restores: number[] = [],
    repeated: unknown[] = [],
    unchanged: unknown[] = [],
    detached: unknown[] = [];
  const reviews = new Map<number, Array<(typeof t.records)[number]>>();
  for (const r of t.records) {
    if (!reviews.has(r.acceptedTick)) reviews.set(r.acceptedTick, []);
    reviews.get(r.acceptedTick)!.push(r);
  }
  const suspension = Math.min(820, 20 + 100 * Math.max(0, Math.floor((s.tick - 22) / 100))) + spot;
  function condition(i: number) {
    const f = w.formations[i],
      g = w.mission!.current.groups[i],
      v = g.field!;
    return {
      tick: w.tick,
      x: f.centroidX,
      z: f.centroidZ,
      intent: g.intent,
      assignment: v.order.tick,
      active: f.aliveCount > 0 && !f.isRouting,
      stamina: f.avgStamina,
      stress: v.stress,
      inside: v.inside,
    };
  }
  type Condition = ReturnType<typeof condition>;
  type Handoff = {
    tick: number;
    i: number;
    partner: number;
    from: number;
    support: number;
    start: number;
    closest: number;
    stop: string;
    end: number;
    completed?: number;
    incumbent: Condition;
    incoming: Condition;
    atHandover?: Condition;
    supportAtHandover?: Condition;
    after200?: Condition;
    feetAbsent: number;
    noCover: number;
    formationDistance?: number;
    goalDistance?: number;
    readyAfterStep?: boolean;
    incumbentInside?: number;
    replacementInside?: number;
    priorIntent?: string;
    finalIntent?: string;
  };
  const handoffs: Handoff[] = [],
    open = new Map<number, Handoff>();
  // Follow the original body for ten seconds even when the order has ended.
  // Do not attribute stamina after reassignment solely to this handover.
  const follow = new Map<number, Handoff[]>();
  const recovery = new RecoveryLog();
  let checked = 0;
  while (w.tick < s.tick && w.winnerArmyId < 0) {
    if (w.tick === suspension) {
      const snapshot = structuredClone(w.captureSnapshot()),
        digest = w.getStateDigest();
      const fresh = new BattleSimulation(structuredClone(game), false);
      fresh.resumeMission(snapshot);
      assert.equal(fresh.getStateDigest(), digest);
      w = fresh;
      restores.push(w.tick);
    }
    const orders = reviews.get(w.tick + 1);
    const before = orders?.map((r) => current(w, r.groupIndex));
    const positions = [...open.values()].map((h) => w.mission!.current.groups[h.i].intent);
    w.step();
    recovery.step(w);
    const state = w.mission!.current;
    for (const h of follow.get(w.tick) ?? []) h.after200 = condition(h.i);
    follow.delete(w.tick);
    function separation(i: number, j: number) {
      const f = w.formations[i],
        g = w.formations[j];
      return Math.hypot(f.centroidX - g.centroidX, f.centroidZ - g.centroidZ);
    }
    const close = (h: Handoff, why: string) => {
      h.end = w.tick;
      h.stop = why;
      open.delete(h.i);
    };
    const prior = new Map([...open.keys()].map((k, i) => [k, positions[i]]));
    orders?.forEach((r, k) => {
      const i = r.groupIndex,
        prior = before![k],
        after = current(w, i);
      const label = { tick: w.tick, id: r.groupId, prior, after };
      const changed =
        prior.post !== after.post ||
        prior.task !== after.task ||
        prior.slot !== after.slot ||
        prior.held !== after.held ||
        prior.method !== after.method ||
        prior.partner !== after.partner ||
        Math.hypot(prior.x - after.x, prior.z - after.z) > 0.1;
      if (!changed) unchanged.push(label);
      if (r.changeKind === 'noop-repeat') repeated.push(label);
      if ((a.formations[after.partner]?.id ?? '') !== r.partnerId)
        detached.push({ ...label, expected: r.partnerId });
      if (r.task === 'rally') {
        if (open.has(i)) close(open.get(i)!, 'superseded');
        const j = a.formations.findIndex((f) => f.id === r.partnerId);
        assert(j >= 0);
        const start = separation(i, j),
          h = {
            tick: w.tick,
            i,
            partner: j,
            start,
            closest: start,
            from: state.groups[i].field!.inside,
            support: state.groups[j].field!.inside,
            incumbent: condition(i),
            incoming: condition(j),
            feetAbsent: 0,
            noCover: 0,
            stop: 'finish',
            end: s.tick,
          };
        handoffs.push(h);
        open.set(i, h);
      }
      checked++;
    });
    for (const [i, h] of open) {
      const j = h.partner;
      const g = state.groups[i],
        p = state.groups[j],
        f = g.field!,
        o = f.order,
        ally = w.formations[j];
      const distance = separation(i, j);
      if (f.handedOver && f.reliefArrived === w.tick && o.tick === h.tick) {
        h.completed = w.tick;
        h.closest = Math.min(distance, h.closest);
        h.atHandover = condition(i);
        h.supportAtHandover = condition(j);
        const next = w.tick + 200;
        if (!follow.has(next)) follow.set(next, []);
        follow.get(next)!.push(h);
        h.formationDistance = distance;
        h.goalDistance = Math.hypot(ally.centroidX - p.goalX, ally.centroidZ - p.goalZ);
        h.incumbentInside = f.inside;
        h.replacementInside = p.field!.inside;
        h.readyAfterStep = replacementReady(w, state, j);
        h.priorIntent = prior.get(i);
        h.finalIntent = g.intent;
        close(h, 'handover');
        continue;
      }
      if (!w.formations[i].aliveCount || w.formations[i].isRouting) close(h, 'outgoing lost');
      else if (!ally.aliveCount || ally.isRouting) close(h, 'replacement lost');
      else if (o.tick !== h.tick || o.task !== 'rally' || o.partner !== j)
        close(h, orders?.some((r) => r.groupIndex === i || r.groupIndex === j) ? 'superseded' : 'detached');
      else {
        h.closest = Math.min(distance, h.closest);
        if (h.from > 0 && !f.inside && !p.field!.inside) h.feetAbsent++;
        if (!f.inside && !['hold', 'guard', 'contest'].includes(g.intent)) h.noCover++;
      }
    }
  }
  assert.equal(checked, t.records.length);
  assert.equal(w.tick, s.tick);
  assert.equal(w.winnerArmyId, s.winner);
  assert.equal(w.getStateDigest(), s.digest);
  assert.equal(restores.length, 1);
  const result = {
    version: 5,
    handoffs,
    spans: recovery.complete(),
    game: id,
    checked,
    restores,
    repeated,
    unchanged,
    detached,
    digest: s.digest,
  };
  writeFileSync(log, JSON.stringify(result) + '\n');
  console.log(id, checked, restores[0], repeated.length, unchanged.length, detached.length, s.digest);
}
const [root, phase = 'listing', worker = '0', workers = '1'] = process.argv.slice(2);
assert(root && (phase === 'league' || phase === 'listing' || phase === 'transfer'));
for (const [index, game] of schedule(phase).entries())
  if (index % Number(workers) === Number(worker)) replay(root, game, (index % 3) - 1);
