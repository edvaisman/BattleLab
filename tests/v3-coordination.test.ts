import { expect, it } from 'vitest';
import { createMission, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import { checked } from '../tools/v3-panel/command-fixture.js';
import { coordinate } from '../packages/simulation-core/src/v3/commander.js';
import { reviewPassages } from '../packages/simulation-core/src/v3/passage.js';

function run(w: BattleSimulation, tick: number) {
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  return w.mission!.current;
}
function world(raw: ScenarioV1) {
  raw.mission!.engine = 'command-v1';
  return new BattleSimulation(checked(raw), false);
}

function encounter(side: number) {
  const s = createMission('crossroads');
  const red = s.formations[2],
    blue = s.formations[12];
  Object.assign(red, { x: 0, z: 5, duty: 'line', count: 80, shape: 'line' });
  Object.assign(blue, { x: 0, z: -5, duty: 'line', count: 90, shape: 'line' });
  s.formations = [
    red,
    blue,
    { ...red, id: 'friend', name: 'Friendly group', count: 50, duty: 'wing', x: side * 34, z: 23 },
  ];
  s.mission!.sustain = 80;
  return s;
}
it.each([-1, 1])(
  'sends a companion around the observed side %i only after delivery, then turns into real contact',
  (side) => {
    const w = world(encounter(side)),
      s = run(w, 59),
      f = w.formations[2],
      v = s.groups[2].field!;
    expect(s.pendingReports[0]?.front?.engaged).toBe(true);
    expect(v.maneuver).toBeNull();
    run(w, 60);
    const plan = v.maneuver!;
    expect(plan.partner).toBe(0);
    expect(plan.observed).toBeLessThanOrEqual(w.tick - 20);
    expect(plan.approach.x * side).toBeGreaterThan(12);
    expect(plan.edge.z).toBeLessThan(plan.approach.z);
    const snapshot = w.captureSnapshot();
    run(w, 170);
    expect(v.stats.reachedSide).toBe(1);
    expect(f.centroidX * side).toBeGreaterThan(15);
    expect(f.centroidZ).toBeLessThan(12);
    expect(s.groups[2].stats.close).toBe(0);
    run(w, 280);
    expect(s.groups[2].stats.close).toBeGreaterThan(0);
    expect(Math.sin(f.facing) * side).toBeLessThan(-0.6);
    const result = w.getStateDigest();
    w.restoreSnapshot(snapshot);
    run(w, 280);
    expect(w.getStateDigest()).toBe(result);
  },
);
it('does not borrow a player-held companion or invent an engagement when opponents are distant', () => {
  const s = encounter(-1);
  s.mission!.orders = [{ group: 'friend', tick: 1, order: 'hold' }];
  const held = run(world(s), 160);
  expect(held.groups[2].field!.stats.maneuvers).toBe(0);
  const empty = encounter(-1);
  empty.formations[1].z = -130;
  const far = run(world(empty), 160);
  expect(far.groups[2].field!.stats.maneuvers).toBe(0);
  expect(far.messages[0]).toBe(0);
});
function fortress() {
  const s = createMission('gate');
  s.mission!.opening = 'contest';
  return s;
}
it('keeps support out of the transit order and assigns passage duties from friendly deployment only', () => {
  const first = fortress(),
    second = fortress();
  for (const f of second.formations) if (f.armyId) f.count = 50;
  const a = world(first),
    b = world(second);
  const s = a.mission!.current;
  for (const f of a.formations) {
    const g = s.groups[f.index],
      v = g.field!;
    if (f.armyId) continue;
    const other = b.mission!.current.groups[f.index].field!;
    expect(v.passage).toEqual(other.passage);
    expect(v.order).toEqual(other.order);
    if (!g.released) {
      expect(v.passage).toBeNull();
      if (v.staging) expect(v.staging.z).toBeGreaterThan(a.terrain.fortLineZ + f.depth);
    } else if (g.profile.role === 'relay') {
      expect(v.passage!.job).toBe('cover');
      expect(g.goalZ).toBeGreaterThan(a.terrain.fortLineZ);
      expect(s.groups[v.order.partner].field!.passage?.job).toBe('open');
      expect(Math.sign(g.goalX)).toBe(Math.sign(s.groups[v.order.partner].homeX));
    }
  }
  // A banner crossing the wall does not release the late files.
  const lead = a.formations[4],
    c = s.groups[4].field!.passage!;
  lead.anchorZ = a.terrain.fortLineZ - 9;
  reviewPassages(a, s);
  expect(c.phase).toBe('approach');
  c.through = 100;
  reviewPassages(a, s);
  expect(c.phase).toBe('spread');
});
it('fills both halves of a closed entrance with actual people and never sends a support group into the queue', () => {
  const raw = fortress();
  raw.mission!.opening = 'sealed';
  for (const f of raw.formations) f.count = f.armyId ? 50 : 90;
  const w = world(raw);
  let queued = 0;
  while (w.tick < 740) {
    w.step();
    for (const g of w.mission!.current.groups)
      if (g.preceding >= 0) {
        expect(w.mission!.current.groups[g.preceding].profile.stock).toBe(0);
        queued++;
      }
  }
  expect(queued).toBeGreaterThan(0);
  const s = w.mission!.current;
  const guards = w.formations.filter((f) => s.groups[f.index].field?.passage?.job === 'seal');
  expect(guards.length).toBe(2);
  for (const f of guards) {
    const p = s.groups[f.index].field!.passage!;
    let occupied = 0;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE) continue;
      const x = w.kinematicsA[4 * i],
        z = w.kinematicsA[4 * i + 1];
      if (x * p.wing > 0 && Math.abs(x) < p.width / 2 && z < p.z && z > p.z - 16) occupied++;
    }
    expect(occupied).toBeGreaterThan(f.initialCount * 0.5);
  }
  expect(s.score.arrived[0]).toBe(0);
}, 15000);
it('respects a locked guard and reacts to a public change of entrance', () => {
  const raw = fortress();
  raw.mission!.opening = 'double';
  raw.mission!.orders = [{ group: raw.formations[5].id, tick: 1, order: 'hold' }];
  const w = world(raw),
    s = run(w, 30);
  expect(s.groups[5].lock).toBe('hold');
  expect(s.groups[5].field!.leg).toBeNull();
  const second = w.terrain.fortifications[5];
  expect(s.groups.some((g) => g.field?.passage?.job === 'seal' && g.field.passage.x === second.centerX)).toBe(
    true,
  );
});
it('does not vacate a watch on the strength of a dispatch or a nearby banner', () => {
  const w = world(fortress()),
    s = run(w, 20);
  const initial = s.groups[5],
    watch = initial.field!.passage!;
  expect(watch.job).toBe('seal');
  const helper = w.formations.find(
    (f) =>
      s.groups[f.index].field!.passage?.job === 'shoulder' &&
      s.groups[f.index].field!.passage?.wing === watch.wing,
  )!;
  expect(helper).toBeDefined();
  s.command!.dispatches.push({
    source: 5,
    post: 0,
    arrives: 40,
    observed: 20,
    x: initial.goalX,
    z: initial.goalZ,
    cause: 'losses',
    strength: 45,
    losses: 80,
    eventTick: 19,
  });
  run(w, 39);
  expect(watch.relief).toBeUndefined();
  run(w, 40);
  expect(watch.relief?.group).toBe(helper.index);
  expect(initial.field!.handedOver).toBe(false);
  helper.anchorX = initial.goalX;
  helper.anchorZ = initial.goalZ;
  const incoming = s.groups[helper.index].field!.passage!;
  incoming.holding = 0;
  coordinate(w, s, w.scenario.mission!);
  expect(initial.field!.handedOver).toBe(false);
  incoming.holding = 40;
  coordinate(w, s, w.scenario.mission!);
  expect(initial.field!.handedOver).toBe(true);
  expect(initial.field!.order.task).toBe('rally');
});

function clearLane() {
  const raw = fortress();
  const first = raw.formations[4],
    support = raw.formations[2],
    other = raw.formations[3];
  Object.assign(first, { x: -14, z: 29, count: 80 });
  Object.assign(support, { x: -48, z: 57, count: 45 });
  Object.assign(other, { x: 0, z: -167, count: 20 });
  raw.mission!.opening = 'single';
  raw.mission!.sustain = 180;
  raw.formations = [first, support, other];
  raw.mission!.orders = [{ tick: 1, group: other.id, order: 'hold' }];
  return raw;
}
it('keeps support outside until its partner creates space, then follows without running past it', () => {
  const w = world(clearLane()),
    s = run(w, 400);
  const p = s.groups[1].field!.passage!;
  expect(p.phase).toBe('support');
  expect(p.through).toBe(0);
  run(w, 800);
  expect(p.phase).toBe('moving');
  expect(p.through).toBeGreaterThan(0);
  const snap = w.captureSnapshot();
  run(w, 1400);
  expect(p.phase).toBe('inside');
  expect(p.through).toBe(45);
  const gap = w.formations[1].centroidZ - w.formations[0].centroidZ;
  expect(gap).toBeGreaterThan(12);
  expect(gap).toBeLessThan(s.groups[1].field!.gear.reach);
  expect(s.groups[1].stats.spent).toBe(0);
  const result = w.getStateDigest();
  w.restoreSnapshot(snap);
  run(w, 1400);
  expect(w.getStateDigest()).toBe(result);
});
it('does not send the support through an empty entrance after the player halts the lead group', () => {
  const raw = clearLane();
  raw.mission!.orders.push({ tick: 1, group: raw.formations[0].id, order: 'hold' });
  const w = world(raw),
    s = run(w, 800);
  expect(s.groups[1].field!.passage!.phase).toBe('support');
  expect(s.groups[1].field!.passage!.through).toBe(0);
  expect(w.formations[1].centroidZ).toBeGreaterThan(w.terrain.fortLineZ);
});
