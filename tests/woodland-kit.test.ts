import { describe, it, expect } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattlefieldTerrain } from '@battlelab/terrain';
import {
  buildTerrainScene,
  buildWoodlandKit,
  buildWoodlandLayout,
  resolveWoodlandLod,
  WOODLAND_LOD_ENTER_DISTANT,
  WOODLAND_LOD_EXIT_DISTANT,
} from '../packages/renderer/src/index';

describe('WoodlandKit (V3 oak/pine/cypress silhouettes & weathered outcrops)', () => {
  it('maps existing tree and rock data deterministically without mutating board data across two maps', () => {
    const ridge = new BattlefieldTerrain(createMission('ridge').terrain);
    const dense = new BattlefieldTerrain({
      preset: 'rolling_hills',
      size: 'large',
      seed: 777,
      hillHeight: 0.65,
      forestDensity: 0.85,
      riverWidth: 0,
      fortificationStrength: 0,
    });

    for (const terrain of [ridge, dense]) {
      const treesBefore = terrain.trees.map((t) => ({ ...t }));
      const rocksBefore = terrain.rocks.map((r) => ({ ...r }));

      const layoutA = buildWoodlandLayout(terrain);
      const layoutB = buildWoodlandLayout(terrain);
      expect(layoutA).toEqual(layoutB);

      const built = buildWoodlandKit(terrain);
      expect(built.layout.totalTrees).toBe(terrain.trees.length);
      expect(built.layout.totalRocks).toBe(terrain.rocks.length);

      const allMappedTrees = [
        ...built.layout.treesBySpecies.oak,
        ...built.layout.treesBySpecies.pine,
        ...built.layout.treesBySpecies.cypress,
      ];
      expect(allMappedTrees.length).toBe(terrain.trees.length);
      for (const m of allMappedTrees) {
        const orig = terrain.trees[m.sourceIndex];
        expect(m.x).toBe(orig.x);
        expect(m.y).toBe(orig.y);
        expect(m.z).toBe(orig.z);
        expect(m.trunkRadius).toBe(orig.trunkRadius);
        expect(m.canopyRadius).toBe(orig.canopyRadius);
        expect(m.height).toBe(orig.height);
      }

      const allMappedRocks = [
        ...built.layout.rocksByFamily.ledge,
        ...built.layout.rocksByFamily.crag,
        ...built.layout.rocksByFamily.cluster,
      ];
      expect(allMappedRocks.length).toBe(terrain.rocks.length);
      for (const m of allMappedRocks) {
        const orig = terrain.rocks[m.sourceIndex];
        expect(m.x).toBe(orig.x);
        expect(m.y).toBe(orig.y);
        expect(m.z).toBe(orig.z);
        expect(m.scaleX).toBe(orig.scaleX);
        expect(m.scaleY).toBe(orig.scaleY);
        expect(m.scaleZ).toBe(orig.scaleZ);
        expect(m.rotY).toBe(orig.rotY);
      }

      // O(1) family batching regardless of grove density
      expect(built.batchCounts.treeNearDrawCalls).toBeLessThanOrEqual(4);
      expect(built.batchCounts.treeDistantDrawCalls).toBeLessThanOrEqual(4);
      expect(built.batchCounts.rockDrawCalls).toBeLessThanOrEqual(3);

      // Board data must be completely unchanged
      expect(terrain.trees).toEqual(treesBefore);
      expect(terrain.rocks).toEqual(rocksBefore);

      for (const d of built.disposables) d.dispose();
    }
  });

  it('switches near and distant woodland tiers with hysteresis and zero flicker in deadband', () => {
    expect(resolveWoodlandLod(false, WOODLAND_LOD_ENTER_DISTANT - 1)).toBe(false);
    expect(resolveWoodlandLod(false, WOODLAND_LOD_ENTER_DISTANT)).toBe(true);
    expect(resolveWoodlandLod(true, WOODLAND_LOD_EXIT_DISTANT + 1)).toBe(true);
    expect(resolveWoodlandLod(true, WOODLAND_LOD_EXIT_DISTANT)).toBe(false);

    const terrain = new BattlefieldTerrain(createMission('ridge').terrain);
    const handle = buildTerrainScene(terrain, undefined, true);
    const kit = handle.group.getObjectByName('woodland_silhouettes_kit')!;
    const near = kit.getObjectByName('woodland_near')!;
    const distant = kit.getObjectByName('woodland_distant')!;

    expect(near.visible).toBe(true);
    expect(distant.visible).toBe(false);

    handle.update(0.5, terrain, 110);
    expect(near.visible).toBe(false);
    expect(distant.visible).toBe(true);

    // Deadband holds distant without popping
    handle.update(1.0, terrain, 90);
    expect(near.visible).toBe(false);
    expect(distant.visible).toBe(true);

    // Dropping below exit threshold restores near silhouettes
    handle.update(1.5, terrain, 70);
    expect(near.visible).toBe(true);
    expect(distant.visible).toBe(false);

    handle.dispose();
  });

  it('preserves V2.1 fallback when disabled and disposes cleanly across repeated loads', () => {
    const terrain = new BattlefieldTerrain(createMission('ridge').terrain);
    const v2 = buildTerrainScene(terrain, undefined, false);
    expect(v2.group.getObjectByName('woodland_silhouettes_kit')).toBeUndefined();
    v2.dispose();

    for (let i = 0; i < 3; i++) {
      const v3 = buildTerrainScene(terrain, undefined, true);
      expect(v3.group.getObjectByName('woodland_silhouettes_kit')).toBeDefined();
      v3.dispose();
    }
  });
});
