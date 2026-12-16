import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  MarketBuildings,
  buildFallbackBuildingGeometry,
  buildMarketHallGeometry,
  buildTiledWorkshopGeometry,
  measureInstanceWorldFootprint,
  planMarketBuilding,
} from '../packages/renderer/src/MarketBuildings.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

function assertUnitFootprint(geom: THREE.BufferGeometry) {
  geom.computeBoundingBox();
  const box = geom.boundingBox!;
  expect(box.min.x).toBeGreaterThanOrEqual(-0.5 - 1e-5);
  expect(box.max.x).toBeLessThanOrEqual(0.5 + 1e-5);
  expect(box.min.z).toBeGreaterThanOrEqual(-0.5 - 1e-5);
  expect(box.max.z).toBeLessThanOrEqual(0.5 + 1e-5);
  // Visible footprint matches the unit rectangle rather than floating narrowly inside it
  expect(box.max.x - box.min.x).toBeGreaterThanOrEqual(0.98);
  expect(box.max.z - box.min.z).toBeGreaterThanOrEqual(0.98);
  // Foundation skirt extends below y=0 for sloped ground, roof reaches full height
  expect(box.min.y).toBeLessThan(0);
  expect(box.max.y).toBeGreaterThanOrEqual(0.95);
}

describe('Modular MarketBuildings (Issue #27)', () => {
  it('builds distinct Low Market Hall, Tiled Workshop, and fallback geometries within unit footprint bounds', () => {
    const hall = buildMarketHallGeometry();
    const workshop = buildTiledWorkshopGeometry();
    const fallback = buildFallbackBuildingGeometry();

    assertUnitFootprint(hall);
    assertUnitFootprint(workshop);
    assertUnitFootprint(fallback);

    // Distinct architectural meshes (not clones of the same box)
    expect(hall.attributes.position.count).not.toBe(workshop.attributes.position.count);
    expect(hall.attributes.color.count).toBe(hall.attributes.position.count);
    expect(workshop.attributes.color.count).toBe(workshop.attributes.position.count);

    hall.dispose();
    workshop.dispose();
    fallback.dispose();
  });

  it('aligns every instanced building footprint to w.terrain.blocks across Market district, Village relay, and Expanded district', () => {
    const configs = [
      { label: 'Market district', scenario: createMission('district'), expectedBlocks: 24 },
      { label: 'Village relay', scenario: createMission('district', { district: 'village' }), expectedBlocks: 24 },
      { label: 'Expanded district', scenario: createMission('district', { district: 'expanded' }), expectedBlocks: 48 },
    ];

    for (const cfg of configs) {
      const sim = new BattleSimulation(cfg.scenario);
      const digestBefore = sim.getStateDigest();
      const view = new MissionView(sim);

      expect(sim.terrain.blocks).toHaveLength(cfg.expectedBlocks);
      expect(view.buildings.count).toBe(cfg.expectedBlocks);
      expect(view.buildings.stats.drawCalls).toBeGreaterThanOrEqual(2);
      expect(view.buildings.stats.drawCalls).toBeLessThanOrEqual(7);
      expect(view.buildings.stats.externalAssetBytes).toBe(0);
      expect(view.buildings.stats.variants.market_hall).toBeGreaterThan(0);
      expect(view.buildings.stats.variants.tiled_workshop).toBeGreaterThan(0);
      const totalVariants = Object.values(view.buildings.stats.variants).reduce((a, b) => a + b, 0);
      expect(totalVariants).toBe(cfg.expectedBlocks);

      // Verify every single instanced mesh footprint matches its occupied block rectangle with zero protrusion
      let checked = 0;
      const nameToVariant: Record<string, string> = {
        'Low market halls': 'market_hall',
        'Tiled workshops': 'tiled_workshop',
        'Cloth dyers yards': 'dyers_yard',
        'Long granaries': 'long_granary',
        'Civic halls': 'civic_hall',
        'Raised loggia halls': 'loggia_hall',
        'Recessed workshops': 'recessed_workshop',
        'Bellstone bell house': 'bell_house',
        'Arcaded cloth exchange': 'cloth_exchange',
        'Terraced courier lodges': 'courier_lodge',
      };
      for (const mesh of view.buildings.instancedMeshes) {
        const variant = nameToVariant[mesh.name];
        const list = view.buildings.placements.filter((p) => p.variant === variant);
        expect(mesh.count).toBe(list.length);

        for (let i = 0; i < mesh.count; i++) {
          const bounds = measureInstanceWorldFootprint(mesh, i);
          expect(bounds.finite).toBe(true);
          const block = sim.terrain.blocks[list[i].index];

          expect(bounds.minX).toBeGreaterThanOrEqual(block.x - block.halfX - 1e-3);
          expect(bounds.maxX).toBeLessThanOrEqual(block.x + block.halfX + 1e-3);
          expect(bounds.minZ).toBeGreaterThanOrEqual(block.z - block.halfZ - 1e-3);
          expect(bounds.maxZ).toBeLessThanOrEqual(block.z + block.halfZ + 1e-3);

          // Footprint covers the full block rectangle (no shrunken island leaving unrendered collision)
          expect(bounds.maxX - bounds.minX).toBeGreaterThanOrEqual(block.halfX * 2 * 0.98);
          expect(bounds.maxZ - bounds.minZ).toBeGreaterThanOrEqual(block.halfZ * 2 * 0.98);
          checked++;
        }
      }
      expect(checked).toBe(cfg.expectedBlocks);
      expect(sim.getStateDigest()).toBe(digestBefore);
      view.dispose();
    }
  });

  it('selects identical deterministic variants across Market district and Village relay with no per-map lookup', () => {
    const market = new BattleSimulation(createMission('district'));
    const village = new BattleSimulation(createMission('district', { district: 'village' }));

    const planA = market.terrain.blocks.map((b, i) =>
      planMarketBuilding(b, i, market.terrain.getHeight(b.x, b.z)),
    );
    const planB = village.terrain.blocks.map((b, i) =>
      planMarketBuilding(b, i, village.terrain.getHeight(b.x, b.z)),
    );

    expect(planA.map((p) => [p.variant, p.rotationY, p.tint])).toEqual(
      planB.map((p) => [p.variant, p.rotationY, p.tint]),
    );

    // Rectangular pinch blocks (halfX=22, halfZ=15) always pick market_hall aligned along X (0 or PI)
    const pinchBlocks = planA.filter((p) => p.width > p.depth + 1);
    expect(pinchBlocks.length).toBe(2);
    for (const p of pinchBlocks) {
      expect(['market_hall', 'long_granary']).toContain(p.variant);
      expect(p.rotationY === 0 || Math.abs(p.rotationY - Math.PI) < 1e-6).toBe(true);
    }
  });

  it('allocates zero building meshes and zero draw calls on unrelated open-field and fortress maps', () => {
    for (const id of ['court', 'ridge', 'crossroads'] as const) {
      const sim = new BattleSimulation(createMission(id));
      const view = new MissionView(sim);
      expect(sim.terrain.blocks).toHaveLength(0);
      expect(view.buildings.count).toBe(0);
      expect(view.buildings.stats.drawCalls).toBe(0);
      expect(view.buildings.stats.triangles).toBe(0);
      expect(view.buildings.stats.externalAssetBytes).toBe(0);
      expect(view.buildings.instancedMeshes).toHaveLength(0);
      view.dispose();
    }
  });

  it('supports clean fallback mode and clean map switching / disposal without leaks', () => {
    const sim = new BattleSimulation(createMission('district'));
    const fallback = new MarketBuildings(
      sim.terrain.blocks,
      (x, z) => sim.terrain.getHeight(x, z),
      { forceFallback: true },
    );
    expect(fallback.count).toBe(24);
    expect(fallback.stats.usingFallback).toBe(true);
    expect(fallback.stats.drawCalls).toBe(1);
    fallback.dispose();
    expect(fallback.group.parent).toBeNull();

    // Simulate switching maps in sequence (district -> court -> village -> expanded)
    for (const scenario of [
      createMission('district'),
      createMission('court'),
      createMission('district', { district: 'village' }),
      createMission('district', { district: 'expanded' }),
    ]) {
      const s = new BattleSimulation(scenario);
      const v = new MissionView(s);
      expect(v.buildings.count).toBe(s.terrain.blocks.length);
      expect(v.group.children).toHaveLength(6);
      v.dispose();
      expect(v.buildings.group.parent).toBeNull();
    }
  });
});
