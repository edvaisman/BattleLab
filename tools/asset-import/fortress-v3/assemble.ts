/**
 * Pure deterministic modular fortress assembler for BattleLab V3 preparation.
 *
 * Accepts plain segment snapshots (matching BattlefieldTerrain.fortifications)
 * and emits stable module instance IDs, world transforms, and transformed AABBs
 * backed by assets/packs/fortress-v3/manifest.json.
 *
 * Zero Three.js / DOM dependencies; runs headlessly in Node.js or browsers.
 * License: MIT.
 */

import manifestData from '../../../assets/packs/fortress-v3/manifest.json' with { type: 'json' };

export type FortressFace = 'front' | 'back' | 'west' | 'east';
export type FortressTier = 'LOD0' | 'LOD1' | 'LOD2';
export type SegmentVisualState = 'intact' | 'damaged' | 'breached';
export type FortressModuleId = keyof typeof manifestData.modules;

export interface FortressSegmentSnapshot {
  id: number;
  face: FortressFace;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  centerX: number;
  centerZ: number;
  baseY: number;
  length: number;
  thickness: number;
  height: number;
  hp: number;
  maxHp: number;
  isGate: boolean;
  isTower: boolean;
  breached: boolean;
}

export interface WorldAabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface FortressModuleInstance {
  /** Deterministic stable ID independent of input snapshot order or repeated calls. */
  instanceId: string;
  segmentId: number;
  face: FortressFace;
  moduleId: FortressModuleId;
  tier: FortressTier;
  nodeName: string;
  state: SegmentVisualState;
  position: [number, number, number];
  rotationY: number;
  scale: [number, number, number];
  worldBounds: WorldAabb;
}

export interface FortressAssembly {
  packId: string;
  tier: FortressTier;
  segmentCount: number;
  instances: FortressModuleInstance[];
  countsByModule: Record<string, number>;
  estimatedInstancedBatches: number;
  totalTriangles: number;
  totalVertices: number;
}

const FACE_YAW: Record<FortressFace, number> = {
  front: 0,
  back: Math.PI,
  east: Math.PI * 0.5,
  west: -Math.PI * 0.5,
};

const DAMAGED_RATIO = manifestData.conventions.segmentParameterRanges.damagedHpRatioThreshold;
const REPEAT_UNIT = manifestData.conventions.repeatUnitMetres;
const ENDPOINT_EPS = 0.25;

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

function classifyState(seg: FortressSegmentSnapshot): SegmentVisualState {
  if (seg.breached || seg.hp <= 0) return 'breached';
  const ratio = seg.maxHp > 0 ? seg.hp / seg.maxHp : 1;
  return ratio < DAMAGED_RATIO ? 'damaged' : 'intact';
}

function dist2d(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function computeWorldBounds(
  moduleId: FortressModuleId,
  tier: FortressTier,
  pos: [number, number, number],
  rotY: number,
  scale: [number, number, number],
): WorldAabb {
  const tierMeta = manifestData.modules[moduleId].tiers[tier];
  const [lx0, ly0, lz0] = tierMeta.boundsMinMetres;
  const [lx1, ly1, lz1] = tierMeta.boundsMaxMetres;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (const lx of [lx0, lx1]) {
    for (const ly of [ly0, ly1]) {
      for (const lz of [lz0, lz1]) {
        const sx = lx * scale[0];
        const sy = ly * scale[1];
        const sz = lz * scale[2];
        const wx = pos[0] + sx * c + sz * s;
        const wy = pos[1] + sy;
        const wz = pos[2] - sx * s + sz * c;
        if (wx < minX) minX = wx;
        if (wy < minY) minY = wy;
        if (wz < minZ) minZ = wz;
        if (wx > maxX) maxX = wx;
        if (wy > maxY) maxY = wy;
        if (wz > maxZ) maxZ = wz;
      }
    }
  }
  return {
    minX: round6(minX),
    minY: round6(minY),
    minZ: round6(minZ),
    maxX: round6(maxX),
    maxY: round6(maxY),
    maxZ: round6(maxZ),
  };
}

/**
 * Pure function mapping plain fortification segment snapshots to stable,
 * instancing-ready modular placements. Independent of input ordering and
 * strictly idempotent across repeated or out-of-order snapshots.
 */
export function assembleFortress(
  snapshots: readonly FortressSegmentSnapshot[],
  tier: FortressTier = 'LOD0',
): FortressAssembly {
  // Canonicalize input ordering by segment id so out-of-order snapshots produce identical output.
  const segments = [...snapshots].sort((a, b) => a.id - b.id);
  const stateById = new Map<number, SegmentVisualState>();
  for (const seg of segments) {
    stateById.set(seg.id, classifyState(seg));
  }

  // Geometric adjacency lookup: find same-face neighbors and perpendicular corner neighbors.
  const findEndpointNeighbor = (
    seg: FortressSegmentSnapshot,
    ex: number,
    ez: number,
    sameFace: boolean,
  ): FortressSegmentSnapshot | undefined => {
    for (const other of segments) {
      if (other.id === seg.id) continue;
      if (sameFace ? other.face !== seg.face : other.face === seg.face) continue;
      if (
        dist2d(ex, ez, other.x0, other.z0) <= ENDPOINT_EPS ||
        dist2d(ex, ez, other.x1, other.z1) <= ENDPOINT_EPS
      ) {
        return other;
      }
    }
    return undefined;
  };

  const instances: FortressModuleInstance[] = [];

  for (const seg of segments) {
    const state = stateById.get(seg.id)!;
    const len = seg.length > 0 ? seg.length : Math.hypot(seg.x1 - seg.x0, seg.z1 - seg.z0);
    if (!Number.isFinite(len) || len <= 0) {
      throw new Error(`Invalid fortification segment length for segment ${seg.id}`);
    }
    const ux = (seg.x1 - seg.x0) / len;
    const uz = (seg.z1 - seg.z0) / len;
    const yaw = FACE_YAW[seg.face];
    const localXDirX = Math.cos(yaw);
    const localXDirZ = -Math.sin(yaw);
    const alignsWithSeg = localXDirX * ux + localXDirZ * uz >= 0;

    // Height scale matches authored height cleanly while avoiding distortion on rubble.
    const emit = (
      slotKey: string,
      moduleId: FortressModuleId,
      sCenter: number,
      spanLen: number,
      targetThickness: number,
      scaleY: number,
      overrideYaw?: number,
    ) => {
      const modMeta = manifestData.modules[moduleId];
      const nomX = modMeta.nominalSizeMetres.lengthX;
      const nomZ = modMeta.nominalSizeMetres.thicknessZ;
      const sx = round6(spanLen / nomX);
      const sy = round6(scaleY);
      const sz = round6(targetThickness / nomZ);
      const px = round6(seg.x0 + ux * sCenter);
      const py = round6(seg.baseY);
      const pz = round6(seg.z0 + uz * sCenter);
      const rY = round6(overrideYaw ?? yaw);
      const pos: [number, number, number] = [px, py, pz];
      const sc: [number, number, number] = [sx, sy, sz];
      instances.push({
        instanceId: `seg-${seg.id}-${slotKey}-${moduleId}`,
        segmentId: seg.id,
        face: seg.face,
        moduleId,
        tier,
        nodeName: modMeta.tiers[tier].nodeName,
        state,
        position: pos,
        rotationY: rY,
        scale: sc,
        worldBounds: computeWorldBounds(moduleId, tier, pos, rY, sc),
      });
    };

    const emitTiledSpan = (
      prefix: string,
      moduleId: FortressModuleId,
      sStart: number,
      sEnd: number,
      thickness: number,
      scaleY: number,
    ) => {
      const span = sEnd - sStart;
      if (span <= 0.25) return;
      const bayCount = Math.max(1, Math.round(span / REPEAT_UNIT));
      const bayLen = span / bayCount;
      for (let i = 0; i < bayCount; i++) {
        emit(`${prefix}${i}`, moduleId, sStart + (i + 0.5) * bayLen, bayLen, thickness, scaleY);
      }
    };

    // Determine corner trim for side (west/east) segments meeting an intact perpendicular corner tower.
    let sMin = 0;
    let sMax = len;
    const perpStart = findEndpointNeighbor(seg, seg.x0, seg.z0, false);
    const perpEnd = findEndpointNeighbor(seg, seg.x1, seg.z1, false);
    const isSideFace = seg.face === 'west' || seg.face === 'east';

    if (isSideFace) {
      if (perpStart && stateById.get(perpStart.id) !== 'breached') {
        sMin = Math.min(len * 0.25, perpStart.thickness * 0.5);
      }
      if (perpEnd && stateById.get(perpEnd.id) !== 'breached') {
        sMax = Math.max(len * 0.75, len - perpEnd.thickness * 0.5);
      }
    }

    if (state === 'breached') {
      // Clear ALL walls, towers, closed gates, and team banners; emit only low open breach apron
      // plus narrow broken end-piers strictly where a same-face neighbor remains intact.
      const sameStart = findEndpointNeighbor(seg, seg.x0, seg.z0, true);
      const sameEnd = findEndpointNeighbor(seg, seg.x1, seg.z1, true);
      const pierW = 1.5;
      let openStart = sMin;
      let openEnd = sMax;

      if (sameStart && stateById.get(sameStart.id) !== 'breached' && openEnd - openStart > pierW * 3) {
        // Tall -X end of breach_edge_pier must face sStart (toward intact sameStart neighbor).
        const pierYaw = alignsWithSeg ? yaw : yaw + Math.PI;
        emit('pier0', 'breach_edge_pier', openStart + pierW * 0.5, pierW, Math.min(seg.thickness, 4.6), 1.0, pierYaw);
        openStart += pierW;
      }
      if (sameEnd && stateById.get(sameEnd.id) !== 'breached' && openEnd - openStart > pierW * 3) {
        // Tall -X end of breach_edge_pier must face sEnd (toward intact sameEnd neighbor).
        const pierYaw = alignsWithSeg ? yaw + Math.PI : yaw;
        emit('pier1', 'breach_edge_pier', openEnd - pierW * 0.5, pierW, Math.min(seg.thickness, 4.6), 1.0, pierYaw);
        openEnd -= pierW;
      }

      emitTiledSpan('open', 'breach_rubble_open', openStart, openEnd, Math.min(seg.thickness, 4.8), 1.0);
      continue;
    }

    // Intact or Damaged (still visibly closed!)
    const wallMod: FortressModuleId = state === 'damaged' ? 'wall_bay_damaged' : 'wall_bay_intact';
    const wallScaleY = seg.height / 7.8;

    if (seg.isGate) {
      const gateMod: FortressModuleId = state === 'damaged' ? 'gatehouse_damaged' : 'gatehouse_closed';
      const gateW = Math.min(sMax - sMin, 10.0);
      const mid = 0.5 * (sMin + sMax);
      const gateScaleY = seg.height / 7.2;
      emit('gate', gateMod, mid, gateW, seg.thickness, gateScaleY);
      emitTiledSpan('wallL', wallMod, sMin, mid - gateW * 0.5, seg.thickness, wallScaleY);
      emitTiledSpan('wallR', wallMod, mid + gateW * 0.5, sMax, seg.thickness, wallScaleY);
      continue;
    }

    if (seg.isTower) {
      const isCornerStart = !isSideFace && !!perpStart;
      const isCornerEnd = !isSideFace && !!perpEnd;
      const towerScaleY = seg.height / 10.5;
      // Curtain bays adjoining a tower segment use the standard 4.8m curtain thickness so
      // they line up flush with neighboring straight wall segments.
      const curtainThick = Math.min(seg.thickness, 4.8);

      if (isCornerStart) {
        const cornerMod: FortressModuleId =
          state === 'damaged' ? 'corner_bastion_damaged' : 'corner_bastion_intact';
        const cw = Math.min(sMax - sMin, 9.6);
        emit('corner0', cornerMod, sMin + cw * 0.5, cw, seg.thickness, towerScaleY);
        emitTiledSpan('wall', wallMod, sMin + cw, sMax, curtainThick, 1.0);
      } else if (isCornerEnd) {
        const cornerMod: FortressModuleId =
          state === 'damaged' ? 'corner_bastion_damaged' : 'corner_bastion_intact';
        const cw = Math.min(sMax - sMin, 9.6);
        emitTiledSpan('wall', wallMod, sMin, sMax - cw, curtainThick, 1.0);
        emit('corner1', cornerMod, sMax - cw * 0.5, cw, seg.thickness, towerScaleY);
      } else {
        const towerMod: FortressModuleId = state === 'damaged' ? 'tower_damaged' : 'tower_intact';
        const avail = sMax - sMin;
        const tw = Math.min(avail, 9.0);
        const minFlankBay = REPEAT_UNIT * manifestData.conventions.allowedBayScaleX[0];
        if (avail - tw < minFlankBay * 2 && avail - tw >= minFlankBay) {
          // Short mid-tower segment (e.g. 16.83 m small-hilltop side tower): anchor tower at sMin
          // (exact wall midpoint on west/east faces) and use one undistorted wall bay for the remainder.
          emit('tower', towerMod, sMin + tw * 0.5, tw, seg.thickness, towerScaleY);
          emitTiledSpan('wallR', wallMod, sMin + tw, sMax, curtainThick, 1.0);
        } else if (avail - tw < minFlankBay) {
          // Very short tower segment: fill segment cleanly with the tower itself.
          emit('tower', towerMod, 0.5 * (sMin + sMax), avail, seg.thickness, towerScaleY);
        } else {
          const mid = 0.5 * (sMin + sMax);
          emit('tower', towerMod, mid, tw, seg.thickness, towerScaleY);
          emitTiledSpan('wallL', wallMod, sMin, mid - tw * 0.5, curtainThick, 1.0);
          emitTiledSpan('wallR', wallMod, mid + tw * 0.5, sMax, curtainThick, 1.0);
        }
      }
      continue;
    }

    // Standard straight curtain wall segment
    emitTiledSpan('wall', wallMod, sMin, sMax, seg.thickness, wallScaleY);
  }

  const countsByModule: Record<string, number> = {};
  let totalTriangles = 0;
  let totalVertices = 0;
  for (const inst of instances) {
    countsByModule[inst.moduleId] = (countsByModule[inst.moduleId] ?? 0) + 1;
    const tMeta = manifestData.modules[inst.moduleId].tiers[tier];
    totalTriangles += tMeta.triangles;
    totalVertices += tMeta.vertices;
  }

  return {
    packId: manifestData.packId,
    tier,
    segmentCount: segments.length,
    instances,
    countsByModule,
    estimatedInstancedBatches: Object.keys(countsByModule).length,
    totalTriangles,
    totalVertices,
  };
}
