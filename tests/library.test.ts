import { it, expect } from 'vitest';
import {
  applyDesign,
  designOf,
  parseLibrary,
  getDefaultScenario,
  SCENARIO_PRESETS,
  FORMATION_TEMPLATES,
  UNIT_CATALOG,
  UNIT_TYPE_IDS,
  FACTION_CATALOG,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { spatialMix } from '../apps/web/src/sound';
it('validates stable numeric IDs and built-in references in the canonical content', () => {
  expect(new Set(SCENARIO_PRESETS.map((s) => s.id)).size).toBe(SCENARIO_PRESETS.length);
  for (const record of [UNIT_CATALOG, FACTION_CATALOG, FORMATION_TEMPLATES])
    for (const [key, item] of Object.entries(record)) expect(item.id).toBe(key);
  UNIT_TYPE_IDS.forEach((id, i) => {
    expect(UNIT_CATALOG[id].numericId).toBe(i);
    expect(Object.hasOwn(FORMATION_TEMPLATES, UNIT_CATALOG[id].defaultShape)).toBe(true);
  });
});
it('saves and reapplies custom designs without replacing stable IDs or placement', () => {
  const original = getDefaultScenario();
  const design = designOf(original, 0);
  Object.assign(design.formation, { spacing: 1.4, tempo: 0.8, model: 'medieval' });
  const [loaded] = parseLibrary(JSON.stringify({ version: 1, designs: [design] }));
  const after = applyDesign(original, 1, loaded, 'all').value!;
  expect(after.formations[1].id).toBe(original.formations[1].id);
  expect(after.formations[1].x).toBe(original.formations[1].x);
  expect(new BattleSimulation(after).formations[1].width).toBeGreaterThan(
    new BattleSimulation(original).formations[1].width,
  );
  expect(parseScenarioJson(serializeScenario(after)).value).toEqual(after);
  expect(original.formations[1].model).toBeUndefined();
  for (const bad of [
    { tempo: 2 },
    { model: 'toString' },
    { spacing: 0 },
    { unitType: 'cavalry' },
    { script: 'bad' },
  ]) {
    expect(() =>
      parseLibrary(
        JSON.stringify({ version: 1, designs: [{ ...design, formation: { ...design.formation, ...bad } }] }),
      ),
    ).toThrow();
  }
});
it('pans symmetrically and attenuates sources with distance and height', () => {
  expect(spatialMix(-8, 0, 0, 0).pan).toBe(1);
  expect(spatialMix(8, 0, 0, 0).pan).toBe(-1);
  expect(spatialMix(0, 85, 35, 0).level).toBeLessThan(spatialMix(0, 0, 10, 0).level);
});
