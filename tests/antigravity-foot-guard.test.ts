import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyDesign,
  createMission,
  getDefaultScenario,
  getPresetById,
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

const DESIGN_PATH = 'content/designs/medieval-foot-guard.battlelab-designs.json';
const GLB_PATH = 'assets/packs/0ad/medieval_foot_guard.glb';
const EXPECTED_SHA256 = '40b4a5aa96d849ba0da9beaf4d5ffdb7bd27f8638148cf3d2c8e9ba8ffd465a7';

describe('Medieval foot guard kit and reusable V1 unit design (Issue #26)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('registers medieval_foot_guard for melee/polearm units while preserving Norse medieval and dense unit IDs', () => {
    expect(MODEL_NAMES.medieval_foot_guard).toBe('Medieval foot guard');
    expect(UNIT_TYPE_IDS).toHaveLength(13);

    expect(supportsModel('heavy_infantry', 'medieval_foot_guard')).toBe(true);
    expect(supportsModel('light_infantry', 'medieval_foot_guard')).toBe(true);
    expect(supportsModel('spear_phalanx', 'medieval_foot_guard')).toBe(true);
    expect(supportsModel('sword_cohort', 'medieval_foot_guard')).toBe(true);
    expect(supportsModel('archers', 'medieval_foot_guard')).toBe(false);
    expect(supportsModel('han_archers', 'medieval_foot_guard')).toBe(false);
    expect(supportsModel('cavalry', 'medieval_foot_guard')).toBe(false);
    expect(supportsModel('siege_onager', 'medieval_foot_guard')).toBe(false);
    expect(supportsModel('modern_light_infantry', 'medieval_foot_guard')).toBe(false);

    // Automatic mapping: High Medieval pairs foot guard with medieval_archer; Early Norse keeps medieval
    expect(kitFor('high_medieval', 'heavy_infantry')).toBe('medieval_foot_guard');
    expect(kitFor('high_medieval', 'light_infantry')).toBe('medieval_foot_guard');
    expect(kitFor('high_medieval', 'spear_phalanx')).toBe('medieval_foot_guard');
    expect(kitFor('high_medieval', 'archers')).toBe('medieval_archer');
    expect(kitFor('early_norse', 'heavy_infantry')).toBe('medieval');
    expect(kitFor('early_norse', 'light_infantry')).toBeUndefined();
    expect(kitFor('early_norse', 'spear_phalanx')).toBe('medieval');
  });

  it('automatically pairs medieval_foot_guard beside medieval_archer on Ridge while preserving Norse shieldwall', () => {
    const ridge = createMission('ridge');
    expect(validateScenario(ridge).ok).toBe(true);

    const hmInfantry = ridge.formations.filter(
      (f) =>
        ridge.armies[f.armyId].factionId === 'high_medieval' &&
        (f.unitType === 'heavy_infantry' || f.unitType === 'light_infantry' || f.unitType === 'spear_phalanx'),
    );
    const hmArchers = ridge.formations.filter(
      (f) => ridge.armies[f.armyId].factionId === 'high_medieval' && f.unitType === 'archers',
    );
    const norseInfantry = ridge.formations.filter(
      (f) =>
        ridge.armies[f.armyId].factionId === 'early_norse' &&
        (f.unitType === 'heavy_infantry' || f.unitType === 'light_infantry' || f.unitType === 'spear_phalanx'),
    );

    expect(hmInfantry.length).toBeGreaterThan(0);
    expect(hmArchers.length).toBeGreaterThan(0);
    expect(norseInfantry.length).toBeGreaterThan(0);

    for (const f of hmInfantry) {
      expect(f.model ?? 'auto').toBe('auto');
      expect(kitFor(ridge.armies[f.armyId].factionId, f.unitType)).toBe('medieval_foot_guard');
    }
    for (const f of hmArchers) {
      expect(f.model ?? 'auto').toBe('auto');
      expect(kitFor(ridge.armies[f.armyId].factionId, f.unitType)).toBe('medieval_archer');
    }
    for (const f of norseInfantry) {
      expect(f.model ?? 'auto').toBe('auto');
      expect(kitFor(ridge.armies[f.armyId].factionId, f.unitType)).toBe('medieval');
    }
  });

  it('imports the V1 foot guard design onto both teams of an unrelated scenario with zero gameplay drift', () => {
    const raw = readFileSync(DESIGN_PATH, 'utf8');
    const designs = parseLibrary(raw);
    expect(designs).toHaveLength(1);
    const [design] = designs;
    expect(design.formation.unitType).toBe('heavy_infantry');
    expect(design.formation.model).toBe('medieval_foot_guard');
    expect(design.army.factionId).toBe('high_medieval');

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
    expect(bothSides.formations[idxA]).toMatchObject({ unitType: 'heavy_infantry', model: 'medieval_foot_guard' });
    expect(bothSides.formations[idxB]).toMatchObject({ unitType: 'heavy_infantry', model: 'medieval_foot_guard' });

    const reloaded = parseScenarioJson(serializeScenario(bothSides));
    expect(reloaded.errors).toEqual([]);
    expect(reloaded.value).toEqual(bothSides);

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
    const hmInfIndices = scenario.formations
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => scenario.armies[f.armyId].factionId === 'high_medieval' && f.unitType === 'heavy_infantry')
      .map(({ i }) => i);
    expect(hmInfIndices.length).toBeGreaterThan(0);

    // Override one High Medieval infantry formation to procedural, and add an explicit 'medieval' override on another if present
    scenario.formations[hmInfIndices[0]].model = 'procedural';
    if (hmInfIndices.length > 1) {
      scenario.formations[hmInfIndices[1]].model = 'medieval';
    }
    expect(validateScenario(scenario).ok).toBe(true);

    const requested: string[] = [];
    const crowd = new Crowd(async (kit) => {
      requested.push(kit);
      throw new Error(`Simulated missing asset for ${kit}`);
    });
    const sim = new BattleSimulation(scenario, false);
    crowd.load(sim, true);

    await Promise.resolve();
    await Promise.resolve();

    // Remaining High Medieval melee/polearm + archers + Early Norse medieval are requested
    expect(requested).toContain('medieval_archer');
    expect(requested).toContain('medieval');
    expect(() => sim.step()).not.toThrow();
    crowd.dispose();
  });

  it('ships a deterministic 3-LOD 32-morph GLB with measurably distinct helm/shield geometry vs Norse medieval.glb', async () => {
    for (const preset of SCENARIO_PRESETS) {
      expect(validateScenario(preset).ok).toBe(true);
    }
    expect(getPresetById('han_exercise')).toBeDefined();

    const fgBytes = readFileSync(GLB_PATH);
    const sha = createHash('sha256').update(fgBytes).digest('hex');
    expect(sha).toBe(EXPECTED_SHA256);

    const norseBytes = readFileSync('assets/packs/0ad/medieval.glb');
    expect(Buffer.compare(fgBytes, norseBytes)).not.toBe(0);

    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 768, height: 512 }));

    const fgGltf = await new GLTFLoader().parseAsync(Uint8Array.from(fgBytes).buffer, '');
    const norseGltf = await new GLTFLoader().parseAsync(Uint8Array.from(norseBytes).buffer, '');

    for (const lodName of ['LOD0', 'LOD1', 'LOD2'] as const) {
      const fgMesh = fgGltf.scene.getObjectByName(lodName) as Mesh<BufferGeometry>;
      const norseMesh = norseGltf.scene.getObjectByName(lodName) as Mesh<BufferGeometry>;
      expect(fgMesh).toBeDefined();
      expect(norseMesh).toBeDefined();
      expect(fgMesh.geometry.morphAttributes.position).toHaveLength(32);

      // Verify measurable silhouette displacement in head/shield vertices vs Norse base
      const fgPos = fgMesh.geometry.getAttribute('position');
      const nPos = norseMesh.geometry.getAttribute('position');
      expect(fgPos.count).toBe(nPos.count);
      let displaced = 0;
      let maxDelta = 0;
      for (let i = 0; i < fgPos.count; i++) {
        const d = Math.hypot(
          fgPos.getX(i) - nPos.getX(i),
          fgPos.getY(i) - nPos.getY(i),
          fgPos.getZ(i) - nPos.getZ(i),
        );
        if (d > 0.015) displaced++;
        if (d > maxDelta) maxDelta = d;
      }
      expect(displaced).toBeGreaterThanOrEqual(20);
      expect(maxDelta).toBeGreaterThan(0.05);
    }
  });
});
