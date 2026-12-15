import { expect, it } from 'vitest';
import {
  createMission,
  equipment,
  validateScenario,
  serializeScenario,
  parseScenarioJson,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  resolveImpact,
  shotWindow,
  partnerReady,
  LifecycleState,
  withLifecycle,
} from '@battlelab/simulation-core';
import { missionCard } from '@battlelab/analytics';
import { contactSetup, checked } from '../tools/v3-panel/command-fixture.js';
import { readLaunch, presetLink, missionLink } from '../apps/web/src/missionLinks.js';
import { impactReady, CommandCombat } from '../packages/simulation-core/src/v3/combat.js';
import { dressFront } from '../packages/simulation-core/src/v3/line.js';
import { coordinate } from '../packages/simulation-core/src/v3/commander.js';
import { observeFront } from '../packages/simulation-core/src/v3/sight.js';

function world(s = contactSetup()) {
  return new BattleSimulation(s, false);
}
function until(w: BattleSimulation, tick: number) {
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  return w.mission!.current;
}
function arena() {
  const s = createMission('relay', { opponent: 'peer' });
  s.mission!.engine = 'command-v1';
  return world(checked(s));
}
it('persists command configurations through both link forms and never silently upgrades a marker game', async () => {
  const base = 'https://example.test/';
  const s = (await readLaunch(new URL(base + '?mission=ridge&outriders=1&engine=command')))!;
  expect(s.mission!.engine).toBe('command-v1');
  expect(s.formations.reduce((a, f) => a + f.count, 0)).toBe(5000);
  expect(presetLink(base, s)).toContain('engine=command');
  const variant = contactSetup('patient', 'reinforced');
  expect(parseScenarioJson(serializeScenario(variant)).value).toEqual(variant);
  expect(await readLaunch(new URL(await missionLink(base, variant)))).toEqual(variant);
  await expect(readLaunch(new URL(base + '?mission=court&engine=typo'))).rejects.toThrow(
    'Unknown mission engine',
  );
  const bad = structuredClone(variant);
  delete bad.mission!.engine;
  expect(validateScenario(bad).ok).toBe(false);
  expect(validateScenario({ ...variant, mission: { ...variant.mission, engine: 'v9' } }).ok).toBe(false);
  expect(
    validateScenario({
      ...variant,
      formations: [{ ...variant.formations[0], protection: 'invisible' }, variant.formations[1]],
    }).ok,
  ).toBe(false);
  const old = world(createMission('court'));
  expect(old.mission!.current.command).toBeUndefined();
  expect(old.mission!.current.groups.some((g) => g.field)).toBe(false);
});

it('holds the same orders and doctrine while protection trades movement for lower loss', () => {
  const sample = (protection: 'light' | 'reinforced') => {
    const w = world(contactSetup('patient', protection, true, 24)),
      s = until(w, 200);
    return {
      taken: s.groups[0].field!.stats.taken,
      lost: w.formations[0].deaths,
      spent: s.groups[1].stats.spent,
      pace: s.groups[0].field!.gear.pace,
      lock: s.groups[0].lock,
    };
  };
  const light = sample('light'),
    reinforced = sample('reinforced');
  expect(light.lock).toBe('hold');
  expect(light.spent).toBe(reinforced.spent);
  expect(light.spent).toBeGreaterThan(0);
  expect(light.taken).toBeGreaterThan(reinforced.taken);
  expect(light.lost).toBeGreaterThan(reinforced.lost);
  expect(light.pace).toBeGreaterThan(reinforced.pace);
});

it('changes decisions with drill alone, including a later response from the bold group', () => {
  const patient = world(contactSetup('patient')),
    bold = world(contactSetup('bold'));
  const a = until(patient, 40).groups[0],
    b = until(bold, 40).groups[0];
  expect(a.field!.gear).toEqual(b.field!.gear);
  expect(a.field!.stats.contacts).toBeGreaterThan(0);
  expect(a.intent).toBe('guard');
  expect(b.intent).toBe('contest');
  until(patient, 80);
  until(bold, 80);
  expect(b.stats.guarded).toBeGreaterThan(0);
  expect(a.field!.stats.deflected).toBeGreaterThan(b.field!.stats.deflected);
  expect(patient.formations[0].centroidZ).toBeGreaterThan(bold.formations[0].centroidZ + 1);
});

it('uses the actual protected face, readiness and cover when resolving a legal effect', () => {
  const s = contactSetup(),
    a = equipment(s.formations[1]),
    d = equipment(s.formations[0]);
  function loss(front = true, energy = 1, guard = true, cover = 0, cohesion = 1, braced = false) {
    return resolveImpact(a, d, 32, front, guard, cohesion, energy, true, cover, braced).loss;
  }
  expect(loss()).toBeLessThan(loss(false));
  expect(loss(false)).toBe(loss(false, 1, false));
  expect(loss()).toBeLessThan(loss(true, 0));
  expect(loss()).toBeLessThan(loss(true, 1, true, 0, 0));
  expect(loss(true, 1, true, 1)).toBeLessThan(loss());
  expect(loss(true, 1, true, 0, 1, true)).toBeLessThanOrEqual(loss());
});

it('waits for an actual delayed setback before changing the reserve assignment and moving it', () => {
  const w = world(contactSetup('patient', undefined, false, 24, true)),
    m = w.mission!,
    s = m.current;
  const g = s.groups[2],
    f = w.formations[2],
    x = f.centroidX,
    z = f.centroidZ;
  let first;
  while (w.tick < 240 && !first) {
    w.step();
    first = s.command!.dispatches.find((r) => r.source === 0);
  }
  expect(first).toBeDefined();
  expect(first!.eventTick).toBeGreaterThan(0);
  expect(first!.arrives - first!.observed).toBe(20);
  until(w, first!.arrives - 1);
  expect(g.released).toBe(false);
  until(w, first!.arrives);
  expect(g.released).toBe(true);
  expect(g.release?.source).toBe(0);
  expect(g.field!.order.task).toBe('relieve');
  expect(s.groups[0].field!.order.partner).toBe(2);
  until(w, w.tick + 120);
  expect(Math.hypot(f.centroidX - x, f.centroidZ - z)).toBeGreaterThan(2);
});

it('keeps player authority during dispatch and restores autonomous decisions only on release', () => {
  const s = contactSetup('patient', undefined, false, 24, true);
  s.mission!.orders.push(
    { tick: 1, group: 'relief', order: 'hold' },
    { tick: 110, group: 'relief', order: 'release' },
  );
  const w = world(s),
    reserve = until(w, 100).groups[2];
  expect(reserve.lock).toBe('hold');
  expect(reserve.field!.leg).toBeNull();
  expect(reserve.release).toBeNull();
  until(w, 130);
  expect(reserve.lock).toBeNull();
  expect(reserve.field!.leg).toBeTruthy();
});

it('prevents hidden occupants from authorizing actions and respects individual barriers, cooldowns and supply', () => {
  const w = world(),
    s = until(w, 2),
    f = w.formations[1],
    g = s.groups[1];
  const i = f.startAgentIdx;
  w.attackCooldown[i] = 0;
  expect(typeof shotWindow(w, f, i)).toBe('object');
  w.attackCooldown[i] = 1;
  expect(shotWindow(w, f, i)).toBe('cooldown');
  w.attackCooldown[i] = 0;
  w.ammo[i] = 0;
  expect(shotWindow(w, f, i)).toBe('empty');
  w.ammo[i] = 4;
  w.terrain.barrierTime = () => 0.2;
  expect(shotWindow(w, f, i)).toBe('obstruction');
  observeFront(w, s, f);
  expect(g.field!.front).toBeNull();
  expect(shotWindow(w, f, i)).toBe('no-sighting');
  const before = g.stats.spent;
  until(w, 35);
  expect(g.stats.spent).toBe(before);
});

it('requires an active, nearby, stocked partner and reports the true starting budget', () => {
  const w = arena(),
    f = w.formations[0],
    g = w.mission!.current.groups[0];
  expect(missionCard(w).teams[1].tokens).toBe(40 * 24);
  const supported = () => partnerReady(w, f, 0, w.kinematicsA);
  expect(supported()).toBe(true);
  w.ammo[1] = 0;
  expect(supported()).toBe(false);
  w.ammo[1] = 1;
  w.kinematicsA[4] += 10;
  expect(supported()).toBe(false);
  w.kinematicsA[4] = w.kinematicsA[0];
  w.identityPacked[1] = withLifecycle(w.identityPacked[1], LifecycleState.DYING);
  expect(supported()).toBe(false);
  expect(g.field!.gear.volley).toBe('pulse');
});
it('alternates the peer teams, conserves stock and restores a live world without changing the digest', () => {
  const w = arena();
  until(w, 718);
  const snap = w.captureSnapshot();
  until(w, 1000);
  const digest = w.getStateDigest(),
    s = w.mission!.current;
  expect(s.groups.some((g) => g.field!.stats.paired > 0 && g.field!.stats.turns > 1)).toBe(true);
  expect(s.groups.some((g) => g.field!.stats.suppressed > 0)).toBe(true);
  for (const g of s.groups) expect(g.tokens + g.stats.spent).toBeLessThanOrEqual(240);
  w.restoreSnapshot(snap);
  until(w, 1000);
  expect(w.getStateDigest()).toBe(digest);
});
it('will not grant a momentum effect on the strength of an intent label', () => {
  const s = createMission('court');
  s.mission!.engine = 'command-v1';
  const w = world(s),
    f = w.formations[2],
    g = w.mission!.current.groups[2],
    i = f.startAgentIdx;
  g.intent = 'commit';
  g.field!.chargeStart = w.tick;
  w.chargeTimer[i] = 0;
  expect(impactReady(w, f, g, i)).toBe(false);
  w.kinematicsA[i * 4 + 2] = 6;
  w.chargeTimer[i] = 1;
  expect(impactReady(w, f, g, i)).toBe(true);
  f.cohesion = 0.2;
  expect(impactReady(w, f, g, i)).toBe(false);
  f.cohesion = 1;
  w.stamina[i] = 0.1;
  expect(impactReady(w, f, g, i)).toBe(false);
  w.stamina[i] = 1;
  g.intent = 'recover';
  expect(impactReady(w, f, g, i)).toBe(false);
});
it('changes actual file destinations around a partial front and relaxes on loss of sight', () => {
  const w = world(),
    g = w.mission!.current.groups[0],
    f = w.formations[0],
    v = g.field!;
  g.intent = 'contest';
  const original = w.inspectSlots(0);
  v.front = { x: f.centroidX, z: f.centroidZ - 2, distance: 2, span: 2, count: 1, firing: false };
  v.aim = [{ x: v.front.x, z: v.front.z }];
  for (let j = 0; j < 9; j++) dressFront(f, g);
  expect(v.stats.reshaped).toBeGreaterThan(0);
  expect(w.inspectSlots(0).some((p, j) => Math.abs(p.targetZ - original[j].targetZ) > 0.9)).toBe(true);
  v.front = null;
  for (let j = 0; j < 15; j++) dressFront(f, g);
  expect(w.inspectSlots(0)).toEqual(original);
});
it('ignores an unobserved inventory difference across a hidden front', () => {
  const a = world(),
    b = world();
  for (const w of [a, b]) w.terrain.barrierTime = () => 0.2;
  b.ammo.fill(0, b.formations[1].startAgentIdx);
  expect(until(a, 80).groups[0]).toEqual(until(b, 80).groups[0]);
  expect(a.formations[0].centroidZ).toBe(b.formations[0].centroidZ);
});

it('expires stale reports and honors an imminent arrival deadline with no enemy knowledge', () => {
  const w = world(contactSetup('patient', undefined, false, 24, true)),
    m = w.mission!,
    s = m.current;
  s.command!.dispatches.push({
    source: 0,
    observed: 0,
    arrives: 20,
    post: 0,
    x: 0,
    z: 0,
    cause: 'pressure',
    strength: 8,
    losses: 0,
    eventTick: 0,
  });
  w.tick = 200;
  coordinate(w, s, m.spec);
  expect(s.groups[2].released).toBe(false);
  w.tick = (m.spec.seconds - m.spec.sustain - 1) * 20;
  coordinate(w, s, m.spec);
  expect(s.groups[2].release?.cause).toBe('scheduled');
});

it('does not turn a crew shortage into ordinary close combat or replenish ammunition', () => {
  const s = contactSetup();
  s.formations[1].platforms = 2;
  const w = world(checked(s)),
    g = until(w, 3).groups[1];
  const f = w.formations[1],
    crew = g.crews[0],
    i = f.startAgentIdx;
  w.attackCooldown.fill(10);
  w.attackCooldown[i] = 0;
  crew.active = 1;
  crew.operator = 0;
  crew.ready = 20;
  expect(shotWindow(w, f, i)).toBe('crew');
  const before = w.ammo[i];
  w.tick = 3;
  new CommandCombat(w.agentCount).step(w, w.mission!.current, w.mission!.flags);
  expect(g.stats.close).toBe(0);
  expect(w.ammo[i]).toBe(before);
});

it('stages a distant reserve by walking, without committing it or granting free actions', () => {
  const s = contactSetup('patient', undefined, false, 10, true);
  s.formations[2].x = 175;
  s.formations[2].z = 100;
  s.formations[1].z = -140;
  const w = world(checked(s)),
    g = w.mission!.current.groups[2],
    f = w.formations[2],
    post = g.field!.staging!;
  expect(post).toBeTruthy();
  const distance = () => Math.hypot(f.centroidX - post.x, f.centroidZ - post.z);
  const initial = distance();
  until(w, 80);
  expect(initial - distance()).toBeGreaterThan(2);
  expect(initial - distance()).toBeLessThan(25);
  expect(g.released).toBe(false);
  expect(g.stats.spent + g.stats.close).toBe(0);
  expect(g.field!.order.task).toBe('reserve');
  expect(w.mission!.current.command!.changes).toEqual([0, 0]);
});
