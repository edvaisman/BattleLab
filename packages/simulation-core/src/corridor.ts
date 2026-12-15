import type { BattlefieldTerrain } from '@battlelab/terrain';
import type { FormationRuntimeState as Group } from './types.js';
import type { Movement } from './maneuver.js';

const cellX = (t: BattlefieldTerrain, cell: number) => (cell % t.cols) * t.cellSize - t.halfW;
const cellZ = (t: BattlefieldTerrain, cell: number) => Math.floor(cell / t.cols) * t.cellSize - t.halfD;

// A river and a wall can intersect, leaving an S-bend between a ford
// and a wall end. Picking the two passages independently can lead to
// a dead end. Share one grid path and one cursor across the whole group.
export function passageMask(t: BattlefieldTerrain) {
  let mask = 0;
  for (const g of t.fortifications) if (g.breached) mask |= 1 << g.id;
  return mask;
}

export function installTrace(f: Group, path: number[], x: number, z: number, tick: number, mask: number) {
  const m = f.movement;
  m.trace = path;
  m.traceIndex = 0;
  m.traceX = x;
  m.traceZ = z;
  m.traceTick = tick;
  m.breaches = mask;
}

export function followCorridor(
  t: BattlefieldTerrain,
  f: Group,
  x: number,
  z: number,
  tick: number,
  enqueue?: () => void,
) {
  const m = f.movement;
  const mask = passageMask(t);
  const fresh = m.traceTick < 0 || m.breaches !== mask;
  const shifted = Math.hypot(m.traceX - x, m.traceZ - z) > 15;
  if (fresh || ((shifted || (enqueue && !m.trace.length)) && tick - m.traceTick >= 80)) {
    if (enqueue) {
      enqueue();
      m.trace = [];
      m.nextX = f.anchorX;
      m.nextZ = f.anchorZ;
      if (!f.isRouting) m.phase = 'waiting';
      return;
    }
    installTrace(f, t.traceRoute(f.anchorX, f.anchorZ, x, z), x, z, tick, mask);
  }
  const path = m.trace;
  if (!path.length) {
    m.nextX = f.anchorX;
    m.nextZ = f.anchorZ;
    if (!f.isRouting) m.phase = 'blocked';
    return;
  }
  while (m.traceIndex < path.length) {
    const cell = path[m.traceIndex];
    if (Math.hypot(cellX(t, cell) - f.anchorX, cellZ(t, cell) - f.anchorZ) > 0.85) break;
    m.traceIndex++;
  }
  if (m.traceIndex >= path.length) {
    m.trace = [];
    if (!enqueue || shifted) m.traceTick = -1;
    else if (Math.hypot(x - f.anchorX, z - f.anchorZ) > 3) {
      // A goal snapped from inside a solid block ends on its reachable side.
      m.nextX = f.anchorX;
      m.nextZ = f.anchorZ;
      if (!f.isRouting) m.phase = 'blocked';
    }
    return;
  }
  const next = path[m.traceIndex];
  m.nextX = cellX(t, next);
  m.nextZ = cellZ(t, next);
  let room = Infinity;
  for (let i = m.traceIndex; i < Math.min(path.length, m.traceIndex + 10); i++)
    room = Math.min(room, t.routeClearance(path[i]));
  m.desiredBreadth = Math.min(1, Math.max(0.5, (2 * room) / (f.width * m.scale)));
  if (m.desiredBreadth < 1 && !f.isRouting && m.phase !== 'contact') m.phase = 'crossing';
}

// Sample the same path at a rank's longitudinal offset. At a bend
// the rear continues along its own segment instead of cutting the corner.
export function corridorSlot(
  t: BattlefieldTerrain,
  m: Movement,
  x: number,
  z: number,
  side: number,
  forward: number,
  point: { x: number; z: number },
) {
  const path = m.trace;
  const last = path.length - 1;
  const desired = Math.max(0, Math.min(last, m.traceIndex + Math.round(forward / t.cellSize)));
  const center = path[desired];
  const cx = cellX(t, center),
    cz = cellZ(t, center);
  const room = t.routeClearance(center);
  if (room > Math.hypot(side, forward) + 5 && Math.hypot(x - cx, z - cz) < room) return;
  let i = desired;
  if (Math.hypot(x - cx, z - cz) > 7) {
    // Recover the nearest segment if a member is behind the bend.
    let best = Infinity;
    for (let j = Math.max(0, desired - 36); j <= Math.min(last, desired + 12); j++) {
      const d = (cellX(t, path[j]) - x) ** 2 + (cellZ(t, path[j]) - z) ** 2;
      if (d < best) {
        best = d;
        i = j;
      }
    }
    i += Math.max(-2, Math.min(2, desired - i));
  }
  const cell = path[i],
    a = path[Math.max(0, i - 2)],
    b = path[Math.min(last, i + 2)];
  const dx = cellX(t, b) - cellX(t, a),
    dz = cellZ(t, b) - cellZ(t, a);
  const span = t.routeClearance(cell) * 0.8;
  const offset = Math.max(-span, Math.min(span, side)) / Math.max(1, Math.hypot(dx, dz));
  point.x = cellX(t, cell) + dz * offset;
  point.z = cellZ(t, cell) - dx * offset;
}
