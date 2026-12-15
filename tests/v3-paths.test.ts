import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { FormationMovement } from '../packages/simulation-core/src/maneuver.js';
import { NavigationGrid, blockAt } from '@battlelab/terrain';
import { PATHS_PER_TICK, SEARCH_LIMIT } from '../packages/simulation-core/src/v3/paths.js';
import { drain, request, schedule } from '../packages/simulation-core/src/v3/schedule.js';

describe('bounded group path work', () => {
  it('distinguishes disconnected and exhausted searches and clears partial heap state', () => {
    const b = new Uint8Array(48 * 48);
    for (let i = 0; i < 48; i++) b[48 * i + 23] = 1;
    const grid = new NavigationGrid(48, 48, b);
    const short = { expanded: 0, limit: 11, exhausted: false },
      enough = { expanded: 0, limit: SEARCH_LIMIT, exhausted: false };
    expect(grid.trace(0, 47, short)).toEqual([]);
    expect(short.exhausted).toBe(true);
    expect(short.expanded).toBe(11);
    expect(grid.trace(0, 47, enough)).toEqual([]);
    expect(enough.exhausted).toBe(false);
    expect(grid.trace(47, 48 * 48 - 1, { ...short, limit: 100, expanded: 0, exhausted: false })).toEqual(
      Array.from({ length: 48 }, (_, i) => 47 + 48 * i),
    );
    expect(grid.trace(-1, 0)).toEqual([]);
    expect(grid.trace(0, b.length)).toEqual([]);
    const noCells = new NavigationGrid(48, 48, b.fill(1));
    const exhausted = { ...short, expanded: 0, exhausted: false };
    expect(noCells.trace(0, 1, exhausted)).toEqual([]);
    expect(exhausted).toEqual(short);
  });
  it('retains the oldest request under a burst of amendments', () => {
    const q = schedule(80),
      done: number[] = [];
    for (let i = 0; i < 80; i++) request(q, i, 1);
    for (let tick = 1; tick <= 40; tick++) {
      for (let i = tick * 2 - 2; i < 80; i++) request(q, i, tick);
      drain(q, tick, (i) => done.push(i), PATHS_PER_TICK);
    }
    expect(done).toEqual(Array.from({ length: 80 }, (_, i) => i));
    expect(q.maxPending).toBe(80);
    expect(q.peakDelay).toBe(39);
    expect(q.jobs).toHaveLength(0);
  });
  it('bounds a simultaneous 80-group order and restores the backlog and a reversal exactly', () => {
    const scene = createMission('district', { district: 'expanded' });
    scene.mission!.orders = scene.formations.map((f) => ({ tick: 1, group: f.id, order: 'join' }));
    const w = new BattleSimulation(scene, false);
    const rules = w.mission!;
    w.step();
    expect(rules.current.paths.jobs).toHaveLength(78);
    expect(rules.queue(w, 40, 'hold')).toBe(true);
    const first = w.captureSnapshot();
    const run = () => {
      while (w.tick < 45) w.step();
      const q = rules.current.paths;
      expect(q.peakExpanded).toBeLessThanOrEqual(SEARCH_LIMIT * PATHS_PER_TICK);
      expect(q.peakDelay).toBeLessThanOrEqual(39);
      expect(q.cancelled).toBe(1);
      expect(q.unreachable + q.exhausted).toBe(0);
      expect(q.jobs).toHaveLength(0);
      expect(w.formations[40].movement.trace).toEqual([]);
      for (const f of w.formations) {
        if (f.index === 40) continue;
        expect(f.movement.trace.length).toBeGreaterThan(0);
        expect(blockAt(w.terrain.blocks, f.anchorX, f.anchorZ, 1)).toBeUndefined();
      }
      return w.getStateDigest();
    };
    const after = run();
    w.restoreSnapshot(first);
    expect(run()).toBe(after);
  }, 30000);
});

it.each([
  [1, 308],
  [-1, 90],
])('avoids an unscheduled grid search when bank %i bends across the approach', (side, x) => {
  const w = new BattleSimulation(createMission('gate', { bridge: true }), false);
  const f = w.formations[0],
    t = w.terrain,
    move = new FormationMovement(w.deployment.formations, t);
  const z = t.getRiverCenterZ(x) + side * (t.riverHalfWidth + 2);
  const c = t.crossings[0];
  const route = (assigned?: number) => {
    Object.assign(f, { anchorX: x, anchorZ: z });
    f.movement.gateSide = 0;
    move.route(f, 0, -side * 110, w.formations, -1, assigned);
    return f.movement;
  };
  const probe = t.resolveObstacles.bind(t);
  let obstructed = 0;
  t.resolveObstacles = (...args) => {
    const p = probe(...args);
    if (p.hitObstacle) obstructed++;
    return p;
  };
  t.computeRouteWaypoint = () => {
    throw Error('unscheduled waypoint');
  };
  t.traceRoute = () => {
    throw Error('unscheduled route');
  };
  const m = route(c.x);
  expect(obstructed).toBe(1);
  expect(m.gateX).toBe(c.x);
  expect(m.nextX).toBe(x - 12);
  expect((m.nextZ - t.getRiverCenterZ(m.nextX)) * side).toBeGreaterThan(t.riverHalfWidth);
  expect(w.mission!.current.paths.expanded).toBe(0);
});
