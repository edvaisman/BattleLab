import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type { Mesh } from 'three';
const THREE = createRequire(new URL('../packages/renderer/package.json', import.meta.url))(
  'three',
) as typeof import('three');
import { BattleSimulation } from '@battlelab/simulation-core';
import { extraGame } from '../apps/web/src/extraGames.js';
import { buildTravellingKit, outfitKeys, outfits } from '../packages/renderer/src/TravellingKits.js';
import { disposeKit } from '../packages/renderer/src/HistoricalModels.js';
import { Crowd } from '../packages/renderer/src/Crowd.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

describe('Play the installed appearance packs on live formations', () => {
  it.each(outfitKeys)('%s uses animated LODs and can change sides without changing the game', (key) => {
    const spec = outfits[key];
    const models = buildTravellingKit(key);
    expect(models).toHaveLength(3);
    const counts = models.map((model) => {
      const size = model.geometry.attributes.position.count;
      const { data, width, height } = model.motion.image;
      expect(width).toBe(size);
      expect(height).toBe(spec.riding ? 64 : 32);
      expect(Boolean(model.hair)).toBe(spec.riding);
      const row = (i: number) => (data as Uint16Array).slice(i * size * 4, (i + 1) * size * 4);
      expect(row(8)).not.toEqual(row(10));
      expect(size).toBeLessThan(512);
      const box = model.geometry.boundingBox!;
      expect(box.min.y).toBeGreaterThanOrEqual(-1e-5);
      expect(box.max.y).toBeGreaterThan(spec.riding ? 2 : 1.5);
      const texels = (model.atlas.image as { data: Uint8Array }).data;
      const tints = new Set<number>();
      const uvs = model.geometry.attributes.uv;
      for (let i = 0; i < size; i++) tints.add(texels[4 * Math.floor(uvs.getX(i) * 16) + 3]);
      expect(tints).toEqual(new Set([0, 255]));
      return size;
    });
    expect(counts[0]).toBeGreaterThan(counts[1]);
    expect(counts[1]).toBeGreaterThan(counts[2]);
    disposeKit(models);

    const s = extraGame(spec.game)!;
    const a = new BattleSimulation(s, false);
    const b = new BattleSimulation(extraGame(spec.game)!, false);
    const crowd = new Crowd(async () => []);
    crowd.setAppearanceCast(key, undefined, 0);
    crowd.load(a, true);
    const shown = () =>
      crowd.group.children.some((child) => {
        const geo = (child as Mesh).geometry;
        return geo?.attributes.position.count === counts[0] && geo.attributes.aTeamTint;
      });
    expect(shown()).toBe(true);
    for (let i = 0; i < 32; i++) {
      if (i === 8) crowd.setAppearanceCast(key, a, 1);
      if (i === 16) crowd.setAppearanceCast(key, a, -1);
      if (i === 24) crowd.setAppearanceCast('stock', a);
      if (i === 8 || i === 16) expect(shown()).toBe(true);
      a.step();
      b.step();
    }
    expect(a.getStateDigest()).toEqual(b.getStateDigest());
    crowd.dispose();
  });
});

describe('Scenery stays on real solids or behind the map edge', () => {
  it.each([
    'neon_c1_glassworks',
    'neon_c2_white_cliffs',
    'neon_c3_hill_observatory',
    'neon_c4_ochre_station',
    'neon_andean_runners_ridge',
    'neon_late_roman_couriers_junction',
    'neon_heian_festival_village',
  ])('%s loads and releases its landmark', (id) => {
    const world = new BattleSimulation(extraGame(id)!, false);
    const digest = world.getStateDigest();
    const view = new MissionView(world);
    const { art, replaced } = view.landmark!;
    const bounds = new THREE.Box3().setFromObject(art.group);
    expect(art.group.parent).toBe(view.group);
    if (world.terrain.blocks.length) {
      expect(replaced).toBeDefined();
      const b = replaced!;
      expect(bounds.max.x).toBeLessThanOrEqual(b.x + b.halfX + 1e-4);
      expect(bounds.min.x).toBeGreaterThanOrEqual(b.x - b.halfX - 1e-4);
      expect(bounds.max.z).toBeLessThanOrEqual(b.z + b.halfZ + 1e-4);
      expect(bounds.min.z).toBeGreaterThanOrEqual(b.z - b.halfZ - 1e-4);
      expect(bounds.max.y).toBeCloseTo(world.terrain.getHeight(b.x, b.z) + b.height, 3);
    } else {
      expect(bounds.max.z).toBeLessThan(-world.terrain.halfD);
    }
    view.dispose();
    expect(art.group.parent).toBeNull();
    expect(art.group.children).toHaveLength(0);
    expect(world.getStateDigest()).toBe(digest);
  });
});
