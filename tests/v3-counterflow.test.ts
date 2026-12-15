import { it, expect } from 'vitest';
import { createMission, createComparison, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { FormationMovement } from '../packages/simulation-core/src/maneuver.js';
import { Passing } from '../packages/simulation-core/src/v3/passing.js';
import { counterflow, crowded } from '../packages/simulation-core/src/v3/traffic.js';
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

it('credits the near returnee before the far one even when the average is half a board away', () => {
  const s = createMission('gate'),
    away = s.formations[0],
    opp = s.formations[1];
  Object.assign(away, { count: 2, x: 0, z: 90, duty: 'line', unitType: 'heavy_infantry', shape: 'line' });
  Object.assign(opp, { count: 24, x: 0, z: -94, duty: 'line', stance: 'hold', shape: 'column' });
  s.formations = [away, opp];
  Object.assign(s.mission!, {
    opening: 'single',
    orders: [
      { group: away.id, tick: 1, order: 'leave' },
      { group: opp.id, tick: 1, order: 'hold' },
    ],
  });
  const w = new BattleSimulation(s, false),
    f = w.formations[0],
    m = w.mission!.current,
    t = w.terrain,
    a = w.kinematicsA;
  w.step();
  const front = t.halfD - 24;
  Object.assign(f, { anchorX: 0, anchorZ: front });
  Object.assign(f.movement, { gateHalf: 8, gateX: 0, gateZ: t.fortLineZ, gateSide: 0, gateDepth: 7 });
  a[0] = 0;
  a[1] = front;
  a[4] = 0;
  a[5] = -94;

  const snap = w.captureSnapshot();
  while (w.tick < 180 && w.winnerArmyId < 0) w.step();
  expect(a[5]).toBeLessThan(t.fortLineZ);
  expect(a[1]).toBeGreaterThan(t.halfD - 22);
  expect(m.score.withdrawn[0]).toBe(1);
  expect(m.score.present[0]).toBe(1);
  expect(f.aliveCount).toBe(1);
  while (w.tick < 4000 && w.winnerArmyId < 0) w.step();
  expect(m.score.withdrawn[0]).toBe(2);
  expect(m.score.present[0]).toBe(0);
  const digest = w.getStateDigest();
  w.resumeMission(snap);
  while (w.tick < 4000 && w.winnerArmyId < 0) w.step();
  expect(w.getStateDigest()).toBe(digest);
});

it('requires all four sides, local opposing people and an unobstructed crowd before explaining an exit delay', () => {
  const s = createMission('gate'),
    lone = s.formations[0],
    friend = s.formations[2],
    other = s.formations[1];
  Object.assign(lone, { count: 1, x: 0, z: 90, duty: 'line', unitType: 'heavy_infantry', shape: 'line' });
  Object.assign(friend, { count: 1, x: 60, z: 90, duty: 'line', unitType: 'heavy_infantry', shape: 'line' });
  Object.assign(other, { count: 4, x: 0, z: -94, duty: 'line', shape: 'line' });
  s.formations = [lone, friend, other];
  s.mission!.opening = 'sealed';
  s.mission!.orders = [{ group: lone.id, tick: 1, order: 'leave' }];
  const w = new BattleSimulation(s, false),
    a = w.kinematicsA;
  w.step();
  const z = w.terrain.fortLineZ + 3.7;
  const place = (idx: number, x: number, y: number) => {
    a[idx * 4] = x;
    a[idx * 4 + 1] = y;
  };
  place(0, 0, z);
  place(1, 0, z - 1);
  place(2, 0, z + 1);
  place(3, 1, z);
  place(4, -1, z);
  const check = () => {
    w.grid.rebuild(a, w.identityPacked, w.agentCount);
    return crowded(w, w.formations[0]);
  };
  place(5, 0, z - 3.9);
  expect(w.terrain.barrierTime(0, z, 0, z - 3.9)).toBeLessThan(1);
  expect(check()).toBe(0);
  place(5, 0, z - 1);
  expect(check()).toBe(1);
  expect(w.mission!.current.score.withdrawn[0]).toBe(0);
});

it('leaves a temporary path from the returning wing to the common exit, honoring manual holds', () => {
  const s = createComparison('gate', 'traffic');
  const selected = s.mission!.orders.find((o) => o.order === 'leave')!;
  s.mission!.orders = [{ ...selected, tick: 1 }];
  const w = new BattleSimulation(s, false);
  w.step();
  const f = w.formations.find((f) => f.id === selected.group)!;
  const side = Math.sign(w.mission!.current.groups[f.index].homeX);
  const neighbor = w.formations.find((g) => g.armyId === f.armyId && g !== f)!;
  const wall = w.terrain.fortifications[4],
    center = wall.centerX,
    line = w.terrain.fortLineZ;
  const state = w.mission!.current,
    order = state.groups[f.index],
    waiting = state.groups[neighbor.index];
  expect(order.lock).toBe('leave');
  expect(f.isRouting).toBe(true);
  expect(wall.breached).toBe(true);
  const move = new FormationMovement(w.deployment.formations, w.terrain, true);
  const a = w.kinematicsA,
    i = f.startAgentIdx,
    j = neighbor.startAgentIdx;
  Object.assign(f.movement, {
    gateX: center + side * 14,
    gateZ: line,
    gateHalf: 14,
    gateSide: -1,
    goalZ: 360,
  });
  for (let m = i; m < i + f.initialCount; m++) {
    a[m * 4] = center + side * 4;
    a[m * 4 + 1] = line + 42;
  }
  a[i * 4] = center + side * 21;
  a[i * 4 + 1] = line - 25;
  for (const k of [j, j + 1, j + 2]) {
    a[k * 4] = center + (k === j + 2 ? -side : side) * 20;
    a[k * 4 + 1] = line - (k === j + 1 ? 26 : 24);
  }
  const read = () => {
    const out = new Passing(w.agentCount);
    counterflow(w, move, out);
    return out;
  };
  const before = w.getStateDigest();
  const priority = read();
  expect(w.getStateDigest()).toBe(before);
  expect(Math.abs(priority.x[i] - center)).toBeLessThan(10);
  expect(priority.z[i]).toBeCloseTo(line - 25);
  expect(priority.z[j]).toBeGreaterThan(line - 20);
  expect(priority.z[j]).toBeLessThan(line);
  expect(priority.z[j + 1]).toBeLessThan(line - 30);
  order.lock = null;
  const regular = read();
  expect(regular.z[i]).toBeGreaterThan(priority.z[i]);
  expect(regular.z[j + 2]).toEqual(priority.z[j + 2]);
  order.lock = 'leave';
  waiting.lock = 'hold';
  expect(read().z[j]).toBe(regular.z[j]);
  waiting.lock = null;
  a[4 * i] = center + side * 4;
  expect(read().z[j]).toBe(regular.z[j]);
  wall.breached = false;
  expect(read().gap[i]).toBe(0);
});
