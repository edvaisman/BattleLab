import {
  usesArmyOrder,
  UNIT_CATALOG,
  type ScenarioV1,
  type FormationPlacement,
  type FormationShape,
  type TacticalStance,
  type CommanderTraits,
} from '@battlelab/scenario-schema';
import type { BattlefieldTerrain } from '@battlelab/terrain';
import { buildFormationSlots, normalizeAngle } from './formationMath.js';
import { SeededRng, hashSeed } from './rng.js';

// Keep exactly the original draw order. A private copy of this stream lets
// the preview test the actual initial positions, including spawn variation.
export class SpawnRoll {
  dx = 0;
  dz = 0;
  variant = 0;
  hp = 0;
  stamina = 0;
  cooldown = 0;
  phase = 0;
  next(rng: SeededRng, cooldown: number) {
    this.dx = rng.range(-0.14, 0.14);
    this.dz = rng.range(-0.14, 0.14);
    this.variant = rng.int(0, 64);
    this.hp = rng.range(0.92, 1.08);
    this.stamina = rng.range(0.92, 1);
    this.cooldown = rng.range(0, cooldown * 0.7);
    this.phase = rng.range(0, Math.PI * 2);
  }
}

/** A contest may be saved by team or in interleaved order. Keep the dense
 * member slots in file order (selection, replay and renderer), but consume
 * the seed in a consistent team order. Within-team order is meaningful. */
export function spawnOrder(s: ScenarioV1) {
  const ranks = [0, 0];
  let next = 0;
  const order = s.formations.map((f, index) => {
    const start = next;
    next += f.count;
    return { index, start, side: f.armyId, ordinal: ranks[f.armyId]++ };
  });
  if (usesArmyOrder(s.mission)) order.sort((a, b) => a.side - b.side);
  return order;
}

export function placementSlots(f: FormationPlacement) {
  const layout = buildFormationSlots(f.count, f.shape, UNIT_CATALOG[f.unitType].radius);
  if (f.spacing !== undefined) {
    layout.width *= f.spacing;
    layout.depth *= f.spacing;
    for (let i = 0; i < f.count; i++) {
      layout.localX[i] *= f.spacing;
      layout.localZ[i] *= f.spacing;
    }
  }
  return layout;
}

export interface Deployment {
  formations: FormationPlacement[];
  constrained: string[];
  edgeAdjusted: string[];
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
const hundredths = (v: number) => Math.round(v * 100) / 100;

// Choice of game template uses stable IDs, not iteration order or the battle RNG.
function proposal(f: FormationPlacement, t: CommanderTraits, seed: number): FormationPlacement {
  const role = UNIT_CATALOG[f.unitType].role;
  const variant = hashSeed(seed + '/' + f.id);
  const sign = variant % 2 ? 1 : -1;
  const expressive = (variant >>> 1) % 100 < t.creativity;
  const forward = (t.aggression - 50) * 0.2;
  const lateral = sign * t.creativity * 0.09 * (expressive ? 1 : 0.25);
  const c = Math.cos(f.facing),
    s = Math.sin(f.facing);
  let shape: FormationShape = f.shape;
  let stance: TacticalStance = 'advance';
  if (role === 'siege') {
    stance = 'bombard';
  } else if (role === 'ranged') {
    shape = t.discipline > 75 ? 'line' : 'loose';
    stance = t.aggression < 30 ? 'hold' : t.aggression > 80 ? 'advance' : 'skirmish';
  } else {
    if (t.aggression < 30) stance = 'hold';
    else if (t.aggression >= 75) stance = 'charge';
    else if (t.creativity > 65 && expressive) stance = sign === 1 ? 'flank_right' : 'flank_left';
    if (role === 'cavalry') shape = t.aggression >= 65 ? 'wedge' : 'line';
    else if (t.discipline >= 75) shape = role === 'polearm' ? 'phalanx' : 'shieldwall';
    else if (expressive && t.creativity > 65) shape = sign === 1 ? 'wedge' : 'loose';
    else shape = 'line';
  }
  return {
    ...f,
    x: hundredths(f.x + lateral * c + forward * s),
    z: hundredths(f.z - lateral * s + forward * c),
    shape,
    stance,
    tempo: hundredths(clamp((f.tempo ?? 1) + (t.aggression - 50) * 0.004, 0.75, 1.25)),
    spacing: hundredths(
      clamp((f.spacing ?? 1) + (50 - t.discipline) * 0.002 + 0.001 * t.creativity, 0.9, 1.5),
    ),
  };
}

/** Seeded offsets for preview, placement checks and commander deployment.
 * Never borrow the active battle's random stream. */
export function spawnOffsets(s: ScenarioV1) {
  const jitter: Float64Array[] = [];
  const rng = new SeededRng(s.seed), roll = new SpawnRoll();
  for (const { index } of spawnOrder(s)) {
    const f = s.formations[index];
    const offsets = new Float64Array(f.count * 2);
    for (let i = 0; i < f.count; i++) {
      roll.next(rng, UNIT_CATALOG[f.unitType].attackCooldown);
      offsets[i * 2] = roll.dx;
      offsets[i * 2 + 1] = roll.dz;
    }
    jitter[index] = offsets;
  }
  return jitter;
}

/** Iterate the exact spawn slots without constructing a second simulation.
 * Returning false stops early. x,z are the authored points before collision. */
export function visitPlacement(
  f: FormationPlacement,
  offsets: Float64Array,
  visit: (x: number, z: number, member: number) => boolean | void,
) {
  const layout = placementSlots(f);
  const facing = normalizeAngle(f.facing);
  const c = Math.cos(facing), sn = Math.sin(facing);
  for (let i = 0; i < f.count; i++) {
    const x = f.x + layout.localX[i] * c + layout.localZ[i] * sn + offsets[i * 2];
    const z = f.z - layout.localX[i] * sn + layout.localZ[i] * c + offsets[i * 2 + 1];
    if (visit(x, z, i) === false) return false;
  }
  return true;
}

// A transient spatial hash uses flat cell lists, built once per setup change.
// Negative tokens denote the original footprint, positive tokens a reserved
// replacement. Unprocessed and pinned formations always reserve their ground.
export function resolveDeployment(s: ScenarioV1, terrain: BattlefieldTerrain): Deployment {
  // Reserve turning space for the whole group. Clamping soldiers one by
  // one piles several files on a border and makes corner holds unreachable.
  // Keep authored coordinates in the file so a larger map restores them.
  const edgeAdjusted: string[] = [];
  function fit(f: FormationPlacement) {
    const size = placementSlots(f);
    const pad = Math.min(
      Math.min(terrain.halfW, terrain.halfD) * 0.8,
      Math.hypot(size.width, size.depth) * 0.5 + 14,
    );
    const x = clamp(f.x, pad - terrain.halfW, terrain.halfW - pad);
    const z = clamp(f.z, pad - terrain.halfD, terrain.halfD - pad);
    return x === f.x && z === f.z ? f : { ...f, x, z };
  }
  const placements = s.formations.map((f) => {
    const bounded = fit(f);
    if (bounded !== f) edgeAdjusted.push(f.id);
    return bounded;
  });
  const result: Deployment = { formations: placements.slice(), constrained: [], edgeAdjusted };
  if (!s.commanders) return result;
  const n = s.formations.length;
  const replaced = new Uint8Array(n);
  const cells = new Map<number, number[]>();
  const side = 2 * Math.max(...s.formations.map((f) => UNIT_CATALOG[f.unitType].radius)) + 0.01;
  const stride = Math.ceil(terrain.width / side) + 3;
  const jitter = spawnOffsets(s);
  function visit(f: FormationPlacement, index: number, mode: 'reserve' | 'check' | 'accept') {
    const radius = UNIT_CATALOG[f.unitType].radius;
    return visitPlacement(f, jitter[index], (x, z) => {
      const p = terrain.resolveObstacles(x, z, radius, f.z, f.x);
      const cell =
        Math.floor((p.x + terrain.halfW) / side) + stride * Math.floor((p.z + terrain.halfD) / side);
      if (mode !== 'check') {
        let list = cells.get(cell);
        if (!list) {
          list = [];
          cells.set(cell, list);
        }
        list.push(p.x, p.z, radius, mode === 'reserve' ? -index - 1 : index + 1);
        return true;
      }
      if (p.hitObstacle) return false;
      for (let row = -1; row <= 1; row++)
        for (let col = -1; col <= 1; col++) {
          const list = cells.get(cell + row * stride + col);
          if (!list) continue;
          for (let k = 0; k < list.length; k += 4) {
            const token = list[k + 3],
              other = Math.abs(token) - 1;
            if (index === other || (token < 0 && replaced[other])) continue;
            const dx = x - list[k],
              dz = z - list[k + 1],
              distance = radius + list[k + 2] + 0.001;
            if (dx * dx + dz * dz < distance * distance) return false;
          }
        }
      return true;
    });
  }
  placements.forEach((f, i) => visit(f, i, 'reserve'));
  for (let i = 0; i < n; i++) {
    const base = placements[i];
    const traits = s.commanders.sides[base.armyId];
    if (!traits || base.pinned) continue;
    const plan = proposal(base, traits, s.seed);
    const originalGround = { ...base, stance: plan.stance, tempo: plan.tempo };
    const options = [
      plan,
      { ...plan, shape: base.shape },
      { ...originalGround, x: plan.x, z: plan.z },
      { ...plan, x: base.x, z: base.z },
      { ...originalGround, x: (plan.x + base.x) / 2, z: (plan.z + base.z) / 2 },
    ];
    const chosen = options.find((f) => {
      if (fit(f) !== f) return false;
      // A shifted anchor must stay on the same accessible stretch of ground.
      const steps = Math.max(1, Math.ceil(Math.hypot(f.x - base.x, f.z - base.z)));
      for (let j = 1; j <= steps; j++) {
        const x = base.x + ((f.x - base.x) * j) / steps,
          z = base.z + ((f.z - base.z) * j) / steps;
        if (terrain.resolveObstacles(x, z, UNIT_CATALOG[f.unitType].radius, base.z, base.x).hitObstacle) return false;
      }
      return visit(f, i, 'check');
    });
    if (!chosen) result.constrained.push(base.id);
    else {
      replaced[i] = 1;
      visit(chosen, i, 'accept');
    }
    result.formations[i] = chosen ?? originalGround;
  }
  return result;
}
