import type { ParsedMeshTier } from './glb.js';
import { RUNTIME_CLIP_ID } from './types.js';

export const TWO_PI = 6.2831853; // Exact constant used in HistoricalModels.ts VAT shader

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function fract(x: number): number {
  return x - Math.floor(x);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Maps runtime clipId to VAT frame row offset, matching HistoricalModels.ts samplePose().
 */
export function clipRowOffset(clipId: number): { row: number; falling: boolean } {
  const falling = clipId > 6.5;
  const walking = (clipId > 0.5 && clipId < 2.5) || (clipId > 5.5 && !falling);
  const row = falling ? 24 : walking ? 8 : clipId > 2.5 ? 16 : 0;
  return { row, falling };
}

/**
 * Pure CPU reconstruction of HistoricalModels.ts `samplePose(clipId)` for a single vertex.
 * Supports both IEEE-754 binary16 quantized VAT frames (default, matching GPU) and float32 frames.
 */
export function sampleVertexPose(
  tier: ParsedMeshTier,
  vertexIndex: number,
  clipId: number,
  phaseRadians: number,
  fallProgress = 0,
  useHalfFloat = true,
): Vec3 {
  const frames = useHalfFloat ? tier.vatHalfFloatPositions : tier.vatFloat32Positions;
  const { row, falling } = clipRowOffset(clipId);
  let f = falling
    ? Math.max(0, Math.min(1, fallProgress)) * 7
    : fract(phaseRadians / TWO_PI) * 8;
  if (clipId === RUNTIME_CLIP_ID.SHOOT && fallProgress < 0) {
    f = -fallProgress * 8;
  }
  const a = Math.min(7, Math.max(0, Math.floor(f)));
  const b = falling ? Math.min(a + 1, 7) : (a + 1) % 8;
  const t = fract(f);
  const i3 = vertexIndex * 3;
  const p = frames[row + a];
  const q = frames[row + b];
  return {
    x: p[i3] + (q[i3] - p[i3]) * t,
    y: p[i3 + 1] + (q[i3 + 1] - p[i3 + 1]) * t,
    z: p[i3 + 2] + (q[i3 + 2] - p[i3 + 2]) * t,
  };
}

/**
 * Pure CPU reconstruction of HistoricalModels.ts `animated()` including smoothstep clip blending.
 * `blendPacked` follows apps/web/src/playback.ts:
 *   integer part = previous clipId
 *   fractional part = half of remaining blend weight (0.5 at transition start -> 0.0 after 150 ms)
 */
export function sampleVertexAnimated(
  tier: ParsedMeshTier,
  vertexIndex: number,
  clipId: number,
  phaseRadians: number,
  blendPacked = 0,
  fallProgress = 0,
  useHalfFloat = true,
): Vec3 {
  const current = sampleVertexPose(tier, vertexIndex, clipId, phaseRadians, fallProgress, useHalfFloat);
  const weight = fract(blendPacked) * 2;
  if (weight < 0.001) return current;
  const previous = sampleVertexPose(
    tier,
    vertexIndex,
    Math.floor(blendPacked),
    phaseRadians,
    fallProgress,
    useHalfFloat,
  );
  const s = smoothstep(0, 1, weight);
  return {
    x: current.x + (previous.x - current.x) * s,
    y: current.y + (previous.y - current.y) * s,
    z: current.z + (previous.z - current.z) * s,
  };
}

/**
 * Computes the playback.ts blend lane value at elapsed seconds `elapsedSec` after switching
 * from `fromClipId` to `toClipId`.
 */
export function computeBlendLane(fromClipId: number, elapsedSec: number): number {
  const remainingFraction = Math.max(0, 0.5 - elapsedSec / 0.3);
  return fromClipId + remainingFraction;
}

/**
 * Samples the aggregated foot landmark (sole centroid for X/Z and minimum sole Y) at a given cycle phase.
 */
export function sampleFootLandmark(
  tier: ParsedMeshTier,
  soleVertexIndices: readonly number[],
  clipId: number,
  cyclePhase: number,
  blendPacked = 0,
  useHalfFloat = true,
): { minY: number; meanY: number; meanX: number; meanZ: number } {
  const phaseRadians = cyclePhase * TWO_PI;
  let minY = Infinity;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  for (let i = 0; i < soleVertexIndices.length; i++) {
    const p = sampleVertexAnimated(
      tier,
      soleVertexIndices[i],
      clipId,
      phaseRadians,
      blendPacked,
      0,
      useHalfFloat,
    );
    if (p.y < minY) minY = p.y;
    sumX += p.x;
    sumY += p.y;
    sumZ += p.z;
  }
  const n = Math.max(1, soleVertexIndices.length);
  return {
    minY,
    meanY: sumY / n,
    meanX: sumX / n,
    meanZ: sumZ / n,
  };
}
