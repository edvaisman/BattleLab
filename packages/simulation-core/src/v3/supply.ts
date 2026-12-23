import { SUPPLY_PHASES, SUPPLY_POSTS, supplyPhase, type Mission } from '@battlelab/scenario-schema';
import type { Pair, Score, Zone } from './objective.js';

export interface SupplyScore {
  phase: 0 | 1 | 2;
  /** Twentieths of a point per second. Each simulation tick adds this
   * many 1/400 point units. Carry remainders even across a change of hands. */
  rate: Pair;
  remainder: Pair;
  connectedTicks: Pair;
}

/** The circles do not overlap. Partition them without a five-way search
 * for each member. The actual circular boundary is still applied by inZone. */
export function supplyPost(x: number, z: number) {
  if (z > 65) return 3;
  if (z < -65) return 4;
  return x < -53 ? 0 : x > 53 ? 2 : 1;
}

export function supplied(zones: Zone[], side: number) {
  return (
    zones[3 + side].leader === side &&
    (zones[0].leader === side || zones[1].leader === side || zones[2].leader === side)
  );
}

function income(zones: Zone[], phase: SupplyScore['phase'], side: number) {
  const weights = SUPPLY_PHASES[phase].weights;
  let sum = 0;
  for (let i = 0; i < zones.length; i++) if (zones[i].leader === side) sum += weights[i];
  return sum * (supplied(zones, side) ? 3 : 2);
}

export function settleSupply(s: Score, tick: number) {
  const a = s.supply!;
  a.phase = supplyPhase(tick);
  for (let i = 0; i < 2; i++) {
    if (supplied(s.zones, i)) a.connectedTicks[i]++;
    a.rate[i] = income(s.zones, a.phase, i);
    const delta = a.rate[i] + a.remainder[i];
    s.controlTicks![i] += Math.floor(delta / 20);
    a.remainder[i] = delta % 20;
  }
}

export function validSupply(s: Score, m: Mission, tick: number) {
  if (!m.supply) return s.supply === undefined;
  const a = s.supply;
  if (
    !a ||
    a.phase !== supplyPhase(tick) ||
    s.zones.length !== SUPPLY_POSTS.length ||
    !SUPPLY_POSTS.every((post, i) => {
      const z = s.zones[i];
      return (
        z &&
        !z.ward &&
        z.x === post.x &&
        z.z === post.z &&
        z.radius === post.radius &&
        (z.leader === -1 || z.leader === 0 || z.leader === 1)
      );
    })
  )
    return false;
  const pair = (values: Pair | undefined, max: number) =>
    Array.isArray(values) &&
    values.length === 2 &&
    [0, 1].every((i) => Number.isInteger(values[i]) && values[i] >= 0 && values[i] <= max);
  return (
    pair(a.connectedTicks, tick) &&
    pair(a.rate, 159) &&
    pair(a.remainder, 19) &&
    pair(s.controlTicks, Math.min(m.sustain * 20 - 1, Math.floor((159 * tick) / 20))) &&
    [0, 1].every(
      (i) => a.rate[i] === income(s.zones, a.phase, i) && (!supplied(s.zones, i) || a.connectedTicks[i] > 0),
    )
  );
}
