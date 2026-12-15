import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { entryBreadth, GATE_DEPTH, SPLIT_HALF } from '../maneuver.js';
import { distance2 } from './numeric.js';
import type { Company } from './state.js';
import { specialist } from './roles.js';
import type { Zone } from './objective.js';

/** Priority is fixed by deployment. A relay can contribute before its
 * center reaches its post, so use the travel to its first useful range.
 * Membership, congestion and current observations never reorder a queue. */
export function approachCost(g: Company, line: number) {
  return (
    distance2(g.homeZ - line, g.homeX) -
    (!g.field && g.courtyard && g.profile.role === 'relay' ? g.profile.reach : 0)
  );
}

/** A wide entrance will be split in two by the ordinary route solver.
 * Prepare each wing on its own side of the seam while it is still closed.
 * Retain the width actually occupied as the rows interleave. Only the
 * public strip can open the passage. We never set gateSide here. */
export function stageEntrance(
  w: BattleSimulation,
  f: Group,
  g: Company,
  gate: { length: number; centerX: number },
) {
  const half = gate.length * 0.5 - 2;
  if (
    !g.courtyard ||
    g.lock ||
    half < SPLIT_HALF ||
    specialist(g.profile) ||
    g.profile.rider ||
    f.alternate ||
    w.terrain.hasRiver ||
    w.terrain.blocks.length
  )
    return;
  const m = f.movement,
    line = w.terrain.fortLineZ;
  const sign = g.homeX < 0 ? -1 : 1;
  m.gateHalf = half * 0.5;
  m.gateX = gate.centerX + sign * m.gateHalf;
  m.gateZ = line;
  m.gateDepth = GATE_DEPTH;
  // Defer the fold until the approach. A long column's back rows
  // need room even while the front is claiming the opening.
  const approach = 40;
  m.desiredBreadth = f.anchorZ - line > f.depth + approach ? 1 : entryBreadth(f);
  return {
    x: gate.centerX + sign * Math.max(m.gateHalf, f.width * m.breadth * 0.5 + 0.75),
    z: line + Math.min(approach, f.depth * (1.5 - m.desiredBreadth) + 6),
  };
}

/** A stalled front can keep entering guard as more groups try to occupy
 * the same piece of ground. Only consider active friendly followers and
 * public posts. This observation can request continued movement through
 * the normal order selector. It supplies no coordinates for pursuit. */
export function needsRoom(w: BattleSimulation, f: Group, g: Company, zone: Zone) {
  const line = w.terrain.fortLineZ;
  if (
    !g.courtyard ||
    !g.released ||
    g.lock ||
    specialist(g.profile) ||
    g.profile.rider ||
    g.homeZ <= line ||
    f.centroidZ >= line ||
    f.centroidZ <= g.goalZ + Math.max(5, f.depth * 0.25) ||
    distance2(f.centroidX - zone.x, f.centroidZ - zone.z) <= zone.radius * 0.5
  )
    return false;
  for (const other of w.formations) {
    if (other === f || other.armyId !== f.armyId || !other.aliveCount || other.isRouting) continue;
    const h = w.mission!.current.groups[other.index];
    if (!h.released || h.lock || !h.courtyard || h.homeZ <= line || specialist(h.profile)) continue;
    if (h.intent === 'hold' || h.intent === 'wait' || h.intent === 'return') continue;
    // Project the live, partially folded footprints along the fixed
    // courtyard approach. Only a following group can need this exit.
    const a = f.movement.breadth,
      b = other.movement.breadth;
    const reach = f.depth * (1.5 - a) + other.depth * (1.5 - b) + 5;
    const span = (f.width * a + other.width * b) * 0.5;
    if (
      h.goalZ < line &&
      other.centroidZ >= f.centroidZ &&
      other.centroidZ - f.centroidZ < reach &&
      Math.abs(other.centroidX - f.centroidX) < span
    )
      return true;
  }
  return false;
}
