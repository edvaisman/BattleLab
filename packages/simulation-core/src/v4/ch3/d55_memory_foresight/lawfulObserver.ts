/**
 * Neon #164 Delivery 55 — Lawful Observer Boundary.
 *
 * Extracts strictly lawful, aged, uncertain observations from a real
 * `BattleSimulation` (via `fairGeneralView`) without ever accessing enemy
 * ground-truth positions, `pendingReports`, future orders, or private logs.
 */

import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { fairGeneralView } from '../../../v3/generalView.js';
import { MEMORY_TICKS } from '../../../v3/knowledge.js';
import {
  COMMANDER_ROLES,
  type CommanderPosture,
  type CommanderRole,
  type LawfulReport,
  type LawfulReviewObservation,
  type OwnCommanderStatus,
  type SectorId,
} from './types.js';

export const DEFAULT_STALE_AGE_TICKS = 100;

const FORBIDDEN_KEYS = new Set([
  'hiddenEnemies',
  'pendingReports',
  'privatePlans',
  'futureInstructions',
  'unseenRoutes',
  'trueSectorPressure',
  'truePrimarySector',
  'trueHypothesis',
  'groundTruth',
  'enemyFormations',
  'oracleScore',
]);

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function coordinateToSector(
  x: number,
  z: number,
  width: number,
  depth: number,
  side: ArmyId,
): SectorId {
  const halfW = Math.max(1, width * 0.5);
  const halfD = Math.max(1, depth * 0.5);
  const signedForward = side === 0 ? z / halfD : -z / halfD;
  const signedLateral = side === 0 ? x / halfW : -x / halfW;
  if (signedForward < -0.35) return 'rear';
  if (signedLateral < -0.25) return 'left';
  if (signedLateral > 0.25) return 'right';
  return 'center';
}

export function computeLawfulReportConfidence(
  ageTicks: number,
  spanEstimate: number,
  engaged: boolean,
  staleThresholdTicks: number = DEFAULT_STALE_AGE_TICKS,
): number {
  const safeAge = Math.max(0, ageTicks);
  const agePenalty = Math.min(0.8, safeAge / Math.max(1, staleThresholdTicks * 2.2));
  const spanBonus = Math.min(0.2, Math.max(0, spanEstimate - 6) * 0.015);
  const engagedBonus = engaged ? 0.18 : 0;
  return Number(clamp01(0.6 - agePenalty + spanBonus + engagedBonus).toFixed(6));
}

function mapTaskToPosture(task: string): CommanderPosture {
  switch (task) {
    case 'charge':
    case 'attack':
    case 'engage':
    case 'advance':
      return 'commit';
    case 'scout':
    case 'probe':
      return 'scout';
    case 'reinforce':
    case 'support':
      return 'reinforce';
    case 'reserve':
      return 'reserve';
    case 'screen':
      return 'screen';
    default:
      return 'hold';
  }
}

/**
 * Extracts a strictly lawful `LawfulReviewObservation` from a live
 * `BattleSimulation` running `command-v1`.
 *
 * Throws if `sim` is not running a `command-v1` mission.
 * Never reads enemy formations, `pendingReports`, or future directives.
 */
export function extractLawfulObservationFromSim(
  sim: BattleSimulation,
  side: ArmyId,
  reviewIndex: number,
  staleThresholdTicks: number = DEFAULT_STALE_AGE_TICKS,
): LawfulReviewObservation {
  const mission = sim.mission;
  if (!mission?.current.command || mission.spec.engine !== 'command-v1') {
    throw new Error('extractLawfulObservationFromSim requires a command-v1 mission');
  }

  const width = Math.max(1, sim.terrain.width);
  const depth = Math.max(1, sim.terrain.depth);
  const view = fairGeneralView(sim, side);

  const ownGroups = view.groups.filter((g) => g.relation === 'own');
  const ownCommanders: OwnCommanderStatus[] = COMMANDER_ROLES.map((role: CommanderRole, idx) => {
    const g = ownGroups[idx % Math.max(1, ownGroups.length)];
    if (!g) {
      return {
        commanderId: `cmd-${side}-${role}`,
        role,
        sector: role === 'left_flank' ? 'left' : role === 'right_flank' ? 'right' : role === 'reserve' ? 'rear' : 'center',
        strengthRatio: 0,
        cohesion: 0,
        posture: 'reserve',
        engaged: false,
        ticksSinceOrder: 0,
      };
    }
    const initial = 'initial' in g && typeof g.initial === 'number' && g.initial > 0 ? g.initial : Math.max(1, g.people);
    const cohesion = 'cohesion' in g && typeof g.cohesion === 'number' ? clamp01(g.cohesion) : 0.7;
    const task = 'assignment' in g && typeof g.assignment === 'string' ? g.assignment : 'hold';
    const lastAssigned = 'lastAssigned' in g && typeof g.lastAssigned === 'number' ? g.lastAssigned : 0;
    const stalled = 'stalled' in g ? Boolean(g.stalled) : false;

    return {
      commanderId: `cmd-${side}-${role}`,
      role,
      sector: coordinateToSector(g.x, g.z, width, depth, side),
      strengthRatio: clamp01(g.people / initial),
      cohesion,
      posture: mapTaskToPosture(task),
      engaged: stalled || g.retreating,
      ticksSinceOrder: Math.max(0, sim.tick - lastAssigned),
    };
  });

  const deliveredReports: LawfulReport[] = [];
  const rawReport = mission.current.reports[side];
  if (
    rawReport &&
    rawReport.army === side &&
    Number.isInteger(rawReport.source) &&
    sim.formations[rawReport.source]?.armyId === side &&
    Number.isInteger(rawReport.tick) &&
    Number.isInteger(rawReport.received) &&
    rawReport.tick >= 0 &&
    rawReport.tick <= rawReport.received &&
    rawReport.received <= sim.tick &&
    sim.tick - rawReport.tick < MEMORY_TICKS
  ) {
    const reportId = `report-${rawReport.source}-${rawReport.tick}`;
    const viewGroup = view.groups.find((g) => g.relation === 'other' && g.id === reportId);
    if (viewGroup && Number.isFinite(viewGroup.x) && Number.isFinite(viewGroup.z)) {
      const ageTicks = Math.max(0, sim.tick - rawReport.tick);
      const spanEstimate = Math.max(1, Math.round(rawReport.front?.span ?? viewGroup.people ?? 10));
      const engaged = Boolean(rawReport.front?.engaged ?? false);
      const confidence = computeLawfulReportConfidence(
        ageTicks,
        spanEstimate,
        engaged,
        staleThresholdTicks,
      );
      deliveredReports.push({
        reportId,
        observerGroupId: sim.formations[rawReport.source]?.id ?? `group-${rawReport.source}`,
        observedTick: rawReport.tick,
        receivedTick: rawReport.received,
        ageTicks,
        sector: coordinateToSector(viewGroup.x, viewGroup.z, width, depth, side),
        x: Number(viewGroup.x.toFixed(3)),
        z: Number(viewGroup.z.toFixed(3)),
        spanEstimate,
        engaged,
        confidence,
        stale: ageTicks >= staleThresholdTicks,
      });
    }
  }

  const totalInitial = Math.max(1, view.own.initial);
  const progress = clamp01(
    (view.own.arrived + view.own.claims * 12 + view.own.present * 0.4) / totalInitial,
  );

  const obs: LawfulReviewObservation = {
    tick: sim.tick,
    reviewIndex,
    side,
    boardWidth: width,
    boardDepth: depth,
    ownScoreProgress: Number(progress.toFixed(4)),
    ownCommanders,
    deliveredReports,
    objectiveSector: 'center',
  };

  return obs;
}

/**
 * Runtime audit confirming no forbidden ground-truth fields leaked into an observation.
 */
export function verifyLawfulIsolation(obj: unknown): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  const seen = new WeakSet<object>();

  function walk(val: unknown, path: string): void {
    if (val === null || typeof val !== 'object') return;
    if (seen.has(val as object)) return;
    seen.add(val as object);
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        walk(val[i], `${path}[${i}]`);
      }
      return;
    }
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) {
        violations.push(`${path}.${k}`);
      }
      walk(v, `${path}.${k}`);
    }
  }

  walk(obj, 'obs');
  return { ok: violations.length === 0, violations };
}
