import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';

/** Explicit full-board experiment for the army planner. Caller chooses the
 * side. No live objects, future directives, hidden orders or RNG handles cross
 * this boundary. Individual decisions still use their own local perception. */
export function generalView(world: BattleSimulation, side: ArmyId) {
  const state = world.mission?.current,
    mission = world.scenario.mission;
  if (!state?.command || mission?.engine !== 'command-v1') throw new Error('Requires a command trial');
  const { terrain, tick } = world,
    { score } = state;
  const groups = world.formations.map((f) => {
    const g = state.groups[f.index];
    const location = {
      id: f.id,
      x: f.centroidX,
      z: f.centroidZ,
      people: f.aliveCount,
      retreating: f.isRouting,
      role: g.profile.role,
    };
    if (f.armyId !== side) return { relation: 'other' as const, ...location };
    return {
      relation: 'own' as const,
      ...location,
      locked: g.lock !== null,
      heldBack: !g.released,
      cohesion: f.cohesion,
      energy: f.avgStamina,
      stock: g.tokens,
      stalled: g.stuck,
      traffic: g.crowded,
      post: g.post,
      inside: g.field!.inside,
      assignment: g.field!.order.task,
      goal: { x: g.goalX, z: g.goalZ },
      lastAssigned: g.assignedAt,
      partner: world.formations[g.field!.order.partner]?.id ?? null,
    };
  });
  const other = 1 - side;
  const progress = (team: number) => ({
    initial: state.initial[team],
    present: score.present[team],
    arrived: score.arrived[team],
    withdrawn: score.withdrawn[team],
    claims: score.claims[team],
    inside: score.inside[team],
  });
  return {
    vision: 'full-board' as const,
    tick,
    side,
    kind: mission.kind,
    own: progress(side),
    other: progress(other),
    objective: {
      group: world.formations[score.requiredGroup]?.id ?? null,
      required: score.requiredCount,
      inside: score.requiredInside,
      cartInside: score.cartInside,
    },
    remaining: mission.seconds * 20 - tick,
    requiredTicks: mission.sustain * 20,
    heldTicks: score.held,
    leader: score.leader < 0 ? 'neither' : score.leader === side ? 'own' : 'other',
    zones: score.zones.map((z) => ({
      x: z.x,
      z: z.z,
      radius: z.radius,
      own: z.inside[side],
      other: z.inside[other],
      leader: z.leader < 0 ? 'neither' : z.leader === side ? 'own' : 'other',
    })),
    groups,
    board: {
      width: terrain.width,
      depth: terrain.depth,
      streets: terrain.blocks.map((b) => ({ ...b })),
      crossings: terrain.crossings.map((c) => ({ ...c })),
      boundaries: terrain.fortifications.map(({ x0, z0, x1, z1, breached }) => ({
        x0,
        z0,
        x1,
        z1,
        open: breached,
      })),
    },
  };
}
export type GeneralView = ReturnType<typeof generalView>;
