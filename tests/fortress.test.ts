import { expect, it } from 'vitest';
import { BattlefieldTerrain } from '@battlelab/terrain';
import { BattleSimulation, FIXED_DT } from '@battlelab/simulation-core';
import {
  getPresetById,
  getDefaultScenario,
  COMMAND_STYLES,
  countScenarioAgents,
  validateScenario,
  type BattlefieldSize,
} from '@battlelab/scenario-schema';
import { buildTerrainScene } from '../packages/renderer/src/TerrainSceneBuilder';
import { briefing } from '../apps/web/src/briefingData';

const fortress = (size: BattlefieldSize = 'medium') => {
  const s = getPresetById('hilltop_siege')!;
  s.terrain.size = size;
  return new BattlefieldTerrain(s.terrain);
};

it.each(['small', 'medium', 'large'] as const)(
  'encloses the %s courtyard with no side, corner or rear path',
  (size) => {
    const t = fortress(size);
    const { halfSpan, rearZ } = t.enclosure!;
    const mid = (rearZ + t.fortLineZ) / 2;
    expect(t.fortifications).toHaveLength(30);
    expect(t.fortifications[4].isGate).toBe(true);
    expect(t.insideFort(0, mid)).toBe(true);
    for (const [x, z] of [
      [0, rearZ - 20],
      [halfSpan + 20, mid],
      [-halfSpan - 20, mid],
      [0, 30],
    ]) {
      expect(t.traceRoute(x, z, 0, mid)).toHaveLength(0);
    }
    // Check actual physical contacts around all four corners, independently
    // of the grid mask used to find walking routes.
    for (const sign of [-1, 1])
      for (const rear of [false, true]) {
        const z0 = rear ? rearZ : t.fortLineZ;
        let x = sign * (halfSpan + 9),
          z = z0 + (rear ? -9 : 9);
        for (let i = 0; i < 60; i++) {
          const p = t.resolveObstacles(x - sign * 0.4, z + (rear ? 0.4 : -0.4), 0.6, z, x);
          expect(t.insideFort(p.x, p.z)).toBe(false);
          x = p.x;
          z = p.z;
        }
      }
  },
);

it.each(['front', 'west', 'east', 'back'])(
  'uses the same %s gap for physics, hits, routing and restore',
  (face) => {
    const t = fortress();
    const walls = t.fortifications.filter((w) => w.face === face);
    const w = walls[Math.floor(walls.length / 2)];
    const x = w.centerX,
      z = w.centerZ;
    const dx = face === 'west' ? -1 : face === 'east' ? 1 : 0;
    const dz = face === 'back' ? -1 : face === 'front' ? 1 : 0;
    const hp = t.cloneFortificationHp();
    const route = () => t.traceRoute(x + 16 * dx, z + 16 * dz, x - 16 * dx, z - 16 * dz);
    const hit = () => t.findFortificationHit(x, w.baseY + 1, z)?.id;
    const move = () => t.resolveObstacles(x - dx * 0.1, z - dz * 0.1, 0.6, z + 4 * dz, x + 4 * dx);
    expect(hit()).toBe(w.id);
    expect(route()).toHaveLength(0);
    const contact = move();
    expect(contact.hitObstacle).toBe(true);
    expect(t.insideFort(contact.x, contact.z)).toBe(false);
    expect(t.damageFortification(w.id, 1e5)).toBe(true);
    expect(move().hitObstacle).toBe(false);
    expect(hit()).toBeUndefined();
    expect(route().length).toBeGreaterThan(0);
    t.restoreFortificationHp(hp);
    expect(hit()).toBe(w.id);
    expect(route()).toHaveLength(0);
  },
);

it('batches a closed perimeter and restores visible walls after a breach', () => {
  const t = fortress();
  const scene = buildTerrainScene(t);
  try {
    const hp = t.cloneFortificationHp();
    const meshes = scene.group.children.filter((c) => c.type === 'Mesh' && 'isInstancedMesh' in c);
    const walls = meshes.at(-2) as import('three').InstancedMesh;
    const rubble = meshes.at(-1) as import('three').InstancedMesh;
    const n = walls.count;
    expect(scene.fortificationVisuals).toHaveLength(30);
    expect(n).toBeGreaterThan(60);
    expect(rubble.visible).toBe(false);
    t.damageFortification(20, 1e5);
    scene.update(0, t);
    expect(walls.count).toBeLessThan(n);
    expect(rubble.count).toBe(7);
    expect(rubble.visible).toBe(true);
    t.restoreFortificationHp(hp);
    scene.update(0, t);
    expect(walls.count).toBe(n);
    expect(rubble.visible).toBe(false);
  } finally {
    scene.dispose();
  }
});

it.each(['hilltop_siege', 'siege_10k'])(
  'starts %s with siege units outside and the full garrison inside',
  (id) => {
    const s = getPresetById(id)!;
    expect(validateScenario(s).ok).toBe(true);
    expect(countScenarioAgents(s)).toEqual(
      id === 'hilltop_siege'
        ? { total: 2030, army0: 1130, army1: 900 }
        : { total: 10000, army0: 5000, army1: 5000 },
    );
    const sim = new BattleSimulation(s, false);
    const plans = briefing(s, sim.deployment);
    expect(plans[0].headline).toBe('Open a breach');
    expect(plans[1].headline).toMatch(/courtyard|gate/);
    expect(s.formations.some((f) => f.armyId === 0 && f.unitType === 'siege_onager')).toBe(true);
    expect(s.formations.some((f) => f.armyId === 1 && f.stance === 'hold')).toBe(true);
    for (const f of sim.formations)
      for (let j = 0; j < f.initialCount; j++) {
        const k = (f.startAgentIdx + j) * 4;
        const x = sim.kinematicsA[k],
          z = sim.kinematicsA[k + 1];
        if (sim.terrain.insideFort(x, z) !== (f.armyId === 1) || sim.terrain.findFortificationHit(x, -100, z))
          throw Error(f.id + ' on wrong side of perimeter');
      }
  },
);

it('requires occupation to claim the gate with legacy armies and replays it through the open passage', () => {
  const s = getPresetById('hilltop_siege')!;
  const a = s.formations[1],
    d = s.formations[5];
  s.formations = [
    { ...a, count: 60, z: 44 },
    { ...d, count: 45, z: -80 },
  ];
  const sim = new BattleSimulation(s);
  const gate = sim.terrain.fortifications[4];
  expect(briefing(s, sim.deployment)[0].headline).toBe('Claim the gate');
  let contested = 0,
    opened = 0;
  const inside = () => sim.terrain.insideFort(sim.formations[0].centroidX, sim.formations[0].centroidZ);
  while (sim.tick < 1800 && !inside()) {
    sim.step(FIXED_DT);
    if (!contested && gate.hp < gate.maxHp) contested = sim.tick;
    if (gate.breached && !opened) opened = sim.tick;
    if (!gate.breached)
      for (let i = 0; i < s.formations[0].count; i++) {
        if (sim.terrain.insideFort(sim.kinematicsA[4 * i], sim.kinematicsA[4 * i + 1]))
          throw Error('Crossed a closed gate');
      }
  }
  expect(contested).toBeGreaterThan(100);
  expect(opened).toBeGreaterThan(contested + 200);
  expect(inside()).toBe(true);
  const end = sim.tick,
    digest = sim.getStateDigest();
  sim.seek(contested + 5);
  expect(gate.breached).toBe(false);
  sim.seek(end);
  expect(sim.getStateDigest()).toBe(digest);
  const holds = new BattleSimulation(
    { ...s, formations: s.formations.map((f) => ({ ...f, stance: 'hold' as const })) },
    false,
  );
  for (let i = 0; i < 1000; i++) holds.step();
  expect(holds.terrain.fortifications[4].hp).toBe(gate.maxHp);
});

it('gives the garrison a deployment interval and ends the siege role once the openings exist', () => {
  const s = getPresetById('hilltop_siege')!;
  const sim = new BattleSimulation(s, false);
  const breaches = () => sim.terrain.fortifications.filter((w) => w.breached);
  for (let i = 0; i < 300; i++) sim.step();
  expect(breaches()).toHaveLength(0);
  expect(sim.terrain.fortifications[4].hp).toBeLessThan(sim.terrain.fortifications[4].maxHp);
  while (sim.tick < 2400 && breaches().length < 2 && sim.winnerArmyId === -1) sim.step();
  expect(breaches().map((w) => w.id)).toEqual([4, 5]);
  const ammo = Array.from(sim.ammo.slice(0, s.formations[0].count));
  for (let i = 0; i < 140; i++) sim.step();
  expect(Array.from(sim.ammo.slice(0, s.formations[0].count))).toEqual(ammo);
  const onlySupport = new BattleSimulation({ ...s, formations: [s.formations[0], s.formations[5]] }, false);
  for (let i = 0; i < 10; i++) onlySupport.step();
  expect(onlySupport.winnerArmyId).toBe(1);
  expect(onlySupport.getArmySummaries()[0].routing).toBe(s.formations[0].count);
}, 25000);

// Starting from Cannae, generate the standard hilltop with these two
// personalities. Previously, the last mobile groups kept walking past
// one another in adjacent lanes, even after 24,000 ticks.
it.each(['medium', 'large'] as const)(
  'releases independent queues at the end of a %s siege',
  (size) => {
    const base = getDefaultScenario(),
      s = getPresetById('hilltop_siege')!;
    s.seed = base.seed;
    s.terrain.seed = base.terrain.seed;
    s.terrain.size = size;
    s.commanders = { version: 1, sides: [COMMAND_STYLES.Daring, COMMAND_STYLES.Cautious] };
    const sim = new BattleSimulation(s, false);
    let lastLoss = 0,
      lost = 0,
      opened = 0,
      maxQuiet = 0;
    while (sim.winnerArmyId < 0 && sim.tick < 12000) {
      sim.step(FIXED_DT, false);
      if (sim.tick % 20 !== 0) continue;
      const casualties = sim.getPopulationCounts().dead;
      if (casualties !== lost) lastLoss = sim.tick;
      lost = casualties;
      if (!opened && sim.terrain.fortifications[4].breached) opened = sim.tick;
      if (opened) maxQuiet = Math.max(maxQuiet, sim.tick - Math.max(lastLoss, opened));
    }
    expect(opened).toBeGreaterThan(0);
    expect([0, 1]).toContain(sim.winnerArmyId);
    expect(maxQuiet * FIXED_DT).toBeLessThan(90);
  },
  60000,
);
