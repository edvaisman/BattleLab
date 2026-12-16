import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyDesign,
  getDefaultScenario,
  getPresetById,
  createMission,
  MODEL_NAMES,
  parseLibrary,
  parseScenarioJson,
  SCENARIO_PRESETS,
  serializeScenario,
  supportsModel,
  UNIT_TYPE_IDS,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { kitFor } from '../packages/renderer/src/HistoricalModels';
import { Crowd } from '../packages/renderer/src/Crowd';
import type { BufferGeometry, Mesh } from 'three';

const renderer = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { GLTFLoader }: typeof import('three/examples/jsm/loaders/GLTFLoader.js') = await import(
  renderer.resolve('three/addons/loaders/GLTFLoader.js')
);

const DESIGN_PATH = 'content/designs/medieval-archer.battlelab-designs.json';

describe('Medieval archer kit and reusable V1 unit design (Issue #26)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('registers medieval_archer for bow units without changing dense unit type IDs or han_archer identity', () => {
    expect(MODEL_NAMES.medieval_archer).toBe('Medieval archer');
    expect(UNIT_TYPE_IDS).toHaveLength(13);

    expect(supportsModel('archers', 'medieval_archer')).toBe(true);
    expect(supportsModel('han_archers', 'medieval_archer')).toBe(true);
    expect(supportsModel('heavy_infantry', 'medieval_archer')).toBe(false);
    expect(supportsModel('sword_cohort', 'medieval_archer')).toBe(false);
    expect(supportsModel('cavalry', 'medieval_archer')).toBe(false);
    expect(supportsModel('siege_onager', 'medieval_archer')).toBe(false);
    expect(supportsModel('modern_light_infantry', 'medieval_archer')).toBe(false);

    // Automatic mapping depends only on faction + unit
    expect(kitFor('high_medieval', 'archers')).toBe('medieval_archer');
    expect(kitFor('han_dynasty', 'archers')).toBe('han_archer');
    expect(kitFor('high_medieval', 'han_archers')).toBe('han_archer');
    expect(kitFor('han_dynasty', 'han_archers')).toBe('han_archer');
    expect(kitFor('early_norse', 'archers')).toBeUndefined();
    expect(kitFor('roman_republic', 'archers')).toBeUndefined();
    expect(kitFor('high_medieval', 'heavy_infantry')).toBe('medieval_foot_guard');
  });

  it('automatically selects medieval_archer for high_medieval archers on Ridge and Two Approaches rosters', () => {
    for (const id of ['ridge', 'gate'] as const) {
      const scenario = createMission(id);
      expect(validateScenario(scenario).ok).toBe(true);
      const medievalArchers = scenario.formations.filter(
        (f) => scenario.armies[f.armyId].factionId === 'high_medieval' && f.unitType === 'archers',
      );
      expect(medievalArchers.length).toBeGreaterThan(0);
      for (const f of medievalArchers) {
        expect(f.model ?? 'auto').toBe('auto');
        expect(kitFor(scenario.armies[f.armyId].factionId, f.unitType)).toBe('medieval_archer');
      }
    }
  });

  it('imports the V1 medieval archer design onto either side of an unrelated scenario with zero gameplay drift', () => {
    const raw = readFileSync(DESIGN_PATH, 'utf8');
    const designs = parseLibrary(raw);
    expect(designs).toHaveLength(1);
    const [design] = designs;
    expect(design.formation.unitType).toBe('archers');
    expect(design.formation.model).toBe('medieval_archer');
    expect(design.army.factionId).toBe('high_medieval');

    // Apply onto both sides (army 0 and army 1) of an unrelated default scenario
    const base = getDefaultScenario();
    const idxA = base.formations.findIndex((f) => f.armyId === 0);
    const idxB = base.formations.findIndex((f) => f.armyId === 1);
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThanOrEqual(0);

    const stepA = applyDesign(base, idxA, design, 'unit');
    expect(stepA.ok).toBe(true);
    const stepB = applyDesign(stepA.value!, idxB, design, 'unit');
    expect(stepB.ok).toBe(true);

    const bothSides = stepB.value!;
    expect(bothSides.formations[idxA]).toMatchObject({ unitType: 'archers', model: 'medieval_archer' });
    expect(bothSides.formations[idxB]).toMatchObject({ unitType: 'archers', model: 'medieval_archer' });

    // Save/reload round trip preserves explicit model selection
    const reloaded = parseScenarioJson(serializeScenario(bothSides));
    expect(reloaded.errors).toEqual([]);
    expect(reloaded.value).toEqual(bothSides);

    // Visual-only guarantee: simulation digest is bit-identical to the same scenario with procedural model
    const proceduralTwin = structuredClone(bothSides);
    proceduralTwin.formations[idxA].model = 'procedural';
    proceduralTwin.formations[idxB].model = 'procedural';

    const simVisual = new BattleSimulation(reloaded.value!, false);
    const simProcedural = new BattleSimulation(proceduralTwin, false);
    for (let i = 0; i < 60; i++) {
      simVisual.step();
      simProcedural.step();
    }
    expect(simVisual.getStateHash()).toBe(simProcedural.getStateHash());
  });

  it('preserves explicit overrides, procedural mode, and missing-art fallback in Crowd', async () => {
    const scenario = createMission('ridge');
    const firstArcherIdx = scenario.formations.findIndex((f) => f.unitType === 'archers');
    const secondArcherIdx = scenario.formations.findIndex(
      (f, i) => i > firstArcherIdx && f.unitType === 'archers',
    );
    expect(firstArcherIdx).toBeGreaterThanOrEqual(0);
    expect(secondArcherIdx).toBeGreaterThan(firstArcherIdx);

    // Override one archer formation to procedural and another to han_archer, leaving remaining as auto (medieval_archer)
    scenario.formations[firstArcherIdx].model = 'procedural';
    scenario.formations[secondArcherIdx].model = 'han_archer';
    expect(validateScenario(scenario).ok).toBe(true);

    const requested: string[] = [];
    const crowd = new Crowd(async (kit) => {
      requested.push(kit);
      throw new Error(`Simulated missing asset for ${kit}`);
    });
    const sim = new BattleSimulation(scenario, false);
    crowd.load(sim, true);

    // Wait a microtask for rejected fetchKit promises to settle cleanly
    await Promise.resolve();
    await Promise.resolve();

    expect(requested).toContain('medieval_archer');
    expect(requested).toContain('han_archer');
    // Fallback stays playable without throwing when art is missing
    expect(() => sim.step()).not.toThrow();
    crowd.dispose();
  });

  it('keeps all earlier presets valid and gives medieval_archer a measurably distinct kettle-hat silhouette', async () => {
    for (const preset of SCENARIO_PRESETS) {
      expect(validateScenario(preset).ok).toBe(true);
    }
    expect(getPresetById('han_exercise')).toBeDefined();

    // Compare upper-headgear horizontal width (y > 1.56) between han_archer and medieval_archer
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 768, height: 512 }));
    const measureHeadgearRadius = async (path: string) => {
      const bytes = readFileSync(path);
      const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
      const mesh = gltf.scene.getObjectByName('LOD0') as Mesh<BufferGeometry>;
      const pos = mesh.geometry.getAttribute('position');
      const uv = mesh.geometry.getAttribute('uv');
      const xs: number[] = [];
      const zs: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        const y = pos.getY(i);
        if (u >= 0.333 && u <= 0.625 && v >= 0 && v <= 0.5 && y >= 1.56) {
          xs.push(pos.getX(i));
          zs.push(pos.getZ(i));
        }
      }
      const cx = xs.reduce((a, b) => a + b, 0) / xs.length;
      const cz = zs.reduce((a, b) => a + b, 0) / zs.length;
      return Math.max(...xs.map((x, i) => Math.hypot(x - cx, zs[i] - cz)));
    };

    const hanRadius = await measureHeadgearRadius('assets/packs/0ad/han_archer.glb');
    const medRadius = await measureHeadgearRadius('assets/packs/0ad/medieval_archer.glb');
    // Kettle hat brim is noticeably more compact than the wide conical Han straw hat
    expect(medRadius).toBeLessThan(hanRadius * 0.78);
    expect(medRadius).toBeGreaterThan(0.12);
  });
});
