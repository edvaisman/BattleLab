import { expect, it } from 'vitest';
import {
  getDefaultScenario,
  getPresetById,
  SCENARIO_PRESETS,
  UNIT_TYPE_IDS,
  UNIT_CATALOG,
  MODEL_NAMES,
  FACTION_CATALOG,
  UNIT_BY_NUMERIC_ID,
  supportsModel,
  applyDesign,
  parseLibrary,
  designOf,
  serializeScenario,
  parseScenarioJson,
  validateScenario,
  type ModelId,
  type UnitTypeId,
} from '@battlelab/scenario-schema';
import { BattleSimulation, unpackUnitNumericId } from '@battlelab/simulation-core';
import { kitFor } from '../packages/renderer/src/HistoricalModels';
import { briefing } from '../apps/web/src/briefingData';

const showcases = [
  ['bronze_encounter', 704, ['egyptian', 'hittite']],
  ['han_exercise', 576, ['han', 'han_archer']],
  ['modern_arena', 384, ['modern_heavy', 'modern_light']],
] as const;

it('appends kit-backed unit types without changing existing dense IDs or the role of an old unit', () => {
  expect(UNIT_TYPE_IDS.slice(0, 7)).toEqual([
    'light_infantry',
    'heavy_infantry',
    'spear_phalanx',
    'sword_cohort',
    'archers',
    'cavalry',
    'siege_onager',
  ]);
  expect(Object.keys(UNIT_CATALOG)).toHaveLength(13);
  expect(UNIT_BY_NUMERIC_ID.map((d) => d.id)).toEqual(UNIT_TYPE_IDS);
  for (const [id, def] of UNIT_BY_NUMERIC_ID.entries()) {
    expect(def.numericId).toBe(id);
    if (id < 7) continue;
    expect(def.visual.kit).toBeTruthy();
    expect(kitFor('roman_republic', def.id)).toBe(def.visual.kit);
    expect(supportsModel(def.id, def.visual.kit!)).toBe(true);
  }
  for (const f of Object.values(FACTION_CATALOG))
    if (f.defaultUnit) expect(UNIT_CATALOG[f.defaultUnit]).toBeDefined();
  expect(kitFor('han_dynasty', 'archers')).toBe('han_archer');
  expect(kitFor('hatti', 'spear_phalanx')).toBe('hittite');
  expect(kitFor('new_kingdom', 'light_infantry')).toBe('egyptian');
  expect(kitFor('cobalt_club', 'archers')).toBeUndefined();
  expect(kitFor('han_dynasty', 'cavalry')).toBeUndefined();
  expect(kitFor('hatti', 'siege_onager')).toBeUndefined();
});

it('only permits compatible art overrides in imported scenarios and personal libraries', () => {
  const scenario = getDefaultScenario();
  for (const unit of UNIT_TYPE_IDS) {
    const f = scenario.formations[0];
    f.unitType = unit;
    f.count = 3;
    for (const model of Object.keys(MODEL_NAMES) as ModelId[]) {
      f.model = model;
      const valid = supportsModel(unit, model);
      expect(validateScenario(scenario).ok).toBe(valid);
      if (!valid) continue;
      const [design] = parseLibrary(JSON.stringify({ version: 1, designs: [designOf(scenario, 0)] }));
      const pasted = applyDesign(scenario, 1, design, 'all');
      expect(pasted.value?.formations[1]).toMatchObject({ unitType: unit, model });
    }
  }
  expect(supportsModel('siege_onager', 'rome')).toBe(false);
  expect(supportsModel('han_archers', 'modern_light')).toBe(false);
  expect(supportsModel('modern_light_infantry', 'han_archer')).toBe(false);
  expect(supportsModel('modern_light_infantry', 'modern_heavy')).toBe(true);
  scenario.formations[0].unitType = 'constructor' as UnitTypeId;
  expect(validateScenario(scenario).ok).toBe(false);
  expect(() => parseLibrary(JSON.stringify({ version: 1, designs: [designOf(scenario, 0)] }))).toThrow();
});

it('keeps the original six presets and their authored general settings', () => {
  expect(SCENARIO_PRESETS).toHaveLength(10);
  for (const p of SCENARIO_PRESETS.slice(0, 6)) expect(p.commanders).toBeUndefined();
});

for (const [preset, count, kits] of showcases) {
  it(
    'plays, reviews and finishes ' + preset + ' with the same roster after export',
    () => {
      const s = getPresetById(preset)!;
      const imported = parseScenarioJson(serializeScenario(s));
      expect(imported.errors).toEqual([]);
      expect(imported.value).toEqual(s);
      expect(s.historicalNote?.abstractions.length).toBeGreaterThan(0);
      const sim = new BattleSimulation(imported.value!, false);
      expect(sim.agentCount).toBe(count);
      expect(sim.deployment.constrained).toEqual([]);
      expect(new Set(sim.formations.map((f) => UNIT_CATALOG[f.unitType].visual.kit))).toEqual(new Set(kits));
      for (const f of sim.formations) {
        expect(UNIT_BY_NUMERIC_ID[unpackUnitNumericId(sim.identityPacked[f.startAgentIdx])].id).toBe(
          f.unitType,
        );
      }
      const [a, b] = briefing(s, sim.deployment);
      expect(a.total + b.total).toBe(count);
      expect(a.share + b.share).toBe(100);
      if (preset === 'modern_arena') expect(a.share).toBe(50);
      for (let i = 0; i < 130; i++) sim.step();
      const snapshot = sim.captureSnapshot();
      for (let i = 0; i < 50; i++) sim.step();
      const after = sim.getStateDigest();
      sim.restoreSnapshot(snapshot);
      for (let i = 0; i < 50; i++) sim.step();
      expect(sim.getStateDigest()).toBe(after);
      while (sim.winnerArmyId < 0 && sim.tick < 1600) sim.step();
      expect(sim.winnerArmyId).toBeGreaterThanOrEqual(0);
      expect(sim.orders.flat().length).toBeGreaterThan(0);
      expect(sim.getPopulationCounts().alive).toBeLessThan(count);
      expect(sim.kinematicsA.every(Number.isFinite)).toBe(true);
    },
    15000,
  );
}
