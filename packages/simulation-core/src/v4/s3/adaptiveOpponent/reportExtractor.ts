import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { fairGeneralView } from '../../../v3/generalView.js';
import { MEMORY_TICKS } from '../../../v3/knowledge.js';
import type { DeliveredReport, SectorId } from './types.js';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Maps a board coordinate to a coarse sector from the perspective of `side`,
 * using ONLY public board dimensions (`width`, `depth`).
 */
export function coordinateToSector(
  x: number,
  z: number,
  width: number,
  depth: number,
  side: ArmyId,
): SectorId {
  const halfW = Math.max(1, width * 0.5);
  const halfD = Math.max(1, depth * 0.5);
  // Flip axes so left/right/rear are normalized to the observing side's frame.
  const signedForward = side === 0 ? z / halfD : -z / halfD;
  const signedLateral = side === 0 ? x / halfW : -x / halfW;
  if (signedForward < -0.35) return 'rear';
  if (signedLateral < -0.25) return 'left';
  if (signedLateral > 0.25) return 'right';
  return 'center';
}

export function computeReportConfidence(
  ageTicks: number,
  forestCover: number,
  spanEstimate: number,
  engaged: boolean,
): number {
  const agePenalty = Math.min(0.75, Math.max(0, ageTicks) / MEMORY_TICKS);
  const coverPenalty = clamp01(forestCover) * 0.22;
  const spanBonus = Math.min(0.22, Math.max(0, spanEstimate - 6) * 0.015);
  const engagedBonus = engaged ? 0.2 : 0;
  return Number(clamp01(0.55 - agePenalty - coverPenalty + spanBonus + engagedBonus).toFixed(6));
}

/**
 * Extracts strictly the opponent's OWN legally delivered report from a real
 * BattleSimulation instance. Mirrors the playerFogView / fairGeneralView boundary:
 * - Never accesses enemy formations, pendingReports, future orders, or private logs.
 * - Rejects reports belonging to the other army, future-dated reports, and expired reports.
 */
export function extractDeliveredReportFromSim(
  sim: BattleSimulation,
  side: ArmyId,
): DeliveredReport | null {
  const mission = sim.mission;
  const r = mission?.current.reports[side];
  if (
    !mission?.current.command ||
    mission.spec.engine !== 'command-v1' ||
    !r ||
    r.army !== side ||
    !Number.isInteger(r.source) ||
    sim.formations[r.source]?.armyId !== side ||
    !Number.isInteger(r.tick) ||
    !Number.isInteger(r.received) ||
    r.tick < 0 ||
    r.tick > r.received ||
    r.received > sim.tick ||
    sim.tick - r.tick >= MEMORY_TICKS
  ) {
    return null;
  }

  const view = fairGeneralView(sim, side);
  const reportId = `report-${r.source}-${r.tick}`;
  const group = view.groups.find((g) => g.relation === 'other' && g.id === reportId);
  if (!group || !Number.isFinite(group.x) || !Number.isFinite(group.z)) {
    return null;
  }

  const ageTicks = sim.tick - r.tick;
  const cover = sim.terrain.getForestCover(group.x, group.z);
  const spanEstimate = Math.max(1, Math.round(r.front?.span ?? 10));
  const engaged = Boolean(r.front?.engaged);
  const sector = coordinateToSector(group.x, group.z, sim.terrain.width, sim.terrain.depth, side);

  return {
    reportId,
    observerGroupIndex: r.source,
    observedTick: r.tick,
    receivedTick: r.received,
    sector,
    x: group.x,
    z: group.z,
    spanEstimate,
    engaged,
    confidence: computeReportConfidence(ageTicks, cover, spanEstimate, engaged),
  };
}

const VALID_SECTORS = new Set<SectorId>(['left', 'center', 'right', 'rear']);

/**
 * Strict allowlist sanitizer fixing #161 5b:
 * strips ANY private fields (labelledPlayName, privateGame1Logs, unplayedOutcomeScores,
 * hiddenEnemies, privatePlans, unseenRoutes, unusedAlternativeScores, futureInstructions)
 * before data can enter rematch belief state.
 */
export function sanitizeDeliveredReports(raw: ReadonlyArray<unknown>): DeliveredReport[] {
  const clean: DeliveredReport[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.reportId !== 'string' ||
      !Number.isInteger(obj.observerGroupIndex) ||
      !Number.isInteger(obj.observedTick) ||
      !Number.isInteger(obj.receivedTick) ||
      typeof obj.sector !== 'string' ||
      !VALID_SECTORS.has(obj.sector as SectorId) ||
      typeof obj.x !== 'number' ||
      !Number.isFinite(obj.x) ||
      typeof obj.z !== 'number' ||
      !Number.isFinite(obj.z) ||
      typeof obj.spanEstimate !== 'number' ||
      !Number.isFinite(obj.spanEstimate) ||
      typeof obj.engaged !== 'boolean' ||
      typeof obj.confidence !== 'number' ||
      !Number.isFinite(obj.confidence)
    ) {
      continue;
    }
    if ((obj.observedTick as number) < 0 || (obj.receivedTick as number) < (obj.observedTick as number)) {
      continue;
    }
    // Reconstruct a fresh object with ONLY the allowlisted public report fields.
    clean.push({
      reportId: obj.reportId,
      observerGroupIndex: obj.observerGroupIndex as number,
      observedTick: obj.observedTick as number,
      receivedTick: obj.receivedTick as number,
      sector: obj.sector as SectorId,
      x: obj.x,
      z: obj.z,
      spanEstimate: Math.max(1, obj.spanEstimate),
      engaged: obj.engaged,
      confidence: clamp01(obj.confidence),
    });
  }
  return clean;
}
