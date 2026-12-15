#!/usr/bin/env -S node --import tsx
/**
 * Standalone CLI demonstration of fortress-v3 assembly against real BattleLab
 * terrain fixtures (small, medium, large hilltop_fortress + 9-segment straight wall).
 *
 * License: MIT.
 */

import { BattlefieldTerrain } from '@battlelab/terrain';
import type { TerrainConfig } from '@battlelab/scenario-schema';
import { assembleFortress, type FortressTier } from './assemble';

const FIXTURES: Array<{ name: string; config: TerrainConfig }> = [
  {
    name: 'hilltop_small (30 segs)',
    config: { preset: 'hilltop_fortress', size: 'small', seed: 101, hillHeight: 0.65, forestDensity: 0.2, riverWidth: 0, fortificationStrength: 0.8 },
  },
  {
    name: 'hilltop_medium (30 segs)',
    config: { preset: 'hilltop_fortress', size: 'medium', seed: 202, hillHeight: 0.65, forestDensity: 0.2, riverWidth: 0, fortificationStrength: 0.8 },
  },
  {
    name: 'hilltop_large (30 segs)',
    config: { preset: 'hilltop_fortress', size: 'large', seed: 303, hillHeight: 0.65, forestDensity: 0.2, riverWidth: 0, fortificationStrength: 0.8 },
  },
  {
    name: 'straight_wall_medium (9 segs)',
    config: { preset: 'open_plains', size: 'medium', seed: 404, hillHeight: 0.2, forestDensity: 0.1, riverWidth: 0, fortificationStrength: 0.8 },
  },
];

const jsonMode = process.argv.includes('--json');
const summary: Record<string, unknown> = {};

for (const fx of FIXTURES) {
  const terrain = new BattlefieldTerrain(fx.config);
  const perTier: Record<string, unknown> = {};
  for (const tier of ['LOD0', 'LOD1', 'LOD2'] as FortressTier[]) {
    const asm = assembleFortress(terrain.fortifications, tier);
    perTier[tier] = {
      instances: asm.instances.length,
      batches: asm.estimatedInstancedBatches,
      vertices: asm.totalVertices,
      triangles: asm.totalTriangles,
      countsByModule: asm.countsByModule,
    };
  }
  // Also measure damaged + breached gate 4 & neighbor 3 on LOD0
  const mutated = terrain.fortifications.map((s) => ({ ...s }));
  if (mutated[4]) {
    mutated[4].hp = 0;
    mutated[4].breached = true;
  }
  if (mutated[3]) {
    mutated[3].hp = 0;
    mutated[3].breached = true;
  }
  if (mutated[5]) {
    mutated[5].hp = Math.round(mutated[5].maxHp * 0.45);
  }
  const breachedAsm = assembleFortress(mutated, 'LOD0');
  summary[fx.name] = {
    segments: terrain.fortifications.length,
    tiers: perTier,
    afterTwoBreachesLOD0: {
      instances: breachedAsm.instances.length,
      batches: breachedAsm.estimatedInstancedBatches,
      triangles: breachedAsm.totalTriangles,
      countsByModule: breachedAsm.countsByModule,
    },
  };
}

if (jsonMode) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  for (const [name, data] of Object.entries(summary)) {
    const d = data as {
      segments: number;
      tiers: Record<FortressTier, { instances: number; batches: number; vertices: number; triangles: number }>;
      afterTwoBreachesLOD0: { instances: number; batches: number; triangles: number };
    };
    console.log(`\n${name}:`);
    for (const tier of ['LOD0', 'LOD1', 'LOD2'] as FortressTier[]) {
      const t = d.tiers[tier];
      console.log(`  ${tier}: instances=${t.instances} batches=${t.batches} verts=${t.vertices} tris=${t.triangles}`);
    }
    const b = d.afterTwoBreachesLOD0;
    console.log(`  After breach (seg 3+4 open, seg 5 damaged) LOD0: instances=${b.instances} batches=${b.batches} tris=${b.triangles}`);
  }
}
