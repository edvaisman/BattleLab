import { getPresetById, UNIT_CATALOG } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { followCorridor } from '../../packages/simulation-core/src/corridor.js';
import { paradeSeed, type Point } from './parade.js';
import { place } from './symmetry.js';

export const passageSizes = [400, 2500, 10000];
export type Face = 'timed' | 'open' | 'sealed';
export const duration = 200;
export const delta = 1330;
export const gateAt = 12,
  secondAt = 43;
export const walls = [-266, -206, -148, -88, -30, 30, 88, 148, 206, 266];

export function passageLayout(count: number, face: Face) {
  if (!passageSizes.includes(count) || !['timed', 'open', 'sealed'].includes(face))
    throw Error('Invalid passage layout');
  const columns = count === 10000 ? 25 : 10,
    rows = 5,
    pitch = 24;
  const across = count === 400 ? 4 : count === 2500 ? 5 : 8;
  const depth = count === 400 ? 1 : 5;
  const points: Point[] = [],
    groups = [];
  for (const side of [0, 1] as const) {
    for (let r = 0; r < depth; r++)
      for (let c = 0; c < across; c++) {
        const x = Math.round(((2 * c) / (across - 1) - 1) * 2150);
        const z = (side === 0 ? -80 : -2350) + r * rows * pitch + ((rows - 1) * pitch) / 2;
        groups.push({ side, start: points.length, count: rows * columns, x, z });
        for (let i = 0; i < rows; i++)
          for (let j = 0; j < columns; j++)
            points.push([x + ((2 * j - columns + 1) * pitch) / 2, z + ((2 * i - rows + 1) * pitch) / 2]);
      }
  }
  if (points.length !== count) throw Error('Wrong number of movers');
  return { count, face, delta, gateAt, secondAt, duration, columns, rows, pitch, points, groups, walls };
}

export function passageGame(count: number, face: Face) {
  const plan = passageLayout(count, face);
  const s = getPresetById('siege_10k')!;
  s.seed = paradeSeed;
  s.terrain = { ...s.terrain, forestDensity: 0, hillHeight: 0 };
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
  const t = sim.terrain;
  if (t.trees.length || t.hasRiver || t.fortifications.length !== 30 || t.enclosure?.halfSpan !== 266)
    throw Error('Unexpected obstacles');
  t.enclosure.rearZ = -262;
  t.rocks.length = 0;
  t.heights.fill(10);
  t.surfaces.fill(SurfaceType.GRASS);
  for (const w of t.fortifications) {
    if (w.id < 18) {
      const j = w.id % 9;
      w.x0 = walls[j];
      w.x1 = walls[j + 1];
      w.z0 = w.z1 = w.id < 9 ? -18 : -262;
    } else {
      w.z0 = -260 + (w.id % 6) * 40;
      w.z1 = w.z0 + 40;
    }
    w.centerX = (w.x0 + w.x1) / 2;
    w.centerZ = (w.z0 + w.z1) / 2;
    w.baseY = 10;
    w.thickness = 4;
    w.length = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
    if (face === 'open' && w.id < 9) t.damageFortification(w.id, w.hp);
  }
  sim['movement'].plan = () => {};
  sim.grid.findNearestEnemy = () => -1;
  for (const f of sim.formations) {
    const g = plan.groups[f.index];
    if (g.start !== f.startAgentIdx || f.armyId !== g.side) throw Error('Unexpected deployment order');
    f.anchorX = f.centroidX = g.x / 10;
    f.anchorZ = f.centroidZ = g.z / 10;
    f.cols = f.colsEff = plan.columns;
    f.width = (plan.columns * plan.pitch) / 10;
    f.depth = (plan.rows * plan.pitch) / 10;
    for (let j = 0; j < g.count; j++) {
      const i = g.start + j,
        [x, z] = plan.points[i];
      f.slotLocalX[j] = (g.x - x) / 10;
      f.slotLocalZ[j] = (g.z - z) / 10;
      place(sim, i, x / 10, z / 10);
    }
  }
  sim.grid.rebuild(sim.kinematicsA, sim.identityPacked, sim.agentCount);
  return { plan, sim };
}

export interface PassageFrame {
  seconds: number;
  positions: Point[];
  idleDecision?: number;
}
export function* passageBrowser(
  count: number,
  face: Face,
  monitor?: (tick: number, positions: Float32Array) => void,
  route: 'corridor' | 'front' = 'corridor',
): Generator<PassageFrame> {
  const { plan, sim } = passageGame(count, face);
  // The front router counts non-holding groups to decide whether the
  // formation is alone. Keep the stationary half on its original order.
  if (route === 'front') for (const f of sim.formations) if (f.armyId === 0) f.stance = 'advance';
  while (true) {
    monitor?.(sim.tick, sim.kinematicsA);
    if (sim.tick % 20 === 0) {
      // The movement exercise always samples for 200 s. Once everyone stops,
      // the unmodified simulation may emit an idle draw. Keep the marker and
      // continue stepping. No score from this fixture enters the balance test.
      let idleDecision: number | undefined;
      if (sim.recentEvents.length)
        for (const e of sim.consumeEvents()) {
          if (e.type !== 'victory' || sim.winnerArmyId !== 2 || !e.message.startsWith('Stalemate.'))
            throw Error('Unexpected event at ' + sim.tick + ': ' + e.message);
          idleDecision = e.tick / 20;
        }
      if (
        (sim.winnerArmyId !== -1 && sim.winnerArmyId !== 2) ||
        sim.projCount ||
        sim.formations.some((f) => f.aliveCount !== f.initialCount || f.isRouting || f.engagedCount)
      )
        throw Error('A different rule intervened');
      const n = sim.tick === 0 ? count : count / 2;
      const positions: Point[] = Array.from({ length: n }, (_, i) => [
        Math.round(sim.kinematicsA[4 * i] * 10),
        Math.round(sim.kinematicsA[4 * i + 1] * 10),
      ]);
      yield { seconds: sim.tick / 20, positions, idleDecision };
      if (sim.tick === duration * 20) break;
      if (face === 'timed' && (sim.tick === gateAt * 20 || sim.tick === secondAt * 20)) {
        const w = sim.terrain.fortifications[sim.tick === gateAt * 20 ? 4 : 5];
        sim.terrain.damageFortification(w.id, w.hp);
      }
    }
    if (sim.tick >= gateAt * 20)
      for (const f of sim.formations) {
        if (f.armyId !== 0) continue;
        const m = f.movement,
          g = plan.groups[f.index],
          x = g.x / 10,
          z = (g.z - delta) / 10;
        m.goalX = x;
        m.goalZ = z;
        if (Math.hypot(x - f.anchorX, z - f.anchorZ) < 2.2) {
          m.trace = [];
          m.nextX = x;
          m.nextZ = z;
          m.desiredBreadth = 1;
          f.targetFacing = Math.PI;
        } else {
          m.phase = 'advance';
          if (route === 'front') {
            m.desiredBreadth = 1;
            sim['movement']['route'](f, x, z, sim.formations);
            if (m.gateSide) m.phase = 'crossing';
          } else followCorridor(sim.terrain, f, x, z, sim.tick);
          const dx = m.nextX - f.anchorX,
            dz = m.nextZ - f.anchorZ;
          if (Math.hypot(dx, dz) > 0.1) f.targetFacing = Math.atan2(dx, dz);
        }
        m.speed = Math.hypot(m.nextX - f.anchorX, m.nextZ - f.anchorZ) > 0.1 ? 4 : 0;
      }
    sim.step(undefined, false);
  }
}

// Native BLC packets use integer tenths and in-order stable handles.
export function* passageNative(count: number, face: Face, log: string): Generator<PassageFrame> {
  let seconds = 0,
    positions: Point[] = [],
    started = false,
    done = false;
  for (const line of log.split('\n')) {
    const packet = /\[f=([\d-]+)\] BLC (.+)$/.exec(line);
    if (!packet) continue;
    const frame = Number(packet[1]),
      [tag, t, k, ...pairs] = packet[2].split(' ');
    if (done) throw Error('Extra native frame');
    if (!started) {
      if (tag !== 'START' || Number(t) !== count || k !== face || +pairs[0] !== (face === 'open' ? 21 : 30))
        throw Error('Unexpected native setup');
      started = true;
      continue;
    }
    if (tag === 'DONE' && frame === duration * 30 && +t === count && seconds === duration + 1) {
      done = true;
      continue;
    }
    if (tag !== 'P' || Number(t) !== seconds || frame !== 30 * seconds || +k !== positions.length)
      throw Error('Incorrect frame sequence');
    for (const pair of pairs) {
      if (!/^-?\d+,-?\d+$/.test(pair)) throw Error('Malformed passage coordinates');
      const [x, z] = pair.split(',').map(Number);
      positions.push([x, z]);
    }
    if (positions.length === (seconds === 0 ? count : count / 2)) {
      yield { seconds, positions };
      positions = [];
      seconds++;
    }
  }
  if (!done) throw Error('Missing native exercise');
}
