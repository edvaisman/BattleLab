import { createHash } from 'node:crypto';
import { getPresetById, UNIT_CATALOG } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { flat, place } from './symmetry.js';
import { median } from './statistics.js';

// Fixed slots in tenths of a game unit. The same array goes to both engines.
export const counts = [100, 400, 2500, 10000];
export const paradeSeed = 44011;
export type Point = [number, number];
export function layout(count: number) {
  if (!counts.includes(count)) throw Error('Unknown group count');
  const width = Math.sqrt(count),
    columns = count === 10000 ? 25 : 10,
    rows = 5,
    pitch = 28;
  const points: Point[] = [];
  const groups = [];
  for (let r = 0; r < width; r += rows)
    for (let c = 0; c < width; c += columns) {
      const x0 = ((2 * c - width + 1) * pitch) / 2;
      const z0 = ((2 * r - width + 1) * pitch) / 2 + 160;
      groups.push({
        start: points.length,
        count: columns * rows,
        x: x0 + ((columns - 1) * pitch) / 2,
        z: z0 + ((rows - 1) * pitch) / 2,
        side: (r < width / 2 ? 0 : 1) as 0 | 1,
      });
      for (let i = 0; i < rows; i++)
        for (let j = 0; j < columns; j++) points.push([x0 + j * pitch, z0 + i * pitch]);
    }
  return { count, columns, rows, pitch, groups, points };
}

export function paradeSimulation(count: number) {
  const plan = layout(count);
  const s = getPresetById('hilltop_siege')!;
  s.seed = paradeSeed;
  s.terrain = {
    ...s.terrain,
    preset: 'open_plains',
    forestDensity: 0,
    hillHeight: 0,
    fortificationStrength: 0,
    size: 'small',
  };
  s.formations = plan.groups.map((g, index) => ({
    id: 'group' + index,
    name: 'Group ' + index,
    armyId: g.side,
    count: g.count,
    x: g.x / 10,
    z: g.z / 10,
    unitType: 'light_infantry',
    tempo: 4 / UNIT_CATALOG.light_infantry.speed,
    shape: 'line',
    stance: 'hold',
    facing: Math.PI,
  }));
  const sim = new BattleSimulation(s, false);
  flat(sim);
  sim['movement'].plan = () => {};
  sim.grid.findNearestEnemy = () => -1;
  for (const f of sim.formations) {
    const g = plan.groups[f.index];
    if (f.startAgentIdx !== g.start || g.side !== f.armyId) throw Error('Unexpected group order');
    f.anchorX = f.centroidX = g.x / 10;
    f.anchorZ = f.centroidZ = g.z / 10;
    f.cols = f.colsEff = plan.columns;
    f.width = (plan.columns * plan.pitch) / 10;
    f.depth = (plan.rows * plan.pitch) / 10;
    for (let j = 0; j < g.count; j++) {
      const i = j + g.start,
        [x, z] = plan.points[i];
      f.slotLocalX[j] = (g.x - x) / 10;
      f.slotLocalZ[j] = (g.z - z) / 10;
      place(sim, i, x / 10, z / 10);
    }
  }
  sim.grid.rebuild(sim.kinematicsA, sim.identityPacked, sim.agentCount);
  return sim;
}

function points(sim: BattleSimulation): Point[] {
  return Array.from({ length: sim.agentCount }, (_, i) => [
    Math.round(sim.kinematicsA[4 * i] * 10),
    Math.round(sim.kinematicsA[4 * i + 1] * 10),
  ]);
}
export function runBrowserParade(count: number) {
  const sim = paradeSimulation(count);
  const initial = points(sim);
  const start = performance.now();
  for (const f of sim.formations) {
    const m = f.movement;
    m.goalX = m.nextX = f.anchorX;
    m.goalZ = m.nextZ = f.anchorZ - 32;
    m.phase = 'advance';
    m.speed = 4;
  }
  for (let i = 0; i < 240; i++) sim.step(undefined, false);
  const ms = performance.now() - start;
  if (
    sim.winnerArmyId !== -1 ||
    sim.recentEvents.length ||
    sim.tick !== 240 ||
    sim.projCount ||
    sim.formations.some((f) => f.aliveCount !== f.initialCount || f.isRouting || f.engagedCount > 0)
  )
    throw Error('Other rules intervened');
  return { initial, final: points(sim), ms };
}

export function nativeParade(log: string, count: number) {
  const initial: Point[] = [],
    final: Point[] = [];
  let start = -1,
    stop = -1,
    done = false;
  for (const line of log.split('\n')) {
    const marker = /^\[t=(\d+):(\d+):([\d.]+)\]\[f=([\d-]+)\] BLP (.+)$/.exec(line);
    if (!marker) continue;
    const time = (+marker[1] * 3600 + +marker[2] * 60 + +marker[3]) * 1000;
    const frame = +marker[4];
    const [name, value, ...rest] = marker[5].trimEnd().split(' ');
    if (done) throw Error('Duplicate parade results');
    if (name === 'BEGIN' && start < 0 && initial.length === count && frame === 0 && Number(value) === count)
      start = time;
    else if (name === 'END' && start >= 0 && stop < 0 && frame === 360 && Number(value) === count)
      stop = time;
    else if (
      name === 'DONE' &&
      stop >= 0 &&
      final.length === count &&
      frame === 360 &&
      Number(value) === count
    )
      done = true;
    else if (
      (name === 'P0' && frame === 0 && start === -1) ||
      (name === 'P1' && frame === 360 && stop >= 0)
    ) {
      const target = name === 'P0' ? initial : final;
      if (!rest.length || target.length !== Number(value)) throw Error('Out of order pose');
      for (const pair of rest) {
        if (!/^-?\d+,-?\d+$/.test(pair)) throw Error('Invalid native pose');
        const [x, z] = pair.split(',').map(Number);
        target.push([x, z]);
      }
    } else throw Error('Unexpected parade packet ' + marker[5].slice(0, 100));
  }
  if (!done || !(stop > start)) throw Error('Missing parade clock or counts');
  return { initial, final, ms: stop - start };
}
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function evaluate(count: number, result: ReturnType<typeof runBrowserParade>) {
  const { initial, final, ms } = result;
  const { points, groups } = layout(count);
  if (initial.length !== count || final.length !== count || digest(points) !== digest(initial) || !(ms > 0))
    throw Error('Mismatched starting coordinates or population');
  const distance = final
    .map(([x, z], i) => {
      if (!Number.isInteger(x) || !Number.isInteger(z) || Math.abs(x) > 1920 || Math.abs(z) > 1920)
        throw Error('Invalid endpoint');
      return Math.hypot(x - initial[i][0], z - initial[i][1] + 320) / 10;
    })
    .sort((a, b) => a - b);
  const forward = final.map(([, z], i) => (initial[i][1] - z) / 10);
  return {
    count,
    groups: groups.length,
    initial: digest(initial),
    final: digest(final),
    ms: Math.round(ms * 1e3) / 1e3,
    alive: final.length,
    withinOne: distance.filter((d) => d <= 1).length,
    withinThree: distance.filter((d) => d <= 3).length,
    stationary: forward.filter((d) => d < 1).length,
    forward: median(forward)!,
    error: median(distance)!,
    p95: distance[Math.ceil(0.95 * count) - 1],
    max: distance.at(-1)!,
  };
}
export type Translation = ReturnType<typeof evaluate>;
