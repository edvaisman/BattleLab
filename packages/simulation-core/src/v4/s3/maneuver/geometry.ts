import type { BattlefieldTerrain, CrossingPoint } from '@battlelab/terrain';
import type { FormationRuntimeState as Group } from '../../../types.js';
import type { V4ManeuverConfig } from './types.js';

export interface Point2D {
  x: number;
  z: number;
}

export interface CrossingGeometryPlan {
  crossingId: string;
  isBridge: boolean;
  /** Physical width of the crossing deck or ford. */
  rawWidth: number;
  /** Usable frontage after safety edge buffers. */
  usableFrontage: number;
  /** Max files abreast given unit lateral spacing. */
  maxFiles: number;
  /** Ordered traversal waypoints from near bank to far bank. */
  approachNear: Point2D;
  mouthNear: Point2D;
  center: Point2D;
  mouthFar: Point2D;
  exitFar: Point2D;
  /** Column formation depth/width while traversing the crossing. */
  columnWidth: number;
  columnDepth: number;
  /** Deployed line formation width/depth after clearing the far mouth. */
  deployedLineWidth: number;
  deployedLineDepth: number;
}

export interface CountermarchStep {
  rank: number;
  x: number;
  z: number;
  facing: number;
  phase: 'withdraw_through_files' | 'reform_rear' | 'hold_front';
}

export interface AlternatingBoundStep {
  boundIndex: number;
  movingElement: 'A' | 'B';
  coveringElement: 'A' | 'B';
  movingTarget: Point2D;
  coveringAnchor: Point2D;
}

export interface SafeReliefPlan {
  laneWidth: number;
  incomingLaneOffsetX: number;
  outgoingLaneOffsetX: number;
  outgoingStagingPoint: Point2D;
  incomingHandoverPoint: Point2D;
  lanesClear: boolean;
}

export interface MountedDisengagementAssessment {
  formationIdx: number;
  hasClearance: boolean;
  requiredClearance: number;
  availableRearClearance: number;
  blockedBy: 'none' | 'terrain_boundary' | 'river' | 'obstacle' | 'ally';
  escapePoint: Point2D;
}

/**
 * Compute real physical ford/bridge geometry waypoints, usable frontage,
 * and column-to-line deployment dimensions for a crossing.
 *
 * `fromSide`: +1 if approaching from +Z (south), -1 if approaching from -Z (north).
 */
export function buildCrossingGeometry(
  terrain: BattlefieldTerrain,
  crossing: CrossingPoint,
  fromSide: 1 | -1,
  unitCount: number,
  spacing = 1.6,
  mouthBuffer = 4,
): CrossingGeometryPlan {
  const edgeBuffer = crossing.isBridge ? 1.0 : 1.5;
  const usableFrontage = Math.max(spacing, crossing.width - edgeBuffer * 2);
  const maxFiles = Math.max(1, Math.floor(usableFrontage / spacing));
  const colFiles = Math.max(1, Math.min(maxFiles, Math.ceil(Math.sqrt(Math.max(1, unitCount)))));
  const colRanks = Math.max(1, Math.ceil(Math.max(1, unitCount) / colFiles));

  const lineFiles = Math.max(colFiles, Math.min(Math.max(1, unitCount), Math.max(colFiles * 2, 8)));
  const lineRanks = Math.max(1, Math.ceil(Math.max(1, unitCount) / lineFiles));

  const halfRiver = terrain.riverHalfWidth;
  const mouthDist = halfRiver + mouthBuffer;
  const approachDist = mouthDist + Math.max(12, colRanks * spacing * 0.65);
  const exitDist = mouthDist + Math.max(14, lineRanks * spacing + 8);

  return {
    crossingId: crossing.id,
    isBridge: crossing.isBridge,
    rawWidth: crossing.width,
    usableFrontage,
    maxFiles,
    approachNear: { x: crossing.x, z: crossing.z + fromSide * approachDist },
    mouthNear: { x: crossing.x, z: crossing.z + fromSide * mouthDist },
    center: { x: crossing.x, z: crossing.z },
    mouthFar: { x: crossing.x, z: crossing.z - fromSide * mouthDist },
    exitFar: { x: crossing.x, z: crossing.z - fromSide * exitDist },
    columnWidth: colFiles * spacing,
    columnDepth: colRanks * spacing,
    deployedLineWidth: lineFiles * spacing,
    deployedLineDepth: lineRanks * spacing,
  };
}

/**
 * Deterministic column-to-line deployment offsets relative to the far exit anchor.
 */
export function computeColumnToLineOffsets(
  unitCount: number,
  targetLineFiles: number,
  spacing = 1.6,
  inColumn = false,
  columnMaxFiles = 4,
): Point2D[] {
  const files = inColumn
    ? Math.max(1, Math.min(columnMaxFiles, unitCount))
    : Math.max(1, Math.min(targetLineFiles, unitCount));
  const offsets: Point2D[] = [];
  for (let i = 0; i < unitCount; i++) {
    const rank = Math.floor(i / files);
    const file = i % files;
    const x = (file - (files - 1) * 0.5) * spacing;
    const z = rank * spacing;
    offsets.push({ x, z });
  }
  return offsets;
}

/**
 * Deterministic countermarch plan: front rank cycles backward through the
 * file intervals while the next rank steps forward to maintain continuous facing.
 */
export function planCountermarch(
  anchorX: number,
  anchorZ: number,
  facing: number,
  rankCount: number,
  rankSpacing = 2.0,
): CountermarchStep[] {
  const steps: CountermarchStep[] = [];
  const sinF = Math.sin(facing);
  const cosF = Math.cos(facing);
  const ranks = Math.max(1, rankCount);
  for (let r = 0; r < ranks; r++) {
    if (r === 0) {
      // Front rank withdraws to the rear slot.
      const offset = -(ranks - 1) * rankSpacing;
      steps.push({
        rank: r,
        x: anchorX + sinF * offset,
        z: anchorZ + cosF * offset,
        facing,
        phase: 'withdraw_through_files',
      });
    } else if (r === 1) {
      steps.push({
        rank: r,
        x: anchorX,
        z: anchorZ,
        facing,
        phase: 'hold_front',
      });
    } else {
      const offset = -(r - 1) * rankSpacing;
      steps.push({
        rank: r,
        x: anchorX + sinF * offset,
        z: anchorZ + cosF * offset,
        facing,
        phase: 'reform_rear',
      });
    }
  }
  return steps;
}

/**
 * Plan alternating bounds (leapfrog overwatch) between two elements A and B
 * from `start` to `goal` with fixed bound length.
 */
export function planAlternatingBounds(
  start: Point2D,
  goal: Point2D,
  boundLength = 18,
): AlternatingBoundStep[] {
  const dx = goal.x - start.x;
  const dz = goal.z - start.z;
  const total = Math.hypot(dx, dz);
  if (total < 1e-6) return [];
  const ux = dx / total;
  const uz = dz / total;
  const count = Math.max(1, Math.ceil(total / Math.max(1, boundLength)));
  const steps: AlternatingBoundStep[] = [];
  let prevAnchor = start;
  for (let i = 0; i < count; i++) {
    const dist = Math.min(total, (i + 1) * boundLength);
    const movingTarget = { x: start.x + ux * dist, z: start.z + uz * dist };
    const movingElement: 'A' | 'B' = i % 2 === 0 ? 'A' : 'B';
    const coveringElement: 'A' | 'B' = movingElement === 'A' ? 'B' : 'A';
    steps.push({
      boundIndex: i,
      movingElement,
      coveringElement,
      movingTarget,
      coveringAnchor: { ...prevAnchor },
    });
    prevAnchor = movingTarget;
  }
  return steps;
}

/**
 * Plan safe relief / lane handover separating outgoing and incoming formations
 * across a lateral clearance envelope so opposing traffic never interpenetrates.
 */
export function planSafeRelief(
  crossing: CrossingPoint,
  incomingWidth: number,
  outgoingWidth: number,
  nearSide: 1 | -1,
  halfRiver: number,
  mouthBuffer = 4,
): SafeReliefPlan {
  const minLaneSep = Math.max(2.0, (incomingWidth + outgoingWidth) * 0.5 + 2.0);
  const availableHalf = Math.max(1, crossing.width * 0.5 - 1.0);
  const lanesClear = crossing.width >= incomingWidth + outgoingWidth + 2.0;
  const offset = Math.min(availableHalf * 0.6, minLaneSep * 0.5);
  const stagingZ = crossing.z + nearSide * (halfRiver + mouthBuffer + 10);
  return {
    laneWidth: crossing.width,
    incomingLaneOffsetX: -offset,
    outgoingLaneOffsetX: offset,
    outgoingStagingPoint: { x: crossing.x + offset, z: stagingZ + nearSide * 8 },
    incomingHandoverPoint: { x: crossing.x - offset, z: stagingZ },
    lanesClear,
  };
}

/**
 * Check whether two formations have sufficient lateral traffic clearance
 * when passing on adjacent or opposing lanes.
 */
export function checkTrafficClearance(
  a: Pick<Group, 'centroidX' | 'centroidZ' | 'width'>,
  b: Pick<Group, 'centroidX' | 'centroidZ' | 'width'>,
  safetyBuffer = 1.5,
): { clear: boolean; separation: number; required: number } {
  const separation = Math.hypot(b.centroidX - a.centroidX, b.centroidZ - a.centroidZ);
  const required = (a.width + b.width) * 0.5 + safetyBuffer;
  return { clear: separation >= required, separation, required };
}

/**
 * Assess whether a mounted formation has enough physical turning and rearward
 * room to disengage without being pinned against the river, map boundary,
 * obstacles, or another friendly formation.
 */
export function assessMountedDisengagementRoom(
  terrain: BattlefieldTerrain,
  formation: Group,
  allies: readonly Group[],
  cfg: Pick<V4ManeuverConfig, 'mountedTurnRadius' | 'mountedRearClearance'>,
): MountedDisengagementAssessment {
  const required = cfg.mountedTurnRadius + cfg.mountedRearClearance;
  const backX = -Math.sin(formation.facing);
  const backZ = -Math.cos(formation.facing);
  const fx = formation.centroidX;
  const fz = formation.centroidZ;

  let available = required;
  let blockedBy: MountedDisengagementAssessment['blockedBy'] = 'none';

  // Step rearward in 2m increments to measure free disengagement corridor.
  const step = 2;
  for (let d = step; d <= required; d += step) {
    const px = fx + backX * d;
    const pz = fz + backZ * d;
    if (Math.abs(px) > terrain.halfW - 4 || Math.abs(pz) > terrain.halfD - 4) {
      available = d - step;
      blockedBy = 'terrain_boundary';
      break;
    }
    if (terrain.hasRiver) {
      const rz = terrain.getRiverCenterZ(px);
      if (Math.abs(pz - rz) < terrain.riverHalfWidth + 1) {
        const onCrossing = terrain.crossings.some(
          (c) => Math.abs(px - c.x) <= c.width * 0.5 && Math.abs(pz - c.z) <= terrain.riverHalfWidth + 2,
        );
        if (!onCrossing) {
          available = d - step;
          blockedBy = 'river';
          break;
        }
      }
    }
    if (terrain.barrierTime(fx, fz, px, pz, 1.0) !== Infinity) {
      available = d - step;
      blockedBy = 'obstacle';
      break;
    }
    const blockingAlly = allies.find(
      (a) =>
        a !== formation &&
        a.aliveCount > 0 &&
        a.armyId === formation.armyId &&
        Math.hypot(a.centroidX - px, a.centroidZ - pz) < Math.max(4, (a.width + formation.width) * 0.35),
    );
    if (blockingAlly) {
      available = d - step;
      blockedBy = 'ally';
      break;
    }
  }

  return {
    formationIdx: formation.index,
    hasClearance: available >= required,
    requiredClearance: required,
    availableRearClearance: Math.max(0, available),
    blockedBy,
    escapePoint: {
      x: fx + backX * Math.max(0, available),
      z: fz + backZ * Math.max(0, available),
    },
  };
}
