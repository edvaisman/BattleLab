import { SUPPLY_POSTS, UNIT_CATALOG, isNeonTeam, isProfile, revisedProfileField } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { ready } from '../assignment.js';
import type { GeneralView } from '../generalView.js';
import type { MissionState } from '../state.js';
import type { Board, CommandState, Formation } from './types.js';

/** The only game adapter for the hierarchy. Join the filtered reports view
 * to friendly capabilities and execution constraints, never to enemy groups.
 * A formation stays intact even if its chain of command changes. */
export function chainBoard(
  w: BattleSimulation,
  s: MissionState,
  v: GeneralView,
  prior?: CommandState,
): Board {
  if (v.vision !== 'fair-reports') throw Error('Command requires the reports view');
  const revision = w.scenario.mission?.commandRules;
  const selected = w.scenario.mission?.generals?.[v.side];
  // Match the profile sampler in tools/command-chain/rollout.ts. The neutral
  // profile builds the shared menu. The trained team ranks it with its own
  // networks. Untagged command trial replays must keep their original menu.
  const mode = (selected === 'neural-v2' || isNeonTeam(selected)) && revision ? 'balanced-v1' : selected;
  const own = v.groups.filter((g) => g.relation === 'own');
  // Stable posts on multi-objective maps. Otherwise use the original frontage
  // to form a few independent commands. Losses never renumber a command.
  const multiple = v.zones.length > 1;
  const sectors = multiple ? v.zones.length : Math.max(1, Math.min(3, Math.ceil(own.length / 3)));
  const sideSign = w.symmetricExecution && v.side === 1 ? -1 : 1;
  const order = [...own].sort(
    (a, b) => sideSign * (s.groups[a.index].homeX - s.groups[b.index].homeX) || a.index - b.index,
  );
  const rotated = w.scenario.terrain.layout === 'rotation-v1';
  // On a three-sector matched field, don't let an odd division of the
  // roster assign the right archer to the center and the left one to a wing.
  const flank = (x: number) => (Math.abs(x) < 1e-6 ? 1 : x < 0 ? 0 : 2);
  const rangedFront =
    rotated &&
    !multiple &&
    sectors === 3 &&
    new Set(order.map((g) => flank(sideSign * s.groups[g.index].homeX))).size === 3;
  const ranks = new Map(
    order.map((g, i) => [
      g.index,
      rangedFront ? flank(sideSign * s.groups[g.index].homeX) : Math.floor((i * sectors) / order.length),
    ]),
  );
  const priorSlots = new Map(prior?.commanders.flatMap((c) => c.members.map((i) => [i, c.slot] as const)));
  const units: Formation[] = own.map((u) => {
    const f = w.formations[u.index],
      g = s.groups[u.index],
      field = g.field!,
      gear = field.gear;
    if (f.armyId !== v.side || f.id !== u.id) throw Error('Foreign formation in command');
    const old = priorSlots.get(u.index);
    const sector = multiple ? u.post : (old ?? ranks.get(u.index)!);
    if (sector < 0 || sector >= sectors) throw Error('Unknown command sector');
    return {
      ...u,
      role: g.profile.role,
      drill: g.profile.drill,
      shield: gear.panel,
      mounted: g.riding,
      reach: gear.reach,
      supplies: u.stock / Math.max(1, gear.stock * u.initial),
      pace: gear.pace * UNIT_CATALOG[f.unitType].speed,
      homeX: g.homeX,
      homeZ: g.homeZ,
      stress: field.stress,
      sector,
      // Do not attribute a returning group to its initial frontage. A
      // player hold or a rout can vacate its seat for an entire review.
      previous: old ?? (prior?.unavailable.includes(u.index) ? -2 : -1),
      available: ready(f, g),
      protected: !!(
        field.passage ||
        field.maneuver ||
        g.courtyard ||
        g.preceding >= 0 ||
        f.movement.gateSide ||
        u.assignment === 'rally' ||
        u.id === v.objective.group
      ),
      committed:
        g.intent === 'prepare' ||
        g.intent === 'commit' ||
        g.intent === 'recover' ||
        g.intent === 'leave' ||
        (u.assignment === 'relieve' && v.tick - u.lastAssigned < 300),
      method: field.order.method,
      ...(isProfile(mode) && field.order.issuer && { lastDuty: field.order.issuer.duty }),
    };
  });
  const movable = ['plazas', 'control', 'hold', 'occupation', 'deathmatch'].includes(v.kind);
  const board: Board = { v, units, sectors, multiple, movable };
  if (rotated) board.rotated = true;
  if (w.symmetricExecution) board.symmetricExecution = true;
  if (isProfile(mode)) {
    board.profile = mode;
    if (revisedProfileField(revision)) board.fieldRevision = revision;
    // The detached view authorizes this sighting. Never follow its contact
    // back to a target or consult a report still in transit.
    const report = s.reports[v.side];
    if (
      report &&
      report.army === v.side &&
      v.groups.some((g) => g.relation === 'other' && g.id === 'report-' + report.source + '-' + report.tick)
    ) {
      board.contact = {
        observed: report.tick,
        received: report.received,
        source: report.source,
        engaged: !!report.front?.engaged,
      };
    }
  }
  return board;
}

/** The public clock sets the last useful arrival. At a banner only side A
 * captures by continuous possession. A defender can still deny at time. */
export function arrivalWindow(b: Board) {
  const { v } = b;
  if (!b.fieldRevision || v.contest || (v.kind !== 'hold' && v.kind !== 'control'))
    return Math.min(v.remaining, v.contest?.arrivalWindow ?? v.remaining);
  const defending = v.kind === 'hold' && v.side === 1;
  const secure = v.leader === 'own' && !defending;
  const threatened = v.leader === 'other' && (defending || v.kind === 'control');
  const toCapture = v.requiredTicks - v.heldTicks;
  const last = defending || secure ? v.remaining : v.remaining - v.requiredTicks;
  // When denying an imminent capture a timely intervention still matters
  // even if there is no longer time to start a full capture of our own.
  if (threatened || secure) return Math.max(0, Math.min(v.remaining, toCapture));
  return Math.max(0, last);
}

export const active = (u: Formation) => u.available && !u.heldBack;
export const free = (u: Formation) => u.available && !u.protected && !u.committed;
export const ranged = (u: Formation) => u.role === 'relay' || u.role === 'support';
export function canTransfer(u: Formation) {
  return free(u) && u.energy >= 0.24 && u.stress < 0.4 && (u.heldBack || !ranged(u));
}

export const postFor = (b: Board, slot: number) => (b.multiple ? slot : 0);
export function label(b: Board, slot: number) {
  if (b.v.supply) return SUPPLY_POSTS[slot].name;
  if (b.multiple) return (b.v.kind === 'occupation' ? 'Ward ' : 'Square ') + String.fromCharCode(65 + slot);
  return b.sectors === 1 ? 'Main body' : slot === 0 ? 'Left' : slot === b.sectors - 1 ? 'Right' : 'Center';
}

export function belongs(u: Formation, slot: number, changes: ReadonlyMap<number, number>) {
  return u.available && (changes.get(u.index) ?? (u.heldBack ? -1 : u.sector)) === slot;
}

/** Canonical sector iteration order; mirrors West<->East (and depots) for side 1
 * only when opt-in symmetricExecution is enabled on multi-zone boards. */
export function mirroredSlotOrder(b: Board): number[] {
  const order = Array.from({ length: b.sectors }, (_, i) => i);
  if (!b.symmetricExecution || b.v.side !== 1 || !b.multiple) return order;
  return order.sort((sa, sb) => {
    if (b.v.supply) {
      const ra = sa < 3 ? 2 - sa : sa === 3 ? 4 : sa === 4 ? 3 : sa;
      const rb = sb < 3 ? 2 - sb : sb === 3 ? 4 : sb === 4 ? 3 : sb;
      return ra - rb;
    }
    const za = b.v.zones[postFor(b, sa)];
    const zb = b.v.zones[postFor(b, sb)];
    if (!za || !zb) return sa - sb;
    const dx = -za.x - -zb.x;
    if (Math.abs(dx) > 1e-6) return dx;
    const dz = -za.z - -zb.z;
    if (Math.abs(dz) > 1e-6) return dz;
    return sa - sb;
  });
}
