import { distance2, passageDistance } from './v3/numeric.js';
import { FORMATION_TEMPLATES, UNIT_CATALOG, type FormationPlacement } from '@battlelab/scenario-schema';
import { SurfaceType, type BattlefieldTerrain } from '@battlelab/terrain';
import type { FormationRuntimeState as Group } from './types.js';
import { followCorridor, corridorSlot } from './corridor.js';
import { normalizeAngle, stepAngleToward } from './formationMath.js';

export type MovementPhase =
  | 'ready'
  | 'advance'
  | 'wide'
  | 'crossing'
  | 'contact'
  | 'hold'
  | 'waiting'
  | 'regroup'
  | 'skirmish'
  | 'fallback'
  | 'withdrawn'
  | 'defeated'
  | 'gate'
  | 'guard'
  | 'blocked';

// Values, never references to groups. Snapshots and Worker messages get
// independent copies. The route is a stable passage shared by the entire group.
export function movementState(f: FormationPlacement) {
  return {
    phase: 'ready' as MovementPhase,
    targetSince: 0,
    speed: 0,
    lastContact: 0,
    closure: 0,
    progressX: f.x,
    progressZ: f.z,
    progressTick: 0,
    trace: [] as number[],
    traceIndex: 0,
    traceX: 0,
    traceZ: 0,
    traceTick: -1,
    goalX: f.x,
    goalZ: f.z,
    nextX: f.x,
    nextZ: f.z,
    stageX: f.x,
    stageZ: f.z,
    stageTick: -1,
    gateX: 0,
    gateZ: 0,
    gateHalf: 0,
    gateDepth: 0,
    gateSide: 0,
    breaches: 0,
    scale: 1,
    breadth: 1,
    desiredBreadth: 1,
    mismatch: 0,
    routedAt: -1,
    rallies: 0,
    regroupUntil: 0,
    withdrawn: 0,
    centerX: 0,
    centerZ: 0,
    nextCenterX: 0,
    nextCenterZ: 0,
    ammo: 0,
  };
}
export type Movement = ReturnType<typeof movementState> & { blend?: number };
export const copyMovement = (m: Movement): Movement => ({ ...m, trace: m.trace.slice() });
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));
const gap = (a: Group, b: Group) => Math.hypot(a.centroidX - b.centroidX, a.centroidZ - b.centroidZ);
const standing = (f: Group | undefined) => !!f && f.aliveCount > 0 && !f.isRouting && !f.isShattered;
const extent = (f: Group) => Math.hypot(f.width, f.depth) * 0.5 * f.movement.scale;

// The closed-gate approach and open passage use the same lane geometry.
export const SPLIT_HALF = 25;
export const GATE_DEPTH = 7;
export function entryBreadth(f: Group) {
  const m = f.movement;
  return clamp((m.gateHalf * 2) / Math.max(1, f.width * m.scale), 0.5, 1);
}

// Preserve files through a bend. Squeezing the whole footprint continuously
// avoids changing the row of every soldier whenever the path width changes.
export function localScaleX(m: Movement) {
  return m.scale * m.breadth;
}
export function localScaleZ(m: Movement) {
  return m.scale * (1 + 0.55 * (1 - m.breadth));
}

interface SidePlan {
  x: number;
  z: number;
  dx: number;
  dz: number;
}
function sidePlans(places: FormationPlacement[]) {
  const sides: SidePlan[] = [];
  for (const army of [0, 1]) {
    let x = 0,
      z = 0,
      n = 0;
    for (const f of places)
      if (f.armyId === army) {
        x += f.x * f.count;
        z += f.z * f.count;
        n += f.count;
      }
    sides.push({ x: x / n, z: z / n, dx: 0, dz: 0 });
  }
  for (let army = 0; army < 2; army++) {
    const a = sides[army],
      b = sides[army ^ 1];
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    a.dx = distance > 1 ? (b.x - a.x) / distance : 0;
    a.dz = distance > 1 ? (b.z - a.z) / distance : army === 0 ? -1 : 1;
  }
  return sides;
}

export class FormationMovement {
  private readonly sides: SidePlan[];
  private readonly assigned: Int32Array;
  private readonly targets: Int32Array;
  private readonly outer: Float64Array;
  private lanesReady = false;

  constructor(
    private readonly places: FormationPlacement[],
    private readonly terrain: BattlefieldTerrain,
    private readonly mission = false,
  ) {
    this.sides = sidePlans(places);
    this.assigned = new Int32Array(places.length);
    this.targets = new Int32Array(places.length);
    this.outer = new Float64Array(places.length);
  }

  // Keep enough space for the rotated body, including the rear of a wedge.
  // Shortening a destination never teleports an existing agent or its anchor.
  private limit(f: Group, x: number, z: number) {
    const t = this.terrain;
    const pad = Math.max(14, Math.min(Math.min(t.halfW, t.halfD) * 0.55, extent(f) + 14));
    return { x: clamp(x, pad - t.halfW, t.halfW - pad), z: clamp(z, pad - t.halfD, t.halfD - pad) };
  }

  private bank(x: number) {
    return this.terrain.hasRiver ? this.terrain.getRiverCenterZ(x) : this.terrain.fortLineZ;
  }

  private choose(f: Group, groups: Group[], tick: number) {
    if (!standing(f)) return -1;
    const current = groups[f.targetFormationIdx],
      valid = standing(current);
    const old = valid ? gap(f, current) : Infinity;
    const side = this.sides[f.armyId];
    const role = UNIT_CATALOG[f.unitType].role;
    const locked = valid && tick - f.movement.targetSince < 120;
    let chosen = -1,
      cost = Infinity;
    for (const other of groups) {
      if (other.armyId === f.armyId || !standing(other)) continue;
      const d = gap(f, other);
      // Keep a committed objective unless a new group makes local contact.
      if (locked && other !== current && (d > extent(f) + extent(other) + 6 || d + 16 > old)) continue;
      const dx = other.centroidX - f.centroidX,
        dz = other.centroidZ - f.centroidZ;
      const lateral = Math.abs(dx * side.dz - dz * side.dx);
      const load = Math.max(0, this.assigned[other.index] - (current === other ? 1 : 0));
      // At a gate many groups have the same limited choices. A surge
      // in queued allies shouldn't flip the whole line to another target.
      const crowded = this.terrain.enclosure ? Math.min(18, load * 6) : Math.min(42, load * 12);
      const hold = current === other ? Math.min(42, 12 + d * 0.13) + (f.engagedCount > 0 ? 10 : 0) : 0;
      let score = d + Math.min(36, lateral * 0.32) + crowded - hold;
      if (role === 'siege') score -= Math.min(45, other.aliveCount * 0.08);
      if (role === 'cavalry' && UNIT_CATALOG[other.unitType].role === 'ranged') score -= 12;
      if (score < cost) {
        cost = score;
        chosen = other.index;
      }
    }
    return chosen;
  }

  // Along an open wall end there is room to walk abreast. Keep the
  // original order across each row instead of sending all rows to one point.
  private arrangeLanes(groups: Group[]) {
    for (const f of groups) {
      const p = this.places[f.index];
      for (const other of groups) {
        const q = this.places[other.index];
        if (other.armyId !== f.armyId || Math.sign(p.x) !== Math.sign(q.x)) continue;
        if (Math.abs(p.z - q.z) > Math.max(15, (f.depth + other.depth) * 0.38)) continue;
        if (Math.abs(q.x) + 3 < Math.abs(p.x)) this.outer[f.index] += other.width * 0.86;
      }
    }
    this.lanesReady = true;
  }

  plan(groups: Group[], tick: number) {
    if (this.terrain.hasFortifications && !this.lanesReady) this.arrangeLanes(groups);
    // Evaluate both teams before applying any changes. A decision cannot
    // depend on which side happened to be listed first in the JSON.
    this.assigned.fill(0);
    for (const f of groups)
      if (standing(f) && f.targetFormationIdx >= 0) this.assigned[f.targetFormationIdx]++;
    for (const f of groups) this.targets[f.index] = this.choose(f, groups, tick);
    for (const f of groups) {
      const target = this.targets[f.index];
      if (f.targetFormationIdx !== target) {
        f.movement.targetSince = tick;
        f.movement.closure = 0;
      }
      f.targetFormationIdx = target;
    }
    for (const f of groups) this.order(f, groups, tick);
    for (const f of groups) if (standing(f)) this.makeRoom(f, groups);
  }

  // Keep the rear of a column behind the front. Only a close follower
  // yields. A stationary assigned hold or a unit falling back cannot
  // permanently claim a passage. Read only published goals and positions.
  private makeRoom(f: Group, groups: Group[]) {
    const m = f.movement;
    if (m.speed <= 0 || f.engagedCount > 0) return;
    const dx = m.nextX - f.anchorX,
      dz = m.nextZ - f.anchorZ;
    const d = Math.max(0.1, Math.hypot(dx, dz)),
      ux = dx / d,
      uz = dz / d;
    let room = 1;
    for (const g of groups) {
      if (f === g || g.armyId !== f.armyId || !standing(g)) continue;
      const n = g.movement;
      if (
        (m.phase === 'gate' || m.phase === 'guard') &&
        Math.abs(m.nextX - n.nextX) > (f.width + g.width) * 0.28
      )
        continue;
      const x = g.centroidX - f.centroidX,
        z = g.centroidZ - f.centroidZ;
      const along = x * ux + z * uz,
        across = Math.abs(x * uz - z * ux);
      const passage = m.gateSide && m.gateSide === n.gateSide && Math.abs(m.gateX - n.gateX) < 5;
      if (passage && (f.anchorZ - this.bank(f.anchorX)) * m.gateSide > m.gateDepth) {
        const fd = Math.hypot(f.anchorX - m.gateX, f.anchorZ - m.gateZ);
        const gd = Math.hypot(g.anchorX - n.gateX, g.anchorZ - n.gateZ);
        if (gd < fd || (gd === fd && f.id > g.id)) {
          const clear = (f.depth * localScaleZ(m) + g.depth * localScaleZ(n)) * 0.5 + 6;
          if (across < Math.max(f.width, g.width) * 0.62 || fd < m.gateDepth + clear) {
            room = Math.min(room, clamp((fd - gd - clear) / 10, 0, 1));
          }
        }
      }
      if (
        along <= 1 ||
        along > extent(f) + extent(g) + 16 ||
        across > (f.width * localScaleX(m) + g.width * localScaleX(n)) * 0.33
      )
        continue;
      // Follow a moving ally heading in the same direction and avoid
      // overrunning an occupied front. A different heading remains free.
      const gx = n.nextX - g.anchorX,
        gz = n.nextZ - g.anchorZ;
      if (ux * gx + uz * gz < Math.max(0.5, 0.8 * Math.hypot(gx, gz))) continue;
      const clear = (f.depth * localScaleZ(m) + g.depth * localScaleZ(n)) * 0.4 + 2;
      room = Math.min(room, clamp((along - clear) / 9, 0.15, 1));
    }
    m.speed *= room;
    if (room < 0.2) m.phase = 'waiting';
  }

  // Neighbours sharing an objective take adjacent sections of its
  // frontage. Keep this offset bounded so that small targets stay in reach.
  private frontage(f: Group, target: Group, groups: Group[]) {
    const a = this.sides[f.armyId];
    let left = 0,
      right = 0;
    for (const g of groups) {
      if (
        f === g ||
        g.targetFormationIdx !== target.index ||
        g.stance === 'hold' ||
        g.stance === 'bombard' ||
        (g.stance === 'skirmish' && g.movement.ammo)
      )
        continue;
      const p = this.places[f.index],
        q = this.places[g.index];
      const lateral = (q.x - p.x) * -a.dz + (q.z - p.z) * a.dx;
      if (lateral < 0 || (lateral === 0 && g.id < f.id)) left += g.width * localScaleX(g.movement);
      else right += g.width * localScaleX(g.movement);
    }
    const cap = (target.width * localScaleX(target.movement) + f.width * localScaleX(f.movement)) * 0.33;
    return clamp((left - right) * 0.48, -cap, cap);
  }

  beginRout(f: Group, tick: number) {
    const m = f.movement,
      a = this.sides[f.armyId];
    // One rally area for the whole group, based on its original side of
    // the field. Units either side of x=0 must not run in opposite directions.
    const distance = clamp(extent(f) + 28, 38, 75);
    const rally = this.limit(f, f.centroidX - a.dx * distance, f.centroidZ - a.dz * distance);
    m.routedAt = tick;
    m.trace = [];
    m.traceTick = -1;
    m.goalX = rally.x;
    m.goalZ = rally.z;
    m.gateSide = m.gateHalf = 0;
    m.phase = 'fallback';
    f.targetFormationIdx = -1;
  }

  private order(f: Group, groups: Group[], tick: number) {
    const m = f.movement,
      def = UNIT_CATALOG[f.unitType],
      target = groups[f.targetFormationIdx];
    const a = this.sides[f.armyId];
    let x = f.anchorX,
      z = f.anchorZ,
      pace = 0;
    let phase: MovementPhase = 'hold';
    m.desiredBreadth = 1;
    if (!f.aliveCount) {
      m.phase = m.withdrawn ? 'withdrawn' : 'defeated';
      m.speed = 0;
      return;
    }
    const fixed = def.role === 'siege' || f.stance === 'hold';
    const pulling = f.isRouting;
    if (pulling) {
      x = m.goalX;
      z = m.goalZ;
      phase = 'fallback';
      pace = 1;
    } else if (target) {
      const dx = target.centroidX - f.anchorX,
        dz = target.centroidZ - f.anchorZ;
      const distance = Math.hypot(dx, dz),
        nx = dx / Math.max(0.01, distance),
        nz = dz / Math.max(0.01, distance);
      const facing = Math.atan2(dx, dz);
      const wing = f.stance === 'flank_left' || f.stance === 'flank_right';
      const skirmish = f.stance === 'skirmish' && def.role === 'ranged' && m.ammo > 0;
      const engaged = f.engagedCount >= Math.max(1, f.aliveCount * 0.04);
      f.targetFacing = facing;
      if (def.role === 'siege' && f.armyId === 0) {
        const gate = this.terrain.fortifications.find((g) => !g.breached && g.isGate);
        if (gate) f.targetFacing = Math.atan2(gate.centerX - f.anchorX, gate.centerZ - f.anchorZ);
      }
      if (!fixed && tick < m.regroupUntil) phase = 'regroup';
      else if (!fixed) {
        x = target.centroidX;
        z = target.centroidZ;
        phase = engaged ? 'contact' : 'advance';
        pace = f.stance === 'charge' && distance < 64 ? 1.19 : 0.86;
        if (wing && f.flankPhase === 0) {
          if (m.stageTick < 0) {
            const lateral = (f.anchorX - a.x) * -a.dz + (f.anchorZ - a.z) * a.dx;
            // Preserve an existing wing. Crossing the whole line to obey a
            // left/right label breaks mirrored presets and blocks the centre.
            const sign =
              Math.abs(lateral) > Math.max(12, extent(f) * 0.6)
                ? Math.sign(lateral)
                : f.stance === 'flank_left'
                  ? -1
                  : 1;
            const lane = sign * Math.max(Math.abs(lateral) + 12, extent(target) + 48);
            const front = Math.max(20, 0.62 * ((x - f.anchorX) * a.dx + (z - f.anchorZ) * a.dz));
            const pt = this.limit(
              f,
              f.anchorX + a.dx * front - a.dz * (lane - lateral),
              f.anchorZ + a.dz * front + a.dx * (lane - lateral),
            );
            m.stageX = pt.x;
            m.stageZ = pt.z;
            m.stageTick = tick;
          }
          const remaining = Math.hypot(f.anchorX - m.stageX, f.anchorZ - m.stageZ);
          if (
            remaining < 8 ||
            engaged ||
            distance < extent(f) + extent(target) + 7 ||
            tick - m.stageTick > 640
          )
            f.flankPhase = 1;
          else {
            x = m.stageX;
            z = m.stageZ;
            phase = 'wide';
          }
        }
        if (skirmish) {
          phase = 'skirmish';
          const ideal = def.projectileRange * 0.74;
          if (distance < 24 && distance > 0.01 && !engaged) {
            // Give ground only within the group's own part of the field.
            const home = this.places[f.index];
            x = f.anchorX - nx * 12;
            z = f.anchorZ - nz * 12;
            if ((x - home.x) * a.dx + (z - home.z) * a.dz < -12) {
              x = f.anchorX;
              z = f.anchorZ;
            }
          } else if (distance <= ideal) {
            x = f.anchorX;
            z = f.anchorZ;
          }
        } else if (phase !== 'wide') {
          // Advance to the front of the opposing footprint. Do not aim for
          // its far side, which makes opposing blocks pass through one another.
          const stop = Math.max(0, 0.32 * (f.depth * m.scale + target.depth * target.movement.scale) - 2);
          // The notional front can have holes after losses. Keep closing
          // gradually if the guides have arrived but the ranks cannot meet.
          if (tick - m.lastContact < 60 || distance > stop + 6) m.closure = 0;
          else if (distance <= stop + 1) m.closure = Math.min(stop, m.closure + 0.38);
          const step = Math.max(0, distance - Math.max(0, stop - m.closure));
          const cap = step * 0.55;
          const offset = clamp(this.frontage(f, target, groups), -cap, cap) * Math.abs(nx * a.dx + nz * a.dz);
          x = f.anchorX + nx * step - a.dz * offset;
          z = f.anchorZ + nz * step + a.dx * offset;
          if (engaged) pace *= 0.38;
        }
      }
    }
    const t = this.terrain;
    const box = t.enclosure;
    if (box && pace && target && !pulling && !t.fortifications.some((w) => w.breached)) {
      const inside = t.insideFort(f.anchorX, f.anchorZ);
      if (inside !== t.insideFort(target.centroidX, target.centroidZ)) {
        // Assemble the first line at the gate in its deployed order. Leave
        // space for its neighbours and keep reserve groups in the next row.
        const start = this.places[f.index];
        const gate = t.fortifications[4];
        const distance = Math.abs(start.z - t.fortLineZ);
        const offset = clamp(start.x, -box.halfSpan + 10, box.halfSpan - 10);
        const back = clamp(distance - (inside ? 80 : 116), 0, 60);
        const room = Math.max(11, f.depth * 0.5 + 6);
        const first =
          !inside &&
          groups.every((g) => {
            if (g.armyId !== f.armyId || !standing(g) || g.stance === 'hold' || g.index === f.index)
              return true;
            const role = UNIT_CATALOG[g.unitType].role;
            if (role === 'siege' || role === 'ranged') return true;
            const other = this.places[g.index];
            return Math.abs(other.x) + Math.abs(other.z - t.fortLineZ) >= Math.abs(start.x) + distance;
          });
        // A wide pair already straddles the gate. Keep their centers
        // apart so they don't both give way to one another on approach.
        const opening = gate.length * 0.5 + Math.min(12, f.width * 0.2);
        x = first ? clamp(offset, -opening, opening) : offset;
        z = t.fortLineZ + (inside ? -1 : 1) * (room + (first ? 0 : back));
        if (phase === 'skirmish') {
          x = f.anchorX;
          z = f.anchorZ + clamp(z - f.anchorZ, -12, 12);
          if (gap(f, target) <= def.projectileRange * 0.8) z = f.anchorZ;
        }
        phase = inside ? 'guard' : 'gate';
        if (inside) {
          x = clamp(x, -box.halfSpan + 10, box.halfSpan - 10);
          z = Math.max(z, box.rearZ + 12);
        }
        m.gateSide = m.gateHalf = 0;
      }
    }
    if (!fixed || pulling) {
      const pt = this.limit(f, x, z);
      x = pt.x;
      z = pt.z;
    }
    m.goalX = x;
    m.goalZ = z;
    m.phase = phase;
    if (!pace) {
      m.speed = 0;
      m.nextX = f.anchorX;
      m.nextZ = f.anchorZ;
      m.trace = [];
      m.traceTick = -1;
      return;
    }
    if (
      phase === 'skirmish' &&
      m.gateSide &&
      (f.anchorZ - this.bank(f.anchorX)) * m.gateSide > m.gateDepth + 3 &&
      Math.hypot(x - f.anchorX, z - f.anchorZ) < 1
    ) {
      m.gateSide = 0;
    }
    // Side and rear approaches use the complete obstacle grid. Front-only
    // approaches can steer directly to the opening without grid searches.
    const around =
      box &&
      (Math.max(Math.abs(f.anchorX), Math.abs(x)) >= box.halfSpan - 5 ||
        Math.min(f.anchorZ, z) <= box.rearZ + 5 ||
        t.fortifications.some((w) => w.breached && w.face !== 'front'));
    if ((t.hasRiver && t.hasFortifications) || around) {
      m.nextX = x;
      m.nextZ = z;
      if (Math.hypot(x - f.anchorX, z - f.anchorZ) > 3) followCorridor(this.terrain, f, x, z, tick);
      else {
        m.trace = [];
        m.traceTick = -1;
      }
    } else {
      m.trace = [];
      m.traceTick = -1;
      this.route(f, x, z, groups);
    }
    // A ranged formation with a clear game-range advantage can follow
    // from the bank without parking in the middle of a bridge.
    if (phase === 'skirmish' && target && m.gateSide) {
      const bank = m.gateZ + m.gateSide * (m.gateDepth + f.depth * localScaleZ(m) * 0.5 + 7);
      const range = Math.hypot(target.centroidX - m.gateX, target.centroidZ - bank);
      if (
        (f.anchorZ - this.bank(f.anchorX)) * m.gateSide > m.gateDepth &&
        range < def.projectileRange * 0.88
      ) {
        m.nextX = m.gateX;
        m.nextZ = bank;
        m.gateSide = 0;
        m.desiredBreadth = 1;
      }
    }
    const wx = m.nextX - f.anchorX,
      wz = m.nextZ - f.anchorZ;
    const length = Math.hypot(wx, wz);
    if (length > 1 && (phase !== 'skirmish' || m.gateSide)) f.targetFacing = Math.atan2(wx, wz);
    if (m.gateSide && !pulling && phase !== 'contact') m.phase = 'crossing';
    const formPace = FORMATION_TEMPLATES[f.shape].speedMultiplier * (this.places[f.index].tempo ?? 1);
    const surf = this.terrain.getSurfaceAt(f.anchorX, f.anchorZ);
    const cover = this.terrain.getForestCover(f.anchorX, f.anchorZ);
    const slope =
      length > 0.1 ? this.terrain.getDirectionalSlope(f.anchorX, f.anchorZ, wx / length, wz / length) : 0;
    const base = pulling ? def.sprintSpeed * 0.82 : def.speed * formPace;
    let speed = base * pace * (0.72 + 0.28 * f.avgStamina);
    if (surf === SurfaceType.SHALLOW_WATER) speed *= 0.6;
    if (cover > 0.2) speed *= def.role === 'cavalry' ? 0.68 : 0.85;
    if (slope > 0.02) speed *= Math.max(0.55, 1 - slope);
    // A guide is allowed to get a few strides ahead. Stop and receive the
    // missing ranks before moving again, even in a confined passage.
    const lag = Math.max(m.mismatch, Math.hypot(f.anchorX - f.centroidX, f.anchorZ - f.centroidZ) - 2);
    speed *= clamp((9 - lag) / 5, 0, 1);
    if (lag > 7.5 && !pulling && phase !== 'contact') m.phase = 'regroup';
    m.speed = length > 0.5 ? speed : 0;
  }
  route(f: Group, x: number, z: number, groups: Group[], avoid = -1, assignedCrossing?: number) {
    const m = f.movement,
      t = this.terrain;
    m.nextX = x;
    m.nextZ = z;
    if (!t.hasRiver && !t.hasFortifications) return;
    // A wall end is a waypoint, not a one-way tunnel. Once both
    // destinations are beyond its span, release lateral steering even
    // if combat keeps the front level with the end of the wall.
    if (!t.hasRiver && !t.enclosure) {
      const end = t.fortifications.at(-1)!.x1;
      if (f.anchorX * x > 0 && Math.min(Math.abs(f.anchorX), Math.abs(x)) > end + 5) {
        // Release the guide only. The last files may still be behind the
        // wall and need their previous passage to finish the crossing.
        m.gateSide = 0;
        return;
      }
    }
    const a = f.anchorX,
      b = f.anchorZ;
    const from = b - this.bank(a),
      to = z - this.bank(x);
    const side = from >= 0 ? 1 : -1;
    const halfDepth = t.hasRiver ? t.riverHalfWidth + 6 : GATE_DEPTH;
    const measure = this.mission ? passageDistance : Math.hypot;
    const radius = measure(f.width, f.depth) * 0.5 * m.scale;
    const leave = halfDepth + Math.min(radius + 4, 36);
    // Once committed, clear the same passage before turning. A moving
    // target or a newly opened passage must not split the group in two.
    // Arrival uses a tolerance larger than the guide’s stopping distance.
    // A post just beyond the wall can be closer than the exit waypoint.
    // Release its guide on arrival. The rear files retain their passage.
    const release =
      this.mission && t.enclosure && m.gateSide
        ? Math.min(leave, Math.max(halfDepth + 4, -to * m.gateSide))
        : leave;
    if (m.gateSide && from * m.gateSide <= 1 - release) m.gateSide = 0;
    if (t.hasFortifications) {
      let open = 0;
      for (const wall of t.fortifications) if (wall.breached) open++;
      if (open !== m.breaches && from * m.gateSide > leave) m.gateSide = 0;
      m.breaches = open;
      // Once a wing has no other mobile allies to queue behind, let it
      // meet an opponent across the entire open span. Otherwise the last
      // two groups can repeatedly pass one another in opposite lanes.
      if (
        t.enclosure &&
        open &&
        avoid === -1 &&
        !f.isRouting &&
        !groups.some(
          (g) =>
            g !== f &&
            g.armyId === f.armyId &&
            standing(g) &&
            g.stance !== 'hold' &&
            UNIT_CATALOG[g.unitType].role !== 'siege',
        )
      ) {
        const min = Math.min(a, x) - 6,
          max = Math.max(a, x) + 6;
        const clear = t.fortifications.every(
          (w) => w.face !== 'front' || w.breached || w.x1 < min || w.x0 > max,
        );
        if (clear) {
          m.gateSide = 0;
          m.gateHalf = 0;
          return;
        }
      }
    }
    if (
      m.gateSide &&
      Math.sign(to) === m.gateSide &&
      Math.abs(from) > leave + 10 &&
      Math.sign(from) === m.gateSide
    )
      m.gateSide = 0;
    if (!m.gateSide && (from * to < 0 || (Math.abs(to) < halfDepth && Math.abs(from) > halfDepth))) {
      let cost = Infinity,
        px = 0,
        pz = 0,
        half = 0;
      const consider = (gx: number, gz: number, h: number) => {
        const score = measure(a - gx, b - gz) + measure(x - gx, z - gz) + Math.max(0, radius - h) * 0.42;
        if (score < cost) {
          cost = score;
          px = gx;
          pz = gz;
          half = h;
        }
      };
      if (t.hasRiver) {
        for (const c of t.crossings)
          if (assignedCrossing === undefined || assignedCrossing === c.x)
            consider(c.x, c.z, c.width / 2 - 1.8);
      } else {
        // Include the complete footprint when going around a wall end.
        // A shortest path for a point can scrape the whole inner half along the wall.
        let start = -1;
        const walls = t.enclosure ? t.fortifications.filter((w) => w.face === 'front') : t.fortifications;
        for (let j = 0; j <= walls.length; j++) {
          if (j < walls.length && walls[j].breached && walls[j].id !== avoid) {
            if (start < 0) start = j;
            continue;
          }
          if (start >= 0) {
            const l = walls[start].x0,
              r = walls[j - 1].x1;
            consider((l + r) / 2, t.fortLineZ, (r - l) / 2 - 2);
            start = -1;
          }
        }
        const end = walls.at(-1)!.x1;
        if (!t.enclosure)
          for (const sign of [-1, 1]) {
            const detour = Math.min(t.halfW - 16 - radius, end + radius + 6 + this.outer[f.index]);
            const gx = sign * Math.max(end + 5, detour);
            consider(gx, t.fortLineZ, Math.max(3, Math.abs(gx) - end - 2));
          }
      }
      if (half <= 0 && t.enclosure) {
        m.nextX = a;
        m.nextZ = b;
        if (!f.isRouting) m.phase = 'blocked';
        return;
      }
      if (half > 0) {
        // Separate queues on a wide opening. Pick a lane once from the
        // deployed wing, keeping the same crossing for the rear files.
        if (t.enclosure && half >= SPLIT_HALF) {
          half /= 2;
          px += this.places[f.index].x < 0 ? -half : half;
        }
        m.gateX = px;
        m.gateZ = pz;
        m.gateHalf = half;
        m.gateDepth = halfDepth;
        m.gateSide = side;
      }
    }
    if (!m.gateSide) return;
    const ahead = from * m.gateSide;
    const squeeze = entryBreadth(f);
    if (ahead < leave + 28) m.desiredBreadth = squeeze;
    const align = Math.abs(a - m.gateX);
    // Measure the bank under the guide, not at a distant crossing.
    // On a bend the two heights can differ by more than a full river.
    if (ahead > 0 && align > Math.max(2, m.gateHalf * 0.55)) {
      m.nextX = m.gateX;
      m.nextZ = m.gateZ + m.gateSide * (halfDepth + Math.min(28, radius + 3));
      if (t.hasRiver) {
        // A single crossing constrains the bank on which to approach.
        const near = t.resolveObstacles(a + (m.nextX - a) * 0.35, b + (m.nextZ - b) * 0.35, 2, b);
        if (near.hitObstacle && assignedCrossing !== undefined) {
          // A V3 river board without other obstacles needs no path search.
          // Stay on the same bank, allowing for its slope over the next
          // twelve units. Individual steps still test every baked cell.
          const step = clamp(m.nextX - a, -12, 12);
          let far = m.gateSide * t.getRiverCenterZ(a);
          for (let i = 1; i <= 4; i++)
            far = Math.max(far, m.gateSide * t.getRiverCenterZ(a + step * (i / 4)));
          m.nextX = a + step;
          m.nextZ = m.gateSide * (far + halfDepth + 2);
        } else if (near.hitObstacle) {
          const wp = t.computeRouteWaypoint(a, b, m.nextX, m.nextZ);
          if (wp.width > 0) {
            m.nextX = wp.x;
            m.nextZ = wp.z;
          }
        }
      }
    } else if (ahead > -leave) {
      m.nextX = m.gateX;
      m.nextZ = m.gateZ - m.gateSide * leave;
      if (
        (z - m.gateZ) * m.gateSide > -leave &&
        Math.abs(x - m.gateX) < m.gateHalf &&
        (z - m.gateZ) * m.gateSide < 0
      )
        m.nextZ = z;
    }
  }

  // A single scratch point per world keeps the 20 Hz path allocation-free.
  // Both steering and cohesion compare against the same reachable slot.
  private readonly point = { x: 0, z: 0 };
  slot(f: Group, s: number, x: number, z: number, c: number, sn: number, sections?: readonly number[]) {
    const m = f.movement;
    let lateral = f.slotLocalX[s],
      forward = f.slotLocalZ[s];
    if (f.alternate && m.blend) {
      lateral += (f.alternate.x[s] - lateral) * m.blend;
      forward += (f.alternate.z[s] - forward) * m.blend;
    }
    const lx = (lateral - m.centerX) * localScaleX(m);
    let lz = (forward - m.centerZ) * localScaleZ(m);
    // A broad close formation cannot simply halve the spacing between
    // neighbors. Interleave alternate files into successive rows as the
    // guide narrows. A continuous blend preserves both poses and owners.
    const fold =
      this.mission &&
      this.terrain.enclosure &&
      m.gateHalf > 0 &&
      !f.isRouting &&
      !f.alternate &&
      f.cols > 1 &&
      f.depth > 0 &&
      f.initialCount >= f.cols * 2 &&
      m.breadth < 1;
    if (fold) {
      const amount = Math.min(1, 2 * (1 - m.breadth));
      const step = f.depth / (Math.ceil(f.initialCount / f.cols) - 1);
      const parity = s % f.cols & 1;
      lz = m.scale * ((forward - m.centerZ) * (1 + amount) + (parity ? -0.5 : 0.5) * step * amount);
    }
    let px = f.anchorX + lx * c + lz * sn;
    let pz = f.anchorZ - lx * sn + lz * c;
    // The line can follow an uneven front. Preserve rank spacing by moving
    // whole adjacent files together. Hard corridors still own their slots.
    if (sections && !m.gateSide && !m.trace.length && !f.isRouting) {
      const at = clamp(
        (lateral / Math.max(1, f.width) + 0.5) * (sections.length - 1),
        0,
        sections.length - 1,
      );
      const lo = Math.min(sections.length - 2, Math.floor(at));
      const advance = sections[lo] + (at - lo) * (sections[lo + 1] - sections[lo]);
      px += advance * sn;
      pz += advance * c;
    }
    const t = this.terrain;
    if (m.trace.length) {
      this.point.x = px;
      this.point.z = pz;
      corridorSlot(t, m, x, z, lx, lz, this.point);
      px = this.point.x;
      pz = this.point.z;
    } else if (m.gateHalf > 0) {
      const here = this.bank(x);
      const side = z >= here ? 1 : -1;
      const destination = this.bank(px);
      const opposite = (pz - destination) * side < 0;
      // A straggler still needs the passage after the guide has cleared
      // it. Soldiers on the far bank must also be free to walk along it.
      const rear = opposite && (f.anchorZ - this.bank(f.anchorX)) * side < 0;
      const near = (z - here) * side < m.gateDepth + 3 && Math.abs(x - m.gateX) < m.gateHalf + 10;
      const entering = m.gateSide && (pz - destination) * side < m.gateDepth && side === m.gateSide;
      const approach =
        m.gateSide &&
        side === m.gateSide &&
        (f.anchorZ - this.bank(f.anchorX)) * m.gateSide > 0 &&
        Math.abs(f.anchorX - m.gateX) > m.gateHalf + 4;
      if (approach) {
        // A slot at the edge of the wall must not pull the whole group
        // sideways towards a distant breach before the guide gets there.
        const buffer = t.hasRiver ? t.riverHalfWidth + 1 : m.gateDepth;
        if ((pz - destination) * side < buffer) pz = destination + side * buffer;
      } else if (rear || entering || (m.gateSide && near)) {
        const half = m.gateHalf;
        const span = fold ? 0.98 : 0.86;
        // When the front has turned, projecting the whole destination
        // onto a doorway collapses late files onto one jamb. Keep their
        // local order across its full width until they cross. The normal
        // slot remains authoritative for everyone already inside.
        const trailing = sections && !m.gateSide && !f.isRouting && t.enclosure && side === 1 && rear;
        const offset = trailing
          ? -half * 0.94 * clamp(((lateral - m.centerX) * 2) / Math.max(1, f.width), -1, 1)
          : clamp(
              (px - (fold ? f.anchorX : m.gateX)) *
                Math.min(1, (half * 2) / Math.max(1, f.width * localScaleX(m))),
              -half * span,
              half * span,
            );
        if (trailing) pz = Math.max(pz, m.gateZ - m.gateDepth - 3);
        if ((rear || entering) && Math.abs(x - m.gateX) > half + 0.4) {
          pz = m.gateZ + side * (m.gateDepth + 1);
        }
        px = m.gateX + offset;
      }
    }
    const ex = t.halfW - 11,
      ez = t.halfD - 11;
    this.point.x = clamp(px, -ex, ex);
    this.point.z = clamp(pz, -ez, ez);
    return this.point;
  }

  advance(f: Group, dt: number, continuous = false) {
    const m = f.movement;
    if (!f.aliveCount) return;
    const def = UNIT_CATALOG[f.unitType];
    const radius = Math.max(2, continuous ? distance2(f.width, f.depth) * 0.5 * m.scale : extent(f));
    // Losses update the centre of the surviving files once per second.
    // Apply that correction at walking pace so the whole block never snaps.
    m.centerX += clamp(m.nextCenterX - m.centerX, -1.6 * dt, 1.6 * dt);
    m.centerZ += clamp(m.nextCenterZ - m.centerZ, -1.6 * dt, 1.6 * dt);
    // Rank closure already consumes the empty rows. Shrinking the space
    // between surviving neighbors a second time can make the requested
    // slots physically impossible to occupy.
    const files =
      this.mission &&
      this.terrain.enclosure &&
      !f.isRouting &&
      f.shape !== 'wedge' &&
      f.shape !== 'square' &&
      !f.alternate &&
      def.role !== 'siege';
    const change = (files ? 1 : clamp(Math.sqrt(f.aliveCount / f.initialCount), 0.28, 1)) - m.scale;
    m.scale += clamp(change, (-1.8 * dt) / radius, (1.8 * dt) / radius);
    const breadthRate = dt * Math.max(0.06, def.speed / radius);
    m.breadth += clamp(m.desiredBreadth - m.breadth, -breadthRate, breadthRate);
    const cols = f.cols + ((f.alternate?.cols ?? f.cols) - f.cols) * (m.blend ?? 0);
    f.colsEff = Math.max(1, Math.round(cols * m.breadth));
    const turn = normalizeAngle(f.targetFacing - f.facing);
    // Turning speed depends on how far the outer files have to walk.
    // Integrating at the solver rate avoids quarter-second goal jumps.
    const limit = Math.min(1.55, Math.max(0.09, (def.speed * 0.92) / radius));
    f.facing = stepAngleToward(f.facing, f.targetFacing, limit * dt);
    if (m.speed <= 0) return;
    const x = m.nextX - f.anchorX,
      z = m.nextZ - f.anchorZ,
      d = continuous ? distance2(x, z) : Math.hypot(x, z);
    if (d <= 0.1) return;
    const turning = f.isRouting ? 0.95 : clamp(1.1 - Math.abs(turn), 0.55, 1);
    const step = Math.min(1, (m.speed * turning * dt) / d);
    const pt = this.terrain.resolveObstacles(
      f.anchorX + x * step,
      f.anchorZ + z * step,
      2,
      f.anchorZ,
      f.anchorX,
      continuous,
    );
    f.anchorX = pt.x;
    f.anchorZ = pt.z;
  }
}
