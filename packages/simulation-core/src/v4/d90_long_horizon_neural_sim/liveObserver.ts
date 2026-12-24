import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { fairGeneralView } from '../../v3/generalView.js';
import type {
  D84LawfulObservation,
  D84LawfulReport,
  D84Sector,
  D84TheaterId,
  D90TheaterId,
} from './types.js';

export interface D90SideFrame {
  readonly objX: number;
  readonly objZ: number;
  readonly objRadius: number;
  /** Unit vector pointing from own army's start toward the objective/enemy. */
  readonly fwdX: number;
  readonly fwdZ: number;
  /** Unit vector pointing to the side's local right flank. */
  readonly rightX: number;
  readonly rightZ: number;
  readonly halfWidth: number;
}

export interface D90LiveExtractionResult {
  readonly observation: D84LawfulObservation;
  readonly frame: D90SideFrame;
  readonly fogLeakViolations: number;
  readonly reportCount: number;
  readonly unspottedEnemyGroupsExposed: number;
}

const REPORT_MAX_AGE_TICKS = 160;

export function mapTheaterToD84(theater: D90TheaterId): D84TheaterId {
  if (theater === 'v3_mixed_crossing') return 'river_crossing';
  if (theater === 'v4_supply_lines') return 'supply_lines';
  return 'contested_ridge';
}

/**
 * Computes a side-local orthonormal basis (fwd, right) from ONLY the side's own
 * starting positions and the public objective zone. Never reads enemy formations.
 */
export function computeSideFrame(sim: BattleSimulation, side: ArmyId): D90SideFrame {
  const mission = sim.scenario.mission;
  const objX = mission?.x ?? 0;
  const objZ = mission?.z ?? 0;
  const objRadius = mission?.radius ?? 64;

  let sx = 0;
  let sz = 0;
  let count = 0;
  for (const f of sim.scenario.formations) {
    if (f.armyId !== side) continue;
    sx += f.x;
    sz += f.z;
    count += 1;
  }
  const cx = count > 0 ? sx / count : side === 0 ? 0 : 0;
  const cz = count > 0 ? sz / count : side === 0 ? 150 : -150;
  const dx = objX - cx;
  const dz = objZ - cz;
  const len = Math.hypot(dx, dz) || 1;
  const fwdX = dx / len;
  const fwdZ = dz / len;
  // Right-hand perpendicular in X-Z plane (rotated +90 deg from forward)
  const rightX = -fwdZ;
  const rightZ = fwdX;

  return {
    objX,
    objZ,
    objRadius,
    fwdX,
    fwdZ,
    rightX,
    rightZ,
    halfWidth: Math.max(90, objRadius * 1.4),
  };
}

export function classifySector(
  x: number,
  z: number,
  frame: D90SideFrame,
): D84Sector {
  const lateral = (x - frame.objX) * frame.rightX + (z - frame.objZ) * frame.rightZ;
  if (lateral < -38) return 'left';
  if (lateral > 38) return 'right';
  return 'center';
}

/**
 * Extracts a strictly fog-safe D84LawfulObservation from a live BattleSimulation.
 * All enemy knowledge enters exclusively via `fairGeneralView(sim, side)`'s
 * delivered reports/dispatches channel. Unspotted enemy formation positions,
 * counts, health, morale, and queued orders are NEVER read.
 */
export function extractLiveLawfulObservation(
  sim: BattleSimulation,
  side: ArmyId,
  theater: D90TheaterId,
  maxTicks: number,
): D90LiveExtractionResult {
  const view = fairGeneralView(sim, side);
  const frame = computeSideFrame(sim, side);

  let fogLeakViolations = 0;
  let unspottedEnemyGroupsExposed = 0;

  const ownAlive = { left: 0, center: 0, right: 0 };
  let totalAlive = 0;
  let routing = 0;
  let reserveReady = 0;
  let moraleSum = 0;
  let staminaSum = 0;
  let tokenSum = 0;
  let ownInitial = 0;
  let ownGroupsCount = 0;

  for (const g of view.groups) {
    if (g.relation !== 'own') {
      // Only delivered report pseudo-groups (`report-...`) are allowed in fairGeneralView.
      if (!g.id.startsWith('report-')) {
        fogLeakViolations += 1;
        unspottedEnemyGroupsExposed += 1;
      }
      continue;
    }

    const sector = classifySector(g.x, g.z, frame);
    ownAlive[sector] += g.people;
    totalAlive += g.people;
    ownInitial += g.initial;
    if (g.retreating) routing += g.people;
    if (g.heldBack) reserveReady += g.people;
    const f = sim.formations[g.index];
    moraleSum += (f ? f.morale : g.cohesion) * Math.max(1, g.people);
    staminaSum += g.energy * Math.max(1, g.people);
    tokenSum += Math.min(1, g.stock / 100);
    ownGroupsCount += 1;
  }

  const weightDenom = Math.max(1, totalAlive);
  const avgMorale = moraleSum / weightDenom;
  const avgStamina = staminaSum / weightDenom;
  const avgStock = ownGroupsCount > 0 ? tokenSum / ownGroupsCount : 1;
  const supply = Math.max(0, Math.min(1, 0.55 * avgStamina + 0.45 * avgStock));
  const ownDeaths = Math.max(0, ownInitial - totalAlive);

  // Lawful objective control strictly from public zone control ticks / presence
  const ownControlTicks = view.contest?.own ?? 0;
  const otherControlTicks = view.contest?.other ?? 0;
  const totalControlTicks = ownControlTicks + otherControlTicks;
  const objectiveControl =
    totalControlTicks > 0 ? ownControlTicks / totalControlTicks : 0.5;
  const objectiveDelta =
    totalControlTicks > 0
      ? (ownControlTicks - otherControlTicks) / Math.max(20, totalControlTicks)
      : 0;

  // Lawful enemy reports strictly from delivered report channel (no future ticks!)
  const reports: D84LawfulReport[] = [];
  for (const g of view.groups) {
    if (g.relation !== 'other') continue;
    if (!g.id.startsWith('report-')) continue;
    const parts = g.id.split('-');
    const observedTick = Number(parts[2] ?? sim.tick);
    if (!Number.isFinite(observedTick) || observedTick > sim.tick) {
      fogLeakViolations += 1;
      continue;
    }
    const ageTicks = Math.max(0, sim.tick - observedTick);
    if (ageTicks > REPORT_MAX_AGE_TICKS) continue;
    const rawConfidence = 0.85;
    const decay = Math.exp(-ageTicks / 120);
    const decayedConfidence = Math.max(0.08, Math.min(1, rawConfidence * decay));
    const sector = classifySector(g.x, g.z, frame);
    // Scale coarse front-span estimate to battalion-equivalent strength signal
    const estimatedStrength = Math.max(60, Math.min(900, g.people * 12));
    reports.push({
      sector,
      observedTick,
      ageTicks,
      estimatedStrength,
      rawConfidence,
      decayedConfidence,
      pressureSignal: Math.min(1, estimatedStrength / 700),
    });
  }

  // Also include valid delivered dispatches as lawful situational reports (never future ticks)
  for (const d of view.dispatches) {
    if (d.arrives > sim.tick || d.observed > sim.tick || d.observed > d.arrives) {
      fogLeakViolations += 1;
      continue;
    }
    const ageTicks = Math.max(0, sim.tick - d.observed);
    const src = view.groups.find((g) => g.relation === 'own' && g.index === d.source);
    if (!src || src.relation !== 'own') continue;
    const sector = classifySector(src.x, src.z, frame);
    const rawConfidence = 0.65;
    const decayedConfidence = Math.max(0.08, rawConfidence * Math.exp(-ageTicks / 140));
    reports.push({
      sector,
      observedTick: d.observed,
      ageTicks,
      estimatedStrength:
        d.cause === 'pressure' || d.cause === 'losses'
          ? 420
          : d.cause === 'blocked'
            ? 320
            : 240,
      rawConfidence,
      decayedConfidence,
      pressureSignal: d.cause === 'pressure' || d.cause === 'losses' ? 0.8 : 0.45,
    });
  }

  const progress = sim.tick / Math.max(1, maxTicks);
  const theaterPhase: 'opening' | 'mid' | 'endgame' =
    progress < 0.25 ? 'opening' : progress < 0.72 ? 'mid' : 'endgame';

  return {
    observation: {
      tick: sim.tick,
      maxTicks,
      theater: mapTheaterToD84(theater),
      seat: side,
      own: {
        alive: ownAlive,
        totalAlive,
        deaths: ownDeaths,
        routing,
        supply,
        morale: Math.max(0, Math.min(1, avgMorale)),
        objectiveControl,
        reserveReady,
      },
      reports,
      objectiveDelta,
      theaterPhase,
    },
    frame,
    fogLeakViolations,
    reportCount: reports.length,
    unspottedEnemyGroupsExposed,
  };
}
