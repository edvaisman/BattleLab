import { expect, it } from 'vitest';
import { BattleAnalytics } from '@battlelab/analytics';
import { getDefaultScenario, getPresetById, UNIT_CATALOG } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  FormationMovement,
  LifecycleState,
  FIXED_DT,
  unpackLifecycle,
  withLifecycle,
  normalizeAngle,
} from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { movementLabel } from '../apps/web/src/FormationRoster';
import { briefing } from '../apps/web/src/briefingData';

const sandbox = (count = 62) => {
  const s = getDefaultScenario();
  Object.assign(s.terrain, { size: 'small', forestDensity: 0 });
  s.formations = s.armies.map((a) => ({
    ...s.formations[0],
    id: 'f' + a.id,
    armyId: a.id,
    x: 0,
    z: a.id ? -70 : 76,
    facing: a.id ? 0 : Math.PI,
    count,
    shape: 'line',
    stance: a.id ? 'hold' : 'advance',
  }));
  return s;
};

function stepUntil(sim: BattleSimulation, tick: number) {
  while (sim.tick < tick && sim.winnerArmyId === -1) sim.step();
}

function fieldCheck(sim: BattleSimulation) {
  const t = sim.terrain;
  let maxExcess = 0,
    edge = 0;
  for (const f of sim.formations) {
    const radius = 0.5 * Math.hypot(f.width, f.depth);
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      const state = unpackLifecycle(sim.identityPacked[i]);
      if (state > LifecycleState.ROUTING) continue;
      const x = sim.kinematicsA[4 * i],
        z = sim.kinematicsA[4 * i + 1];
      if (t.halfW - Math.abs(x) < 10 || t.halfD - Math.abs(z) < 10) edge++;
      if (t.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER)
        throw Error('Entered impassable water at ' + sim.tick);
      if (state === LifecycleState.ALIVE)
        maxExcess = Math.max(maxExcess, Math.hypot(x - f.centroidX, z - f.centroidZ) - radius);
    }
  }
  return { maxExcess, edge };
}

it('keeps slot identities and turns continuously while the two deployed wings stay on their own side', () => {
  const sim = new BattleSimulation(getPresetById('benchmark_10k')!, false);
  const ids = sim.slotIndex.slice();
  const wings = sim.formations.filter((f) => f.stance.startsWith('flank'));
  expect(wings).toHaveLength(4);
  for (let i = 0; i < 80; i++) {
    const last = sim.formations.map((f) => f.facing);
    sim.step();
    for (const f of sim.formations) {
      const radialSpeed =
        (Math.abs(normalizeAngle(f.facing - last[f.index])) * Math.hypot(f.width, f.depth)) / 2 / FIXED_DT;
      expect(radialSpeed).toBeLessThan(UNIT_CATALOG[f.unitType].speed * 1.15);
    }
    for (const f of wings) {
      const start = sim.deployment.formations[f.index];
      expect(f.movement.stageX * start.x).toBeGreaterThan(0);
      expect(Math.sign(f.centroidX)).toEqual(Math.sign(start.x));
    }
  }
  expect(sim.slotIndex).toEqual(ids);
}, 15000);

it('holds an objective through small changes in distance, then drops a retreat immediately', () => {
  const s = sandbox();
  s.formations.push({ ...s.formations[1], id: 'third', x: 8, z: -72 });
  const sim = new BattleSimulation(s, false);
  const planner = new FormationMovement(sim.deployment.formations, sim.terrain);
  const [front, b, c] = sim.formations;
  planner.plan(sim.formations, 1);
  expect(front.targetFormationIdx).toBe(1);
  for (let t = 5; t <= 210; t += 5) {
    c.centroidZ = -70 + Math.sin(t) * 3;
    planner.plan(sim.formations, t);
    expect(front.targetFormationIdx).toBe(1);
  }
  b.isRouting = true;
  planner.beginRout(b, 211);
  planner.plan(sim.formations, 215);
  expect(front.targetFormationIdx).toBe(2);
  expect(b.targetFormationIdx).toBe(-1);
  expect(movementLabel(front, sim)).toContain(c.name);
});

it('keeps distinct lanes for neighbours sharing a goal and queues a follower at a bridge', () => {
  const s = sandbox(80);
  s.formations.push({ ...s.formations[0], id: 'follower', x: 26 });
  s.formations[0].x = -26;
  const open = new BattleSimulation(s, false);
  open.step();
  expect(open.formations[0].movement.goalX).toBeLessThan(-5);
  expect(open.formations[2].movement.goalX).toBeGreaterThan(5);
  s.terrain.riverWidth = 0.45;
  s.formations[0].x = s.formations[2].x = 0;
  s.formations[0].z = 43;
  s.formations[2].z = 54;
  const sim = new BattleSimulation(s, false);
  sim.step();
  const [a, , b] = sim.formations;
  expect(a.movement.gateSide).toBe(1);
  expect(a.movement.gateX).toBe(b.movement.gateX);
  expect(b.movement.speed).toBeLessThan(a.movement.speed);
  stepUntil(sim, 1800);
  expect(a.centroidZ).toBeLessThan(-15);
  expect(b.centroidZ).toBeLessThan(10);
  expect(fieldCheck(sim).maxExcess).toBeLessThan(18);
});

for (const [x, z] of [
  [-162, -162],
  [162, 162],
  [162, 0],
  [0, -162],
]) {
  it('keeps a corner or border hold reachable at ' + x + ', ' + z + ' and preserves the file', () => {
    const s = sandbox();
    Object.assign(s.formations[0], { z: 0, facing: Math.atan2(x, z) });
    Object.assign(s.formations[1], { x, z, facing: Math.atan2(-x, -z), pinned: true });
    const source = structuredClone(s);
    const sim = new BattleSimulation(s, false);
    expect(sim.deployment.edgeAdjusted).toContain('f1');
    expect(briefing(s, sim.deployment)[1].edgeAdjusted).toBe(1);
    expect(s).toEqual(source);
    const [_, hold] = sim.formations;
    const origin = [hold.anchorX, hold.anchorZ];
    let firstContact = -1;
    for (let tick = 1; tick <= 3100 && sim.winnerArmyId < 0; tick++) {
      sim.step();
      if (firstContact < 0 && sim.formations[0].engagedCount) firstContact = tick;
      if (tick % 20) continue;
      const { edge, maxExcess } = fieldCheck(sim);
      expect(edge).toBe(0);
      expect(maxExcess).toBeLessThan(18);
      if (firstContact < 0) expect([hold.anchorX, hold.anchorZ]).toEqual(origin);
    }
    expect(firstContact).toBeGreaterThan(0);
    expect(sim.getPopulationCounts().dead).toBeGreaterThan(0);
    expect(sim.winnerArmyId).toBeGreaterThanOrEqual(0);
  });
}

it('follows a continuous route through intersecting barriers and restores a bend without aliasing', () => {
  const s = sandbox();
  Object.assign(s.terrain, { riverWidth: 0.45, fortificationStrength: 1 });
  const sim = new BattleSimulation(s);
  stepUntil(sim, 72);
  const m = sim.formations[0].movement;
  expect(m.trace.length).toBeGreaterThan(10);
  const checkpoint = sim.captureSnapshot();
  expect(checkpoint.formations[0].movement.trace).not.toBe(m.trace);
  stepUntil(sim, 600);
  const digest = sim.getStateDigest();
  sim.restoreSnapshot(checkpoint);
  checkpoint.formations[0].movement.trace.length = 0;
  sim.branchHere();
  stepUntil(sim, 600);
  expect(sim.getStateDigest()).toBe(digest);
  let contacted = false;
  while (sim.tick < 3900 && sim.winnerArmyId < 0) {
    sim.step();
    if (sim.tick % 10 === 0) {
      const { edge, maxExcess } = fieldCheck(sim);
      expect(edge).toBe(0);
      expect(maxExcess).toBeLessThan(18);
      contacted ||= sim.formations[0].engagedCount > 0;
    }
  }
  expect(contacted).toBe(true);
  expect(sim.getPopulationCounts().dead).toBeGreaterThan(0);
  expect(sim.winnerArmyId).toBeGreaterThanOrEqual(0);
}, 15000);

it('uses a new breach on approach and finishes crossing instead of circling a wall end', () => {
  const s = sandbox();
  s.terrain.fortificationStrength = 1;
  const sim = new BattleSimulation(s, false);
  sim.step();
  const front = sim.formations[0];
  expect(Math.abs(front.movement.gateX)).toBeGreaterThan(80);
  sim.terrain.damageFortification(4, 1e6);
  stepUntil(sim, 5);
  expect(front.movement.gateX).toBeCloseTo(0);
  stepUntil(sim, 1350);
  expect(front.centroidZ).toBeLessThan(-35);
  expect(front.movement.gateSide).toBe(0);
  expect(sim.getPopulationCounts().dead).toBeGreaterThan(0);
});

it('calls a stationary draw only after 90 undisturbed seconds, including across review', () => {
  const s = sandbox(4);
  s.formations[0].stance = 'hold';
  const sim = new BattleSimulation(s);
  stepUntil(sim, 1799);
  expect(sim.winnerArmyId).toBe(-1);
  sim.step();
  expect(sim.winnerArmyId).toBe(2);
  expect(sim.consumeEvents().at(-1)?.message).toMatch(/Stalemate/);
  const result = sim.getStateDigest();
  sim.seek(1551);
  sim.seek(1800);
  expect(sim.getStateDigest()).toBe(result);
});

function brokenGroup() {
  const s = sandbox(40);
  s.formations.forEach((f) => (f.stance = 'hold'));
  s.formations[0].z = 12;
  s.formations.push({ ...s.formations[0], id: 'support', x: 70, z: 50 });
  const sim = new BattleSimulation(s, false);
  const f = sim.formations[0];
  for (let i = 0; i < 36; i++) {
    sim.identityPacked[i] = withLifecycle(sim.identityPacked[i], LifecycleState.DEAD);
    sim.hp[i] = 0;
  }
  f.deaths = 36;
  return sim;
}
it('retreats together through x=0, withdraws living survivors once and accounts for them in every export', () => {
  const sim = brokenGroup();
  const f = sim.formations[0];
  sim.step();
  expect(f.movement.phase).toBe('fallback');
  expect(f.movement.goalZ).toBeGreaterThan(35);
  expect(sim.getPopulationCounts().routing).toBe(4);
  const snap = sim.captureSnapshot();
  stepUntil(sim, 150);
  expect(f.centroidZ).toBeGreaterThan(23);
  expect(fieldCheck(sim).edge).toBe(0);
  stepUntil(sim, 830);
  expect(sim.consumeEvents().filter((e) => e.type === 'withdrawal')).toHaveLength(1);
  expect(f.aliveCount).toBe(0);
  expect(movementLabel(f, sim)).toContain('4 withdrew alive');
  for (let j = 36; j < 40; j++) {
    expect(sim.inspectAgent(j)?.lifecycle).toBe(LifecycleState.WITHDRAWN);
    expect(sim.hp[j]).toBeGreaterThan(0);
    expect(sim.grid.agentCell[j]).toBe(-1);
  }
  const a = sim.getArmySummaries()[0];
  expect(a).toMatchObject({ fighting: 40, alive: 44, withdrawn: 4, casualties: 36, routing: 0 });
  expect(sim.getPopulationCounts()).toMatchObject({ alive: 84, dead: 36, withdrawn: 4, routing: 0 });
  const metrics = new BattleAnalytics();
  metrics.record(sim);
  expect(metrics.toCSV().split('\n')[1].endsWith(',4,0')).toBe(true);
  const json = JSON.parse(metrics.toJSON(sim.scenario, sim));
  expect(json.armySummaries[0]).toEqual(a);
  expect(json.samples[0].army0Withdrawn).toBe(4);
  const result = sim.getStateDigest();
  sim.restoreSnapshot(snap);
  stepUntil(sim, 830);
  expect(sim.getStateDigest()).toBe(result);
});

it('stops target oscillation on the supplied 10k hilltop layout without needing generals', () => {
  const s = getPresetById('benchmark_10k')!;
  Object.assign(s.terrain, {
    preset: 'hilltop_fortress',
    size: 'large',
    seed: 10000,
    hillHeight: 0.7,
    forestDensity: 0.2,
    riverWidth: 0,
    fortificationStrength: 1,
  });
  const sim = new BattleSimulation(s, false);
  sim.step();
  const [left, inner] = sim.formations;
  expect(left.movement.phase).toBe('gate');
  expect(left.movement.nextX).toBeLessThan(inner.movement.nextX - 30);
  expect(sim.terrain.insideFort(inner.movement.nextX, inner.movement.nextZ)).toBe(false);
  const goals = sim.formations.map((f) => f.targetFormationIdx);
  const slots = sim.slotIndex.slice();
  stepUntil(sim, 200);
  expect(sim.formations.map((f) => f.targetFormationIdx)).toEqual(goals);
  expect(sim.slotIndex).toEqual(slots);
  const { edge, maxExcess } = fieldCheck(sim);
  expect(edge).toBe(0);
  // Allow the outer file a few strides on a turn, well inside the 18 m
  // detachment margin used for the full battle including contact.
  expect(maxExcess).toBeLessThan(4);
  expect(Math.min(...sim.formations.map((f) => f.cohesion))).toBeGreaterThan(0.45);
}, 20000);

it('assembles at the near bank of a bending river before steering individual ranks to a remote bridge', () => {
  const s = getPresetById('benchmark_10k')!;
  Object.assign(s.terrain, {
    preset: 'river_crossing',
    seed: 10000,
    riverWidth: 0.55,
    fortificationStrength: 0,
  });
  s.formations = [
    { ...s.formations[17], x: 99.2, z: -23.1, stance: 'advance' },
    { ...s.formations[4], x: 0, z: 8, stance: 'hold' },
  ];
  const sim = new BattleSimulation(s, false);
  const f = sim.formations[0];
  const planner = new FormationMovement(sim.deployment.formations, sim.terrain);
  const bridge = sim.terrain.crossings[1];
  expect(f.anchorZ).toBeGreaterThan(bridge.z);
  expect(f.anchorZ).toBeLessThan(sim.terrain.getRiverCenterZ(f.anchorX));
  planner.plan(sim.formations, 1);
  expect(f.movement.gateX).toBeCloseTo(bridge.x);
  expect(f.movement.nextZ).toBeLessThan(bridge.z);
  const slot = planner.slot(f, 0, 94, -23, 1, 0);
  expect(slot.x).toBeGreaterThan(50);
  expect(Math.abs(slot.z)).toBeLessThan(60);
  const center = f.anchorX;
  stepUntil(sim, 400);
  expect(f.anchorX).toBeLessThan(center - 8);
  expect(Math.hypot(f.anchorX - f.centroidX, f.anchorZ - f.centroidZ)).toBeLessThan(12);
});

it('rechecks an unreachable route after a breach, including if the blocked checkpoint is restored', () => {
  const s = sandbox(22);
  Object.assign(s.terrain, { seed: 18, riverWidth: 0.45, fortificationStrength: 1 });
  const sim = new BattleSimulation(s, false);
  sim.step();
  expect(sim.formations[0].movement.phase).toBe('blocked');
  const snapshot = sim.captureSnapshot();
  const run = () => {
    for (const seg of sim.terrain.fortifications) sim.terrain.damageFortification(seg.id, 1e6);
    stepUntil(sim, 450);
    expect(sim.formations[0].anchorZ).toBeLessThan(55);
    expect(sim.formations[0].movement.phase).not.toBe('blocked');
    return sim.getStateDigest();
  };
  const digest = run();
  sim.restoreSnapshot(snapshot);
  expect(run()).toEqual(digest);
});

it('allows a rally after the lock and a short regroup, and prevents endless rally cycles', () => {
  const s = sandbox(20);
  s.formations.push({ ...s.formations[0], id: 'second', x: -75, stance: 'hold' });
  const sim = new BattleSimulation(s, false);
  const f = sim.formations[0];
  const planner = new FormationMovement(sim.deployment.formations, sim.terrain);
  const forceRout = () => {
    f.isRouting = true;
    f.routLockTimer = 12;
    planner.beginRout(f, sim.tick);
    for (let j = 0; j < f.initialCount; j++)
      sim.identityPacked[j] = withLifecycle(sim.identityPacked[j], LifecycleState.ROUTING);
  };
  for (let i = 1; i <= 2; i++) {
    forceRout();
    stepUntil(sim, sim.tick + 220);
    expect(f.isRouting).toBe(true);
    stepUntil(sim, sim.tick + 30);
    expect(f.isRouting).toBe(false);
    expect(f.movement.rallies).toBe(i);
    expect(f.movement.phase).toBe('regroup');
    stepUntil(sim, sim.tick + 70);
    expect(f.movement.phase).toBe('advance');
  }
  forceRout();
  stepUntil(sim, sim.tick + 810);
  expect(f.movement.rallies).toBe(2);
  expect(f.movement.withdrawn).toBe(20);
  expect(sim.consumeEvents().filter((e) => e.type === 'rally')).toHaveLength(2);
});

it('fills a casualty from the next rank without sending the next file sideways', () => {
  const s = sandbox(90);
  const sim = new BattleSimulation(s, false);
  const f = sim.formations[0];
  const vacancy = 2,
    next = vacancy + f.cols,
    neighbour = vacancy + 1;
  sim.identityPacked[vacancy] = withLifecycle(sim.identityPacked[vacancy], LifecycleState.DEAD);
  sim.hp[vacancy] = 0;
  const x = sim.kinematicsA[next * 4],
    z = sim.kinematicsA[next * 4 + 1];
  sim.step();
  expect(sim.slotIndex[next]).toBe(vacancy);
  expect(sim.slotIndex[neighbour]).toBe(neighbour);
  expect(sim.slotIndex[neighbour + f.cols]).toBe(neighbour + f.cols);
  expect(new Set(sim.slotIndex.slice(0, f.initialCount)).size).toBe(f.initialCount);
  expect(f.slotLocalX[vacancy]).toBe(f.slotLocalX[next]);
  expect(Math.hypot(sim.kinematicsA[next * 4] - x, sim.kinematicsA[next * 4 + 1] - z)).toBeLessThan(0.4);
  const snapshot = sim.captureSnapshot();
  stepUntil(sim, 120);
  const digest = sim.getStateDigest();
  sim.restoreSnapshot(snapshot);
  stepUntil(sim, 120);
  expect(sim.getStateDigest()).toBe(digest);
});

it('keeps the wall passage for the last file after the front is already beyond the end', () => {
  const s = sandbox();
  s.terrain.fortificationStrength = 1;
  s.formations[0].x = 100;
  s.formations[0].z = 5;
  s.formations[1].x = 102;
  const sim = new BattleSimulation(s, false);
  const f = sim.formations[0],
    planner = new FormationMovement(sim.deployment.formations, sim.terrain);
  Object.assign(f.movement, {
    gateSide: -1,
    gateX: 100,
    gateZ: sim.terrain.fortLineZ,
    gateHalf: 16,
    gateDepth: 7,
  });
  planner.plan(sim.formations, 5);
  expect(f.movement.gateSide).toBe(0);
  const rear = planner.slot(f, 1, 50, -27, -1, 0);
  expect(rear.x).toBeGreaterThan(sim.terrain.fortifications.at(-1)!.x1);
  expect(rear.z).toBeLessThan(sim.terrain.fortLineZ);
  const clear = planner.slot(f, 1, 99, -27, -1, 0);
  expect(clear.z).toBeGreaterThan(sim.terrain.fortLineZ);
});

it('closes an empty gap when nominally overlapping footprints have no contact', () => {
  const sim = new BattleSimulation(sandbox(), false);
  const [a, b] = sim.formations;
  const planner = new FormationMovement(sim.deployment.formations, sim.terrain);
  // Reproduce a sparse pair parked at the nominal stopping distance.
  a.depth = b.depth = 25;
  a.anchorZ = a.centroidZ = 7;
  b.anchorZ = b.centroidZ = -7;
  planner.plan(sim.formations, 1);
  expect(a.movement.speed).toBe(0);
  for (let tick = 5; tick <= 180; tick += 5) planner.plan(sim.formations, tick);
  expect(a.movement.speed).toBeGreaterThan(0);
  expect(a.movement.nextZ).toBeLessThan(1);
  a.movement.lastContact = 185;
  planner.plan(sim.formations, 185);
  expect(a.movement.closure).toBe(0);
});
