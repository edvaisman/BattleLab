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
export type GeneralView = Omit<ReturnType<typeof generalView>, 'vision'> & {
  vision: 'full-board' | 'fair-reports';
};

/** Fair-information HQ view: sees only own groups, static board geometry,
 * public zone claims, own-group current sightings, and dated reports.
 * Unobserved distant enemy movements never cross this boundary. */
export function fairGeneralView(world: BattleSimulation, side: ArmyId): GeneralView {
  const state = world.mission?.current,
    mission = world.scenario.mission;
  if (!state?.command || mission?.engine !== 'command-v1') throw new Error('Requires a command trial');
  const { terrain, tick } = world,
    { score } = state;

  const seenEnemy = new Map<number, { x: number; z: number }>();
  for (const f of world.formations) {
    if (f.armyId !== side) continue;
    const c = state.groups[f.index].contact;
    if (c?.seen && c.group >= 0) {
      seenEnemy.set(c.group, { x: c.x, z: c.z });
    }
  }
  const rep = state.reports[side];
  if (rep && rep.front) {
    const nearestReported = world.formations.find(
      (f) => f.armyId !== side && Math.hypot(f.centroidX - rep.front!.x, f.centroidZ - rep.front!.z) < 25,
    );
    if (nearestReported && !seenEnemy.has(nearestReported.index)) {
      seenEnemy.set(nearestReported.index, { x: rep.front.x, z: rep.front.z });
    }
  }

  const groups: GeneralView['groups'] = [];
  for (const f of world.formations) {
    const g = state.groups[f.index];
    if (f.armyId === side) {
      groups.push({
        relation: 'own' as const,
        id: f.id,
        x: f.centroidX,
        z: f.centroidZ,
        people: f.aliveCount,
        retreating: f.isRouting,
        role: g.profile.role,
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
      });
    } else {
      const obs = seenEnemy.get(f.index);
      if (obs) {
        groups.push({
          relation: 'other' as const,
          id: f.id,
          x: obs.x,
          z: obs.z,
          people: f.aliveCount,
          retreating: f.isRouting,
          role: g.profile.role,
        });
      }
    }
  }

  const other = 1 - side;
  const ownProgress = {
    initial: state.initial[side],
    present: score.present[side],
    arrived: score.arrived[side],
    withdrawn: score.withdrawn[side],
    claims: score.claims[side],
    inside: score.inside[side],
  };
  const otherProgress = {
    initial: state.initial[other],
    present: groups.filter((g) => g.relation === 'other').reduce((n, g) => n + g.people, 0),
    arrived: 0,
    withdrawn: 0,
    claims: score.claims[other],
    inside: 0,
  };

  return {
    vision: 'fair-reports',
    tick,
    side,
    kind: mission.kind,
    own: ownProgress,
    other: otherProgress,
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
    zones: score.zones.map((z) => {
      let observedOther = 0;
      for (const g of groups) {
        if (g.relation === 'other' && Math.hypot(g.x - z.x, g.z - z.z) <= z.radius) {
          observedOther += g.people;
        }
      }
      return {
        x: z.x,
        z: z.z,
        radius: z.radius,
        own: z.inside[side],
        other: observedOther,
        leader: z.leader < 0 ? 'neither' : z.leader === side ? 'own' : 'other',
      };
    }),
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
