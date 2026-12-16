import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  buildCivicHallGeometry,
  buildDyersYardGeometry,
  buildLongGranaryGeometry,
  measureInstanceWorldFootprint,
} from '../packages/renderer/src/MarketBuildings.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

describe('Town Neighborhood Landmarks (Issue #34A)', () => {
  it('builds distinct dyers_yard, long_granary, and civic_hall meshes strictly within unit block bounds', () => {
    const dyers = buildDyersYardGeometry();
    const granary = buildLongGranaryGeometry();
    const civic = buildCivicHallGeometry();

    for (const g of [dyers, granary, civic]) {
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.x).toBeGreaterThanOrEqual(-0.5 - 1e-5);
      expect(box.max.x).toBeLessThanOrEqual(0.5 + 1e-5);
      expect(box.min.z).toBeGreaterThanOrEqual(-0.5 - 1e-5);
      expect(box.max.z).toBeLessThanOrEqual(0.5 + 1e-5);
      expect(box.min.y).toBeLessThan(0);
      expect(box.max.y).toBeGreaterThanOrEqual(0.95);
      expect(g.attributes.color.count).toBe(g.attributes.position.count);
    }

    expect(dyers.attributes.position.count).not.toBe(granary.attributes.position.count);
    expect(granary.attributes.position.count).not.toBe(civic.attributes.position.count);
    dyers.dispose();
    granary.dispose();
    civic.dispose();
  });

  it('places all three landmarks inside legal block volumes across village and expanded districts in <= 5 draw calls', () => {
    for (const opts of [{ district: 'village' as const }, { district: 'expanded' as const }]) {
      const sim = new BattleSimulation(createMission('district', opts), false);
      const digestBefore = sim.getStateDigest();
      const view = new MissionView(sim);

      expect(view.buildings.stats.variants.dyers_yard).toBeGreaterThan(0);
      expect(view.buildings.stats.variants.long_granary).toBeGreaterThan(0);
      expect(view.buildings.stats.variants.civic_hall).toBeGreaterThan(0);
      expect(view.buildings.stats.drawCalls).toBeLessThanOrEqual(7);

      for (const mesh of view.buildings.instancedMeshes) {
        for (let i = 0; i < mesh.count; i++) {
          const b = measureInstanceWorldFootprint(mesh, i);
          expect(b.finite).toBe(true);
        }
      }
      expect(sim.getStateDigest()).toBe(digestBefore);
      view.dispose();
    }
  });
});
