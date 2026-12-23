import { MAX_DISPATCH_AGE } from './fieldState.js';
import { MEMORY_TICKS } from './knowledge.js';
import { controlWindow, inZone, zoneQuorum } from './objective.js';
import { type ArmyId, revisedProfileField } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';

/** Explicit full-board experiment for the army planner. Caller chooses the
 * side. No live objects, future directives, hidden orders or RNG handles cross
 * this boundary. Individual decisions still use their own local perception. */
function readBoard(world: BattleSimulation, side: ArmyId, fair: boolean) {
  const state = world.mission?.current,
    mission = world.scenario.mission;
  if (!state?.command || mission?.engine !== 'command-v1') throw new Error('Requires a command trial');
  const { terrain, tick } = world,
    { score } = state;
  const placements = fair ? world.formations.filter((f) => f.armyId === side) : world.formations;
  const groups = placements.map((f) => {
    const g = state.groups[f.index];
    const location = {
      id: f.id,
      x: f.centroidX,
      z: f.centroidZ,
      people: f.aliveCount,
      retreating: f.isRouting || g.rally?.phase === 'reforming',
      role: g.profile.role,
    };
    if (f.armyId !== side)
      return {
        relation: 'other' as const,
        ...location,
        role: location.role as typeof location.role | 'unknown',
      };
    return {
      relation: 'own' as const,
      ...location,
      index: f.index,
      initial: f.initialCount,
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
  // A delivered report can outlive its observer and the observed formation.
  // Never "resolve" an old coordinate against today's hidden world. The
  // rough size estimate is a planning weight, never a live enemy count.
  const report = fair ? state.reports[side] : null;
  if (report && report.received <= tick && tick - report.tick < MEMORY_TICKS &&
      (!revisedProfileField(mission.commandRules) ||
       (report.army === side && world.formations[report.source]?.armyId === side &&
        report.tick <= report.received))) {
    const point = report.front ?? report;
    groups.push({
      relation: 'other',
      id: 'report-' + report.source + '-' + report.tick,
      x: point.x,
      z: point.z,
      people: Math.max(1, Math.round(report.front?.span ?? 10)),
      role: 'unknown',
      retreating: false,
    });
  }
  const other = 1 - side;
  const required = world.formations[score.requiredGroup];
  const knownObjective = !fair || required?.armyId === side;
  const signal = fair ? groups.find((g) => g.relation === 'other') : undefined;
  const progress = (team: number) => ({
    initial: state.initial[team],
    present: score.present[team],
    arrived: score.arrived[team],
    withdrawn: score.withdrawn[team],
    claims: score.claims[team],
    inside: score.inside[team],
  });
  return {
    vision: fair ? ('fair-reports' as const) : ('full-board' as const),
    tick,
    side,
    kind: mission.kind,
    own: progress(side),
    other: fair
      ? {
          initial: state.initial[other],
          present: signal?.people ?? 0,
          claims: score.claims[other],
          arrived: 0,
          withdrawn: 0,
          inside: 0,
        }
      : progress(other),
    objective: {
      group: knownObjective ? (required?.id ?? null) : null,
      required: knownObjective ? score.requiredCount : 0,
      inside: knownObjective ? score.requiredInside : 0,
      cartInside: knownObjective && score.cartInside,
    },
    remaining: mission.kind === 'deathmatch' ? 0 : mission.seconds * 20 - tick,
    requiredTicks: mission.sustain * 20,
    ...(mission.supply && { supply: mission.supply }),
    ...(score.controlTicks ? {
      contest: {
        own: score.controlTicks[side],
        other: score.controlTicks[other],
        arrivalWindow: controlWindow(score, mission, side, tick),
        minimum: zoneQuorum(score),
      },
    } : {}),
    heldTicks: score.held,
    leader: score.leader < 0 ? 'neither' : score.leader === side ? 'own' : 'other',
    zones: score.zones.map((z) => ({
      x: z.x,
      z: z.z,
      radius: z.radius,
      own: z.inside[side],
      other: fair ? (signal && inZone(z, signal.x, signal.z) ? signal.people : 0) : z.inside[other],
      leader: z.leader < 0 ? 'neither' : z.leader === side ? 'own' : 'other',
    })),
    groups,
    // Delayed friendly reports are distinct from sightings. Never expose
    // queued future information, mutable references or other-side requests.
    dispatches: state.command.dispatches
      .filter(
        (r) =>
          world.formations[r.source].armyId === side &&
          r.arrives <= tick &&
          tick >= r.observed &&
          tick - r.observed <= MAX_DISPATCH_AGE &&
          state.groups[r.source].field!.order.tick <= r.observed &&
          !state.groups[r.source].lock,
      )
      .map((r) => ({ ...r })),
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

export type GeneralView = ReturnType<typeof readBoard>;

export function generalView(world: BattleSimulation, side: ArmyId): GeneralView {
  return readBoard(world, side, false);
}

/** The commander only knows its own groups, the public board, and reports
 * delivered by the same dated observation channel as the rest of the game. */
export function fairGeneralView(world: BattleSimulation, side: ArmyId): GeneralView {
  return readBoard(world, side, true);
}
