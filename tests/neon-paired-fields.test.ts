import { describe, expect, it } from 'vitest';
import {
  pairedFields,
  profileGame,
  validateScenario,
  serializeScenario,
  parseScenarioJson,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { BattlefieldTerrain } from '@battlelab/terrain';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';

describe('Rotated mixed battlefields', () => {
  it.each(Object.keys(pairedFields))(
    'mirrors actual heights, surfaces, forests and the opening line on %s',
    async (id) => {
      const g = profileGame(id, 67100000)!;
      expect(g.terrain.layout).toBe('rotation-v1');
      for (const [i, f] of g.formations.slice(0, 10).entries()) {
        const opponent = g.formations[i + 10];
        expect(opponent.x + f.x).toBe(0);
        expect(opponent.z + f.z).toBe(0);
        expect(opponent.count).toBe(f.count);
        expect(opponent.unitType).toBe(f.unitType);
        if (opponent.name.includes('Left')) expect(opponent.x).toBeLessThan(0);
      }
      g.mission!.generals = ['balanced-v1', 'balanced-v1'];
      const restored = parseScenarioJson(serializeScenario(g)).value!;
      const url = new URL(presetLink('https://example.test/', g)!);
      expect(await readLaunch(url)).toEqual(restored);
      const w = new BattleSimulation(restored, false),
        t = w.terrain;
      // Include the grid's half-cell ties in both directions.
      let ht = 0,
        cover = 0,
        surface = 0;
      for (let x = -380; x <= 380; x += 3)
        for (let z = -380; z <= 380; z += 5) {
          ht = Math.max(ht, Math.abs(t.getHeight(x, z) - t.getHeight(-x, -z)));
          cover += Number(t.getForestCover(x, z) !== t.getForestCover(-x, -z));
          surface += Number(t.getSurfaceAt(x, z) !== t.getSurfaceAt(-x, -z));
        }
      expect(ht).toBeLessThan(1e-10);
      expect({ cover, surface }).toEqual({ cover: 0, surface: 0 });
      if (t.hasRiver) expect(t.crossings.map((c) => c.z)).toEqual([0, 0, 0]);
      if (id === 'v4_paired_valley') expect(t.trees.length).toBeGreaterThan(100);
      for (const items of [t.trees, t.rocks]) {
        expect(items.length % 2).toBe(0);
        for (let i = 0; i < items.length; i += 2) {
          expect(items[i].x + items[i + 1].x).toBe(0);
          expect(items[i].z + items[i + 1].z).toBe(0);
        }
      }
      for (let i = 0; i < 20; i++) w.step();
      const m = w.mission!.current;
      expect([m.groups[1].goalX, m.groups[11].goalX]).toEqual([0, 0]);
      const counts = m.generalDecision!.sides.map((h) => h.chain!.commanders.map((c) => c.members.length));
      expect(counts[0]).toEqual(counts[1].slice().reverse());
      const other = new BattleSimulation(g, false);
      other.resumeMission(structuredClone(w.captureSnapshot()));
      for (let i = 0; i < 101; i++) {
        w.step();
        other.step();
      }
      expect(other.getStateDigest()).toBe(w.getStateDigest());
    },
    60000,
  );
  it('keeps legacy river and flat noise and refuses unknown or incompatible layouts', () => {
    const stock = profileGame('v3_mixed_crossing')!;
    expect(stock.terrain.layout).toBeUndefined();
    expect(new BattlefieldTerrain(stock.terrain).crossings[1].z).toBeCloseTo(0.804, 2);
    const plain = profileGame('v4_paired_steppe')!;
    plain.terrain.hillHeight = 0;
    expect(new BattlefieldTerrain(plain.terrain).getHeight(80, 90)).toBe(0);
    const copy = structuredClone(plain);
    delete copy.terrain.layout;
    expect(new BattlefieldTerrain(copy.terrain).getHeight(80, 90)).not.toBe(0);
    for (const edit of [
      { layout: true },
      { layout: 'unknown' },
      { size: 'small' },
      { preset: 'hilltop_fortress' },
      { fortificationStrength: 1 },
    ])
      expect(validateScenario({ ...plain, terrain: { ...plain.terrain, ...edit } }).ok).toBe(false);
  });
});
