/** V4 Build III · Team 8 — Phone-first guided mission model for the Command Post.
 *
 * Strictly enforces army-only fog-of-war by default:
 * - No enemy positions, counts, goals, pending dispatches, or rival reports cross
 *   the fog boundary.
 * - Full observer camera/data requires an explicit opt-in switch (`observerOptIn: true`).
 * - Every reported contact carries source, uncertainty, and age metadata derived
 *   strictly from `deliveredContact()` / `fairGeneralView()`.
 */
import type { ArmyId, Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import {
  commandPostView,
  deliveredContact,
  type CommandPostView,
  type HQContact,
  type IntelStaleness,
} from './playerFogView.js';

export const MAX_ROUTE_WAYPOINTS = 16;
export const MAX_RECEIPTS_RETAINED = 128;

export type CommandPostViewMode = 'army-fog' | 'observer';

export type DelegationMode = 'auto-command' | 'player-hold' | 'delegated-flank' | 'delegated-reserve';

export type ReceiptLifecycle = 'queued' | 'accepted' | 'rejected' | 'superseded' | 'expired';

export interface RouteWaypoint {
  readonly x: number;
  readonly z: number;
}

export interface SanitizedRoute {
  readonly groupIndex: number;
  readonly groupId: string;
  readonly waypoints: readonly RouteWaypoint[];
  readonly totalDistanceM: number;
  readonly clampedCount: number;
  readonly droppedCount: number;
}

export interface ContactReportMeta extends HQContact {
  readonly sourceChannel: 'army_report';
  readonly isStale: boolean;
  readonly label: string;
}

export interface FriendlyUnitSnapshot {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly armyId: ArmyId;
  readonly x: number;
  readonly z: number;
  readonly aliveCount: number;
  readonly initialCount: number;
  readonly cohesion: number;
  readonly avgStamina: number;
  readonly isRouting: boolean;
  readonly locked: boolean;
  readonly heldBack: boolean;
  readonly stalled: boolean;
  readonly crowded: boolean;
  readonly goalX: number;
  readonly goalZ: number;
  readonly currentTask: string | null;
  readonly issuerSlot: number | null;
  readonly delegation: DelegationMode;
}

export interface ObserverEnemySnapshot {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly armyId: ArmyId;
  readonly x: number;
  readonly z: number;
  readonly aliveCount: number;
  readonly isRouting: boolean;
  readonly goalX: number;
  readonly goalZ: number;
}

export interface CommandPostReceipt {
  readonly id: number;
  readonly tick: number;
  readonly groupIndex: number;
  readonly groupId: string;
  readonly order: Directive;
  readonly status: ReceiptLifecycle;
  readonly reason: string;
  readonly origin: 'player' | 'delegated';
}

export interface GuidedMissionSnapshot {
  readonly schemaVersion: 'v4-s3-t8-guided-v1';
  readonly viewMode: CommandPostViewMode;
  readonly observerOptIn: boolean;
  readonly side: ArmyId;
  readonly tick: number;
  readonly scenarioId: string;
  readonly boardWidth: number;
  readonly boardDepth: number;
  readonly focusedGroupIndex: number | null;
  readonly friendlyUnits: readonly FriendlyUnitSnapshot[];
  readonly contacts: readonly ContactReportMeta[];
  readonly commandPost: CommandPostView;
  readonly routes: readonly SanitizedRoute[];
  readonly receipts: readonly CommandPostReceipt[];
  readonly observerEnemies: readonly ObserverEnemySnapshot[] | null;
  readonly summary: {
    readonly friendlyAlive: number;
    readonly friendlyGroups: number;
    readonly contactCount: number;
    readonly worstStaleness: IntelStaleness | 'none';
    readonly fogSafe: boolean;
  };
}

export interface BuildGuidedMissionOptions {
  readonly side: ArmyId;
  readonly observerOptIn?: boolean;
  readonly focusedGroupIndex?: number | null;
  readonly routesByGroup?: ReadonlyMap<number, readonly RouteWaypoint[]>;
  readonly delegationByGroup?: ReadonlyMap<number, DelegationMode>;
  readonly receipts?: readonly CommandPostReceipt[];
}

const STALENESS_ORDER: readonly IntelStaleness[] = ['fresh', 'aging', 'stale', 'expired'];

function round2(n: number): number {
  return Number(n.toFixed(2));
}

export function sanitizeRouteWaypoints(
  sim: BattleSimulation,
  side: ArmyId,
  groupIndex: number,
  rawPoints: readonly RouteWaypoint[],
): SanitizedRoute | null {
  const f = sim.formations[groupIndex];
  if (!f || f.armyId !== side || f.aliveCount <= 0) return null;

  const halfW = sim.terrain.width * 0.5;
  const halfD = sim.terrain.depth * 0.5;
  const waypoints: RouteWaypoint[] = [];
  let clampedCount = 0;
  let droppedCount = 0;

  for (const pt of rawPoints) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.z)) {
      droppedCount++;
      continue;
    }
    if (waypoints.length >= MAX_ROUTE_WAYPOINTS) {
      droppedCount++;
      continue;
    }
    const cx = Math.max(-halfW, Math.min(halfW, pt.x));
    const cz = Math.max(-halfD, Math.min(halfD, pt.z));
    if (cx !== pt.x || cz !== pt.z) clampedCount++;
    waypoints.push({ x: round2(cx), z: round2(cz) });
  }

  let totalDistanceM = 0;
  if (waypoints.length > 0) {
    totalDistanceM += Math.hypot(waypoints[0].x - f.centroidX, waypoints[0].z - f.centroidZ);
    for (let i = 1; i < waypoints.length; i++) {
      totalDistanceM += Math.hypot(
        waypoints[i].x - waypoints[i - 1].x,
        waypoints[i].z - waypoints[i - 1].z,
      );
    }
  }

  return {
    groupIndex: f.index,
    groupId: f.id,
    waypoints,
    totalDistanceM: round2(totalDistanceM),
    clampedCount,
    droppedCount,
  };
}

export function buildContactMeta(sim: BattleSimulation, side: ArmyId): readonly ContactReportMeta[] {
  const contact = deliveredContact(sim, side);
  if (!contact) return [];
  const ageSec = (contact.ageTicks / 20).toFixed(2);
  const label = `${contact.sourceName} ${contact.frontEngaged ? 'engaged' : 'spotted'} (${ageSec}s ago, ±${contact.uncertaintyRadiusM}m)`;
  return [
    {
      ...contact,
      sourceChannel: 'army_report',
      isStale: contact.staleness === 'stale' || contact.staleness === 'expired',
      label,
    },
  ];
}

export function resolveSafeGroupFocus(
  sim: BattleSimulation,
  side: ArmyId,
  requestedIndex: number | null | undefined,
): number | null {
  if (requestedIndex === null || requestedIndex === undefined) return null;
  if (!Number.isInteger(requestedIndex) || requestedIndex < 0) return null;
  const f = sim.formations[requestedIndex];
  if (!f || f.armyId !== side || f.aliveCount <= 0) return null;
  return f.index;
}

export function formatConciseReceipt(receipt: CommandPostReceipt): string {
  const sec = (receipt.tick / 20).toFixed(1);
  return `[t=${sec}s] ${receipt.groupId} → ${receipt.order} (${receipt.status}: ${receipt.reason})`;
}

/** Builds a strictly fog-safe (default) or explicit opt-in observer view of the Command Post. */
export function buildGuidedMissionSnapshot(
  sim: BattleSimulation,
  options: BuildGuidedMissionOptions,
): GuidedMissionSnapshot {
  const { side, observerOptIn = false } = options;
  const viewMode: CommandPostViewMode = observerOptIn === true ? 'observer' : 'army-fog';
  const missionState = sim.mission?.current;
  const cpView = commandPostView(sim, side);
  const contacts = buildContactMeta(sim, side);
  const focusedGroupIndex = resolveSafeGroupFocus(sim, side, options.focusedGroupIndex);

  const friendlyUnits: FriendlyUnitSnapshot[] = [];
  let friendlyAlive = 0;

  for (const f of sim.formations) {
    if (f.armyId !== side) continue;
    const g = missionState?.groups[f.index];
    friendlyAlive += f.aliveCount;
    const defaultDelegation: DelegationMode = g?.lock ? 'player-hold' : 'auto-command';
    const delegation = options.delegationByGroup?.get(f.index) ?? defaultDelegation;
    friendlyUnits.push({
      index: f.index,
      id: f.id,
      name: f.name,
      armyId: f.armyId,
      x: round2(f.centroidX),
      z: round2(f.centroidZ),
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      cohesion: round2(f.cohesion),
      avgStamina: round2(f.avgStamina),
      isRouting: f.isRouting,
      locked: !!g?.lock,
      heldBack: g ? !g.released : false,
      stalled: !!g?.stuck,
      crowded: !!g?.crowded,
      goalX: round2(g?.goalX ?? f.movement.goalX),
      goalZ: round2(g?.goalZ ?? f.movement.goalZ),
      currentTask: g?.field?.order.task ?? null,
      issuerSlot: g?.field?.order.issuer?.slot ?? null,
      delegation,
    });
  }

  const routes: SanitizedRoute[] = [];
  if (options.routesByGroup) {
    for (const [groupIndex, rawPts] of options.routesByGroup.entries()) {
      const sanitized = sanitizeRouteWaypoints(sim, side, groupIndex, rawPts);
      if (sanitized && sanitized.waypoints.length > 0) {
        routes.push(sanitized);
      }
    }
  }

  let worstStaleness: IntelStaleness | 'none' = 'none';
  for (const c of contacts) {
    if (
      worstStaleness === 'none' ||
      STALENESS_ORDER.indexOf(c.staleness) > STALENESS_ORDER.indexOf(worstStaleness)
    ) {
      worstStaleness = c.staleness;
    }
  }

  // Strictly null unless the caller explicitly sets observerOptIn: true.
  let observerEnemies: ObserverEnemySnapshot[] | null = null;
  if (observerOptIn === true) {
    observerEnemies = sim.formations
      .filter((f) => f.armyId !== side)
      .map((f) => {
        const g = missionState?.groups[f.index];
        return {
          index: f.index,
          id: f.id,
          name: f.name,
          armyId: f.armyId,
          x: round2(f.centroidX),
          z: round2(f.centroidZ),
          aliveCount: f.aliveCount,
          isRouting: f.isRouting,
          goalX: round2(g?.goalX ?? f.movement.goalX),
          goalZ: round2(g?.goalZ ?? f.movement.goalZ),
        };
      });
  }

  const receipts = (options.receipts ?? []).slice(-MAX_RECEIPTS_RETAINED);

  return {
    schemaVersion: 'v4-s3-t8-guided-v1',
    viewMode,
    observerOptIn: observerOptIn === true,
    side,
    tick: sim.tick,
    scenarioId: sim.scenario.id,
    boardWidth: sim.terrain.width,
    boardDepth: sim.terrain.depth,
    focusedGroupIndex,
    friendlyUnits,
    contacts,
    commandPost: cpView,
    routes,
    receipts,
    observerEnemies,
    summary: {
      friendlyAlive,
      friendlyGroups: friendlyUnits.length,
      contactCount: contacts.length,
      worstStaleness,
      fogSafe: observerOptIn !== true,
    },
  };
}
