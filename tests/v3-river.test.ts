import { it, expect } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { missionLink, readLaunch } from '../apps/web/src/missionLinks.js';
it('ships the crossing and rider overlays at both actual sizes and preserves them on shared links', async () => {
  for (const large of [false, true])
    for (const id of ['gate', 'ridge'] as const) {
      const s = createMission(id, { bridge: true, outriders: true, large }),
        parsed = validateScenario(s);
      expect(parsed.errors).toEqual([]);
      expect(s.formations.reduce((n, f) => n + f.count, 0)).toBe(
        (id === 'gate' ? 4500 : 5000) * (large ? 2 : 1),
      );
      expect(s.formations.some((f) => f.rider === 'outrider')).toBe(id === 'ridge');
      const link = new URL(await missionLink('https://example.org/', parsed.value!));
      expect(link.hash).toBe('');
      expect(link.searchParams.get(id === 'gate' ? 'bridge' : 'outriders')).toBe('1');
      expect(validateScenario(await readLaunch(link)).value).toEqual(parsed.value);
    }
});

for (const [label, lane, x] of [
  ['foot', 0, 0],
  ['riders', 1, -136.8],
  ['carts', 3, 136.8],
  ['carts', 3, 0],
] as const) {
  it(
    'moves ' +
      label +
      ' through ' +
      (x ? 'a ford' : 'the bridge') +
      ' in both directions without teleporting or losing staff',
    () => {
      const s = createMission('gate', { bridge: true }),
        vis = s.formations[2 * lane],
        opp = s.formations[1];
      Object.assign(vis, { count: 16, x, z: 73, duty: 'line', shape: 'column' });
      if (vis.platforms) vis.platforms = 1;
      Object.assign(opp, { count: 4, x: 270, z: -240, duty: 'line' });
      s.formations = [vis, opp];
      Object.assign(s.mission!, {
        x,
        z: -96,
        radius: 28,
        sustain: 300,
        orders: [
          { tick: 1, group: opp.id, order: 'hold' },
          { tick: 1, group: vis.id, order: 'join' },
          { tick: 2001, group: vis.id, order: 'return' },
        ],
      });
      expect(validateScenario(s).errors).toEqual([]);
      const w = new BattleSimulation(s, false),
        g = w.mission!.current.groups[0],
        f = w.formations[0],
        t = w.terrain,
        cart = g.crews[0];
      const a = w.kinematicsA,
        crossing = new Set<number>(),
        returning = new Set<number>(),
        far = new Set<number>();
      let clearance = Infinity,
        farTogether = 0,
        homeTogether = 0,
        peak = 0,
        minCart = Infinity,
        maxHold = 0;
      for (let i = 0; i < 3800 && w.winnerArmyId < 0; i++) {
        w.step();
        let there = 0,
          home = 0;
        for (let j = 0; j < 16; j++) {
          const xx = a[4 * j],
            z = a[4 * j + 1],
            sur = t.getSurfaceAt(xx, z);
          if (sur === SurfaceType.DEEP_WATER) throw Error('Deep water at tick ' + w.tick);
          peak = Math.max(peak, Math.hypot(xx - w.prevPose[j * 4], z - w.prevPose[j * 4 + 1]));
          if (
            Math.abs(z - t.getRiverCenterZ(xx)) < 1 &&
            sur === (x ? SurfaceType.SHALLOW_WATER : SurfaceType.BRIDGE)
          )
            (i < 2000 ? crossing : returning).add(j);
          if (z < -45) far.add(j);
          if (Math.hypot(xx - x, z + 96) < 14) there++;
          if (i > 2000 && Math.hypot(xx - x, z - 73) < 14) home++;
        }
        if (cart) {
          if (t.getSurfaceAt(cart.x, cart.z) === SurfaceType.DEEP_WATER) throw Error('Cart in deep water');
          minCart = Math.min(minCart, cart.z);
        }
        if (i < 2000) {
          clearance = Math.min(clearance, Math.hypot(f.centroidX - g.goalX, f.centroidZ - g.goalZ));
          farTogether = Math.max(farTogether, there);
        } else homeTogether = Math.max(homeTogether, home);
        maxHold = Math.max(maxHold, g.waits);
      }
      expect(peak).toBeLessThan(1);
      expect(maxHold).toBe(0);
      expect(clearance).toBeLessThan(5);
      expect([crossing.size, returning.size, far.size]).toEqual([16, 16, 16]);
      expect(farTogether).toBeGreaterThanOrEqual(12);
      expect(homeTogether).toBeGreaterThanOrEqual(12);
      if (label === 'carts') {
        expect(minCart).toBeLessThan(-80);
        expect(cart.z).toBeGreaterThan(58);
        expect(cart.active).toBe(4);
      }
    },
    15000,
  );
}
