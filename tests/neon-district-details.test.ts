import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  buildLoggiaHallGeometry,
  buildRecessedWorkshopGeometry,
  measureInstanceWorldFootprint,
} from '../packages/renderer/src/MarketBuildings.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

describe('District Details & Neutral Material Palette (Issue #34B)', () => {
  it('builds raised loggia and recessed workshop frontage strictly within unit bounds with neutral colors', () => {
    for (const geom of [buildLoggiaHallGeometry(), buildRecessedWorkshopGeometry()]) {
      geom.computeBoundingBox();
      const box = geom.boundingBox!;
      expect(box.min.x).toBeGreaterThanOrEqual(-0.5 - 1e-5);
      expect(box.max.x).toBeLessThanOrEqual(0.5 + 1e-5);
      expect(box.min.z).toBeGreaterThanOrEqual(-0.5 - 1e-5);
      expect(box.max.z).toBeLessThanOrEqual(0.5 + 1e-5);
      expect(box.min.y).toBeLessThan(0);
      expect(box.max.y).toBeGreaterThanOrEqual(0.95);

      // Verify neutral palette (no saturated team colors on buildings)
      const col = geom.attributes.color;
      for (let i = 0; i < col.count; i++) {
        const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        expect(spread).toBeLessThan(0.35);
      }
      geom.dispose();
    }
  });

  it('populates both detail variants across expanded district in <= 7 draw calls with zero simulation drift', () => {
    const sim = new BattleSimulation(createMission('district', { district: 'expanded' }), false);
    const digest = sim.getStateDigest();
    const view = new MissionView(sim);

    expect(view.buildings.stats.variants.loggia_hall).toBeGreaterThan(0);
    expect(view.buildings.stats.variants.recessed_workshop).toBeGreaterThan(0);
    expect(view.buildings.stats.drawCalls).toBeLessThanOrEqual(7);
    for (const mesh of view.buildings.instancedMeshes) {
      for (let i = 0; i < mesh.count; i++) {
        expect(measureInstanceWorldFootprint(mesh, i).finite).toBe(true);
      }
    }
    expect(sim.getStateDigest()).toBe(digest);
    view.dispose();
  });
});
