import { it, expect } from 'vitest';
import {
  getDefaultScenario,
  COMMAND_STYLES,
  validateScenario,
  parseScenarioJson,
  serializeScenario,
  getPresetById,
  SCENARIO_PRESETS,
  UNIT_CATALOG,
  type CommanderTraits,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  resolveDeployment,
  nextOrder,
  unpackFormationIdx,
} from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { Playback, applyFrame, type Frame } from '../apps/web/src/playback';
import { briefing } from '../apps/web/src/briefingData';

function commanded(
  s: ScenarioV1 = getDefaultScenario(),
  left: CommanderTraits | null = COMMAND_STYLES.Daring,
  right: CommanderTraits | null = COMMAND_STYLES.Cautious,
): ScenarioV1 {
  return { ...s, commanders: { version: 1, sides: [left, right] } };
}
it('preserves the V2.0 Cannae deployment and reproduces V2.1 movement without optional generals', () => {
  const sim = new BattleSimulation(getDefaultScenario());
  expect(sim.getStateHash()).toBe('93a1791c');
  for (let i = 0; i < 120; i++) sim.step();
  // Subsequent motion now uses the same stable ranks and shared routes as
  // commanded battles. Only the unmodified starting allocation is a V2.0 fixture.
  expect(sim.getStateHash()).toBe('bc8f822c');
  const digest = sim.getStateDigest();
  sim.seek(11);
  sim.seek(120);
  expect(sim.getStateDigest()).toBe(digest);
  expect(sim.captureSnapshot()).not.toHaveProperty('orders');
  expect(sim.orders).toEqual([[], []]);
});
it('rejects invalid commander versions, unknown fields, invalid pins and slider values before allocation', () => {
  const s = commanded();
  const traits = COMMAND_STYLES.Daring;
  for (const commanders of [
    false,
    null,
    {},
    [],
    { version: 2, sides: [null, null] },
    { ...s.commanders, extra: 0 },
    ...[
      [null],
      [null, null, {}],
      [{ ...traits, aggression: -1 }, null],
      [false, null],
      [{}, null],
      [{ ...traits, discipline: 101 }, null],
      [{ ...traits, creativity: 0.3 }, null],
      [{ ...traits, aggression: '60' }, null],
      [{ ...traits, creativity: NaN }, null],
      [{ ...traits, extra: true }, null],
      [{ ...traits, constructor: 'x' }, null],
    ].map((sides) => ({ version: 1, sides })),
  ]) {
    expect(validateScenario({ ...s, commanders }).ok).toBe(false);
  }
  expect(validateScenario({ ...s, formations: s.formations.map((f) => ({ ...f, pinned: 1 })) }).ok).toBe(
    false,
  );
  expect(validateScenario(commanded(getDefaultScenario(), null, null)).value).toEqual(getDefaultScenario());
});
it('previews reversible, role-aware plans and compares strength without changing base stats', () => {
  const original = getDefaultScenario(),
    frozen = structuredClone(original);
  const vanilla = new BattleSimulation(original, false);
  const scenarios = Object.values(COMMAND_STYLES).map((style) => commanded(original, style, null));
  const previews = scenarios.map((s) => resolveDeployment(s, vanilla.terrain));
  expect(new Set(previews.map((x) => JSON.stringify(x.formations))).size).toBe(scenarios.length);
  for (const [index, s] of scenarios.entries()) {
    const preview = previews[index];
    const restored = new BattleSimulation(parseScenarioJson(serializeScenario(s)).value!, false);
    expect(restored.deployment).toEqual(preview);
    expect(restored.scenario.formations).toEqual(frozen.formations);
    expect(restored.maxHp).toEqual(vanilla.maxHp);
    expect(restored.rng.getState()).toBe(vanilla.rng.getState());
    for (const f of restored.formations) {
      const p = preview.formations[f.index];
      expect([f.anchorX, f.anchorZ, f.shape, f.stance]).toEqual([p.x, p.z, p.shape, p.stance]);
      if (f.armyId === 1) expect(p).toEqual(frozen.formations[f.index]);
    }
    const [a, b] = briefing(s, preview);
    expect([a.total, b.total, a.strength, b.strength, a.share, b.share]).toEqual([
      1220, 1180, 157300, 137720, 53, 47,
    ]);
    expect(a.plan.reduce((sum, item) => sum + item.n, 0)).toBe(a.total);
    expect(b.mix.reduce((sum, item) => sum + item.n, 0)).toBe(b.total);
  }
  expect(briefing(scenarios[0], previews[0])[0].headline).toBe('Opening rush');
  expect(briefing(scenarios[4], previews[4])[0].headline).toBe('Wait, then advance');
  const [rome, carthage] = briefing(original, vanilla.deployment);
  expect(rome.detail).toMatch(/900 move forward.*180 rush ahead.*140 keep their distance/);
  expect(carthage.detail).toMatch(/740 move out on both sides.*300 hold ground/);
  const arena = getPresetById('modern_arena')!;
  const [waiting] = briefing(arena, new BattleSimulation(arena, false).deployment);
  expect(waiting.headline).toBe('Wait, then skirmish');
  expect(waiting.detail).toContain('one group at a time');
  expect(original).toEqual(frozen);
});
it('honors pins and falls back to the original position when no candidate fits', () => {
  const s = commanded(getPresetById('era_encounter')!);
  const [a, b] = s.formations;
  Object.assign(a, { x: 0, z: 0, count: 1, shape: 'line' });
  Object.assign(b, { pinned: true, x: 0, z: 0, count: 1800, shape: 'shieldwall' });
  const sim = new BattleSimulation(s, false);
  expect(sim.deployment.constrained).toContain(a.id);
  expect(sim.deployment.formations[0]).toMatchObject({ x: 0, z: 0, shape: 'line' });
  expect(sim.deployment.formations[1]).toEqual(b);
  expect(nextOrder(s, sim.formations, sim.orders, 1, 400)).toBeUndefined();
});
it('never adds a new placement overlap or spawns changed groups inside a barrier', () => {
  for (const base of SCENARIO_PRESETS) {
    const sim = new BattleSimulation(commanded(base), false);
    const moved = sim.deployment.formations.map((f, i) => {
      const a = base.formations[i];
      return a.x !== f.x || a.z !== f.z || a.shape !== f.shape || a.spacing !== f.spacing;
    });
    const buckets = new Map<number, number[]>();
    for (let i = 0; i < sim.agentCount; i++) {
      const idx = unpackFormationIdx(sim.identityPacked[i]),
        f = sim.formations[idx];
      const x = sim.kinematicsA[i * 4],
        z = sim.kinematicsA[i * 4 + 1],
        radius = UNIT_CATALOG[f.unitType].radius;
      if (moved[idx]) {
        if (
          sim.terrain.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER ||
          sim.terrain.resolveObstacles(x, z, radius, f.anchorZ).hitObstacle
        )
          throw Error(base.id + ' blocked ' + f.id);
      }
      const key = Math.floor(x / 5) + Math.floor(z / 5) * 1000;
      for (const dx of [-1, 0, 1])
        for (const dz of [-1000, 0, 1000]) {
          for (const j of buckets.get(key + dx + dz) ?? []) {
            const other = unpackFormationIdx(sim.identityPacked[j]);
            if (other === idx || (!moved[idx] && !moved[other])) continue;
            if (
              Math.hypot(x - sim.kinematicsA[j * 4], z - sim.kinematicsA[j * 4 + 1]) <
              radius + sim.kinematicsB[j * 4 + 2]
            )
              throw Error(base.id + ' overlap ' + f.id + ' ' + sim.formations[other].id);
          }
        }
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(i);
    }
  }
});
it('restores decisions, cooldown and stances across checkpoint review and branching', () => {
  const s = commanded();
  s.formations.forEach((f) => (f.count = 12));
  s.formations[0].pinned = true;
  const sim = new BattleSimulation(s);
  const events = [];
  for (let i = 0; i < 417; i++) {
    sim.step();
    events.push(...sim.consumeEvents().filter((e) => e.type === 'command'));
  }
  expect(events.some((e) => e.armyId === 0)).toBe(true);
  expect(events.some((e) => e.armyId === 1)).toBe(true);
  expect(events.some((e) => e.formationIndex === 0)).toBe(false);
  for (const side of [0, 1]) {
    let last = -200;
    for (const e of events.filter((e) => e.armyId === side)) {
      expect(e.tick % 100).toBe(0);
      expect(e.tick - last).toBeGreaterThanOrEqual(200);
      last = e.tick;
    }
  }
  const digest = sim.getStateDigest();
  const orders = structuredClone(sim.orders);
  sim.seek(99);
  expect(sim.orders).toEqual([[], []]);
  sim.seek(417);
  expect(sim.getStateDigest()).toBe(digest);
  sim.seek(133);
  expect(sim.consumeEvents()).toEqual([]);
  sim.branchHere();
  while (sim.tick < 417) sim.step();
  expect(sim.getStateDigest()).toBe(digest);
  expect(sim.orders).toEqual(orders);
  sim.orders[0][0].tick++;
  expect(sim.getStateDigest()).not.toBe(digest);
});
it('delivers matching command history from playback and clears later decisions on review', () => {
  const s = commanded();
  s.formations.forEach((f) => (f.count = 3));
  const view = new BattleSimulation(s, false),
    reference = new BattleSimulation(s);
  let frame!: Frame;
  const engine = new Playback((f) => (frame = f));
  engine.command({ type: 'init', generation: 1, scenario: s, budget: 16777216 });
  for (let i = 1; i <= 207; i++) {
    engine.command({ type: 'recycle', buffer: frame.buffer });
    engine.command({ type: 'step', sequence: i });
    reference.step();
  }
  applyFrame(view, frame, true);
  expect(view.orders).toEqual(reference.orders);
  expect(view.orders[0]).toHaveLength(1);
  expect(view.getStateHash()).toBe(reference.getStateHash());
  engine.command({ type: 'recycle', buffer: frame.buffer });
  engine.command({ type: 'seek', tick: 3, sequence: 208 });
  applyFrame(view, frame, true);
  expect(view.orders).toEqual([[], []]);
  engine.dispose();
});
