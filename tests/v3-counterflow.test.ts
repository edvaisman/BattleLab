import { it, expect } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
for (const bridge of [false, true]) {
  it(
    'returns an entire front group through the ' +
      (bridge ? 'bridge' : 'gate') +
      ' while its teammates travel the other way',
    () => {
      const s = createMission('gate', { bridge }),
        visitor = s.formations.filter((f) => !f.armyId).slice(0, 4),
        other = s.formations[1];
      for (let j = 0; j < 4; j++) {
        const f = visitor[j];
        Object.assign(f, {
          unitType: 'sword_cohort',
          x: (j % 2 ? 1 : -1) * 17,
          z: j < 2 ? 48 : 108,
          duty: 'line',
          count: 24,
        });
        delete f.rider;
        delete f.platforms;
      }
      Object.assign(other, { count: 4, x: 210, z: -160, stance: 'hold', duty: 'line' });
      s.formations = [...visitor, other];
      const m = s.mission!;
      Object.assign(m, {
        seconds: 360,
        sustain: 340,
        opening: bridge ? 'contest' : 'single',
        orders: [
          { tick: 1, group: other.id, order: 'hold' },
          ...visitor.map((f) => ({ tick: 1, group: f.id, order: 'join' })),
          { tick: 1300, group: visitor[0].id, order: 'leave' },
        ],
      });

      expect(validateScenario(s).errors).toEqual([]);
      const w = new BattleSimulation(s),
        a = w.kinematicsA,
        t = w.terrain;
      let maxQ = 0,
        inside = 0,
        peak = 0,
        maxLag = 0,
        returned = 0;
      const visits = new Set<number>(),
        back = new Set<number>();
      while (w.tick < 6000 && w.winnerArmyId < 0) {
        w.step();
        const f = w.formations[0],
          g = w.mission!.current;
        maxQ = Math.max(maxQ, g.groups.filter((g) => g.preceding >= 0).length);
        if (f.isRouting && f.aliveCount) maxLag = Math.max(maxLag, f.anchorZ - f.centroidZ);
        let last = 0;
        for (let j = 0; j < 96; j++) {
          const k = j * 4,
            x = a[k],
            z = a[k + 1];
          if (
            bridge
              ? t.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER
              : t.insideFort(x, z) !== t.insideFort(w.prevPose[k], w.prevPose[k + 1]) &&
                t.barrierTime(x, z, w.prevPose[k], w.prevPose[k + 1], -0.05) !== Infinity
          )
            throw Error('Closed crossing at ' + w.tick);
          if (z < (bridge ? t.getRiverCenterZ(x) : t.fortLineZ)) {
            if (j < 24) {
              visits.add(j);
              if (w.tick === 1299) inside++;
            } else last++;
          } else if (visits.has(j) && w.tick > 1300) back.add(j);
        }
        peak = Math.max(peak, last);
        if (!f.aliveCount && peak === 72) {
          returned = w.tick;
          break;
        }
      }
      expect(inside).toBe(24);
      expect(back.size).toBe(24);
      expect(peak).toBe(72);
      expect(maxLag).toBeLessThan(12);
      if (bridge) expect(maxQ).toBeGreaterThan(0);
      expect(returned).toBeGreaterThan(1300);
      expect(w.mission!.current.score.withdrawn[0]).toBe(24);
      expect(w.formations[0].deaths).toBe(0);
      const hash = w.getStateDigest();
      w.seek(1450);
      w.seek(returned);
      expect(w.getStateDigest()).toEqual(hash);
    },
    30000,
  );
}
