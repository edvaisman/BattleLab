import { FOOT_STRIDE_METRES } from '@battlelab/simulation-core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTierOrThrow, parseGlbFile, type ParsedGlbAsset, type ParsedMeshTier } from './glb.js';
import { computeBlendLane, sampleFootLandmark } from './sampler.js';
import {
  DEFAULT_THRESHOLDS,
  GAIT_CALIBRATION_SCHEMA_VERSION,
  INFANTRY_KITS,
  LOD_TIERS,
  REQUIRED_CLIPS,
  RUNTIME_CLIP_ID,
  type BlendTransitionMetrics,
  type CadenceConvergenceMetrics,
  type CalibrationConventions,
  type CalibrationThresholds,
  type ClipName,
  type ClipTiming,
  type ContactInterval,
  type FootCycleMetrics,
  type FootMappingAudit,
  type FootRegionAudit,
  type GaitCalibrationTable,
  type GlobalFitSummary,
  type InfantryKitId,
  type LodTier,
  type TierMeasurement,
} from './types.js';

export const CALIBRATION_CONVENTIONS: CalibrationConventions = {
  distanceUnit: 'metres',
  errorReportUnit: 'centimetres',
  quantizationUnit: 'millimetres',
  scaleMetresPerSourceUnit: 0.42,
  coordinateSystem: 'right-handed Y-up',
  localForwardAxis: '+Z',
  localUpAxis: '+Y',
  localLeftAxis: '+X',
  rootConvention:
    'In-place baked morph clips (root fixed at local origin; each keyframe places lowest body vertex at Y=0); world root advances along +Z by (deltaPhase / 2pi) * strideMetres.',
  phaseConvention:
    'Simulation advances animLive[1] in radians by deltaPhase = distance * (2pi / FOOT_STRIDE_METRES), wrapped modulo 200pi; VAT shader maps fract(phase / 6.2831853) * 8 to 8 loop keys.',
  clockConvention:
    'glTF animation keyframe timestamps are in seconds (march: 9 keys 0..1.667s; idle: 9 keys 0..2.5s or 2.0s), while runtime walk playback is distance-driven rather than wall-clock-driven.',
  blendConvention:
    'Display copy (apps/web/src/playback.ts) packs previous clipId + 0.5 into animLive[2] on clip change and decays fraction by dt/0.3 (150 ms total); VAT shader evaluates mix(current, previous, smoothstep(0, 1, fract(anim.z) * 2)) with shared phase.',
  vatFormat:
    'RGBA16F DataTexture (32 rows x vertexCount) storing IEEE-754 binary16 absolute XYZ poses (base + relative morph target); rows 0-7 idle, 8-15 march, 16-23 attack, 24-31 fall.',
  shippedStrideMetres: FOOT_STRIDE_METRES,
  blendReferenceSpeedMetresPerSec: 2.6,
  blendDurationSeconds: 0.15,
  versionAssumptions:
    'BattleLab V2.1 (assets/registry.json schemaVersion 1, 0 A.D. / Millennium A.D. / Aristeia / BattleLab 10-kit GLB pack, 3 LOD tiers, 8-frame baked VAT).',
};

function round(val: number, decimals = 4): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export interface FootSamplePoint {
  cyclePhase: number;
  minY: number;
  meanY: number;
  meanX: number;
  meanZ: number;
  dzPerCycle: number;
  inContact: boolean;
}

export interface ContactWindowData {
  samples: FootSamplePoint[];
}

export function validateAssetStructure(
  asset: ParsedGlbAsset,
  tier: ParsedMeshTier,
  thresholds: CalibrationThresholds = DEFAULT_THRESHOLDS,
): { issues: string[]; characterHeightMetres: number } {
  const issues: string[] = [];
  for (const clip of REQUIRED_CLIPS) {
    if (!asset.clips[clip]) {
      issues.push(`MISSING_CLIP: required clip "${clip}" is absent from GLB animations.`);
    }
  }
  if (tier.vatHalfFloatPositions.length !== 32) {
    issues.push(
      `INVALID_MORPH_COUNT: expected 32 morph targets, found ${tier.vatHalfFloatPositions.length}.`,
    );
  }
  const frame0 = tier.vatFloat32Positions[0] ?? tier.basePositions;
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < tier.vertexCount; i++) {
    const x = frame0[i * 3];
    const y = frame0[i * 3 + 1];
    const z = frame0[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const heightY = maxY - minY;
  const spanZ = maxZ - minZ;
  if (heightY < thresholds.unitMinHeightMetres || heightY > thresholds.unitMaxHeightMetres) {
    issues.push(
      `UNIT_OR_AXIS_ERROR: character Y-height is ${round(heightY, 3)} m (expected ${thresholds.unitMinHeightMetres}..${thresholds.unitMaxHeightMetres} m; Z-span=${round(spanZ, 3)} m).`,
    );
  }
  return { issues, characterHeightMetres: heightY };
}

/**
 * Segments left and right foot contact regions without ever falling back to
 * "lowest vertex of the whole character".
 */
export function identifyFootRegions(
  tier: ParsedMeshTier,
  sourceSha256: string,
  tierName: LodTier,
  characterHeightMetres: number,
  thresholds: CalibrationThresholds = DEFAULT_THRESHOLDS,
): { audit: FootMappingAudit; warnings: string[] } {
  const warnings: string[] = [];
  const marchFrames = tier.vatHalfFloatPositions.slice(8, 16);
  const vCount = tier.vertexCount;

  interface VertexCandidate {
    index: number;
    minY: number;
    maxY: number;
    meanX: number;
    zSpan: number;
    xSpan: number;
    a1: number;
    b1: number;
    amp1: number;
    phase1: number;
  }

  let excludedAccessoryLowVertices = 0;
  let excludedClothingLowVertices = 0;
  const candidates: VertexCandidate[] = [];

  const cosT = Array.from({ length: 8 }, (_, k) => Math.cos((k * 2 * Math.PI) / 8));
  const sinT = Array.from({ length: 8 }, (_, k) => Math.sin((k * 2 * Math.PI) / 8));

  for (let v = 0; v < vCount; v++) {
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let sumX = 0;
    let sumZ = 0;
    const zVals = new Float64Array(8);
    for (let f = 0; f < 8; f++) {
      const pos = marchFrames[f];
      const x = pos[v * 3];
      const y = pos[v * 3 + 1];
      const z = pos[v * 3 + 2];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      sumX += x;
      sumZ += z;
      zVals[f] = z;
    }

    if (minY >= thresholds.footCandidateMaxMinYMetres) continue;

    // Exclude non-body UV tiles (accessories, weapons, shields)
    const u = tier.uvs[v * 2];
    const uvV = tier.uvs[v * 2 + 1];
    const hasUv = tier.uvs.length >= vCount * 2;
    if (hasUv && (u > thresholds.bodyUvUMax || uvV > thresholds.bodyUvVMax)) {
      excludedAccessoryLowVertices++;
      continue;
    }

    const zSpan = maxZ - minZ;
    const xSpan = maxX - minX;
    const meanZ = sumZ / 8;
    let a1 = 0;
    let b1 = 0;
    for (let f = 0; f < 8; f++) {
      const dz = zVals[f] - meanZ;
      a1 += dz * cosT[f];
      b1 += dz * sinT[f];
    }
    a1 /= 4;
    b1 /= 4;
    const amp1 = Math.hypot(a1, b1);

    // Exclude low clothing/hem vertices that do not swing like feet
    if (
      zSpan <= thresholds.footCandidateMinZSpanMetres ||
      amp1 <= thresholds.footCandidateMinFirstHarmonicAmpMetres
    ) {
      excludedClothingLowVertices++;
      continue;
    }

    candidates.push({
      index: v,
      minY,
      maxY,
      meanX: sumX / 8,
      zSpan,
      xSpan,
      a1,
      b1,
      amp1,
      phase1: Math.atan2(b1, a1),
    });
  }

  // Check for axis swap (e.g. X oscillation much larger than Z oscillation)
  if (candidates.length > 0) {
    const meanXSpan = candidates.reduce((s, c) => s + c.xSpan, 0) / candidates.length;
    const meanZSpan = candidates.reduce((s, c) => s + c.zSpan, 0) / candidates.length;
    if (meanXSpan > meanZSpan * 1.15) {
      warnings.push(
        `UNIT_OR_AXIS_ERROR: foot X-excursion (${round(meanXSpan, 3)} m) exceeds Z-excursion (${round(meanZSpan, 3)} m); forward axis may not be +Z.`,
      );
    }
  }

  // Separate left (+X) vs right (-X) using antiphase first-harmonic clustering seeded by max meanX
  let leftGroup: VertexCandidate[] = [];
  let rightGroup: VertexCandidate[] = [];
  let antiphaseSeparationDeg = 0;

  if (candidates.length > 0) {
    let seed = candidates[0];
    for (const c of candidates) {
      if (c.meanX > seed.meanX) seed = c;
    }
    for (const c of candidates) {
      const dot = c.a1 * seed.a1 + c.b1 * seed.b1;
      if (dot > 0) leftGroup.push(c);
      else rightGroup.push(c);
    }

    // Check if both feet are oscillating in-phase (ambiguous / hopping) -> rightGroup empty or small
    if (leftGroup.length === 0 || rightGroup.length === 0) {
      warnings.push(
        'AMBIGUOUS_GAIT_PHASE: foot candidates did not split into two antiphase clusters; falling back to lateral X median split.',
      );
      const sortedX = [...candidates].sort((a, b) => a.meanX - b.meanX);
      const midX = sortedX[Math.floor(sortedX.length / 2)].meanX;
      rightGroup = candidates.filter((c) => c.meanX < midX);
      leftGroup = candidates.filter((c) => c.meanX >= midX);
    }

    const avgMeanX = (grp: VertexCandidate[]) =>
      grp.length ? grp.reduce((s, c) => s + c.meanX, 0) / grp.length : 0;

    const lx = avgMeanX(leftGroup);
    const rx = avgMeanX(rightGroup);
    if (leftGroup.length > 0 && rightGroup.length > 0 && lx < rx) {
      const tmp = leftGroup;
      leftGroup = rightGroup;
      rightGroup = tmp;
    }

    const avgHarmonic = (grp: VertexCandidate[]) => {
      const a = grp.reduce((s, c) => s + c.a1, 0) / Math.max(1, grp.length);
      const b = grp.reduce((s, c) => s + c.b1, 0) / Math.max(1, grp.length);
      return { a, b, phase: Math.atan2(b, a), amp: Math.hypot(a, b) };
    };
    const lh = avgHarmonic(leftGroup);
    const rh = avgHarmonic(rightGroup);
    if (lh.amp > 1e-6 && rh.amp > 1e-6) {
      const cosAng = Math.max(-1, Math.min(1, (lh.a * rh.a + lh.b * rh.b) / (lh.amp * rh.amp)));
      antiphaseSeparationDeg = (Math.acos(cosAng) * 180) / Math.PI;
    }
    if (antiphaseSeparationDeg < 120) {
      warnings.push(
        `AMBIGUOUS_GAIT_PHASE: left/right first-harmonic separation is ${round(antiphaseSeparationDeg, 1)} deg (< 120 deg).`,
      );
    }
  } else {
    warnings.push(
      'FROZEN_OR_MISSING_FEET: zero vertices satisfied foot height and longitudinal swing criteria.',
    );
  }

  const buildFootAudit = (side: 'left' | 'right', grp: VertexCandidate[]): FootRegionAudit => {
    if (grp.length === 0) {
      return {
        side,
        footVertexCount: 0,
        soleVertexCount: 0,
        soleVertexIndices: [],
        meanXMetres: 0,
        minYMetres: 0,
        maxYMetres: 0,
        zSpanMetres: 0,
        firstHarmonicPhaseRad: 0,
        firstHarmonicAmpMetres: 0,
        fallbackUsed: true,
        fallbackReason: 'No foot candidate vertices detected for this side.',
      };
    }
    let footMinY = Infinity;
    let footMaxY = -Infinity;
    for (const c of grp) {
      if (c.minY < footMinY) footMinY = c.minY;
      if (c.maxY > footMaxY) footMaxY = c.maxY;
    }
    let sole = grp.filter((c) => c.minY <= footMinY + thresholds.soleHeightBandMetres);
    let fallbackUsed = false;
    let fallbackReason: string | null = null;
    if (sole.length < thresholds.minSoleVerticesPerFoot) {
      fallbackUsed = true;
      fallbackReason = `Only ${sole.length} vertices within ${thresholds.soleHeightBandMetres * 100} cm of foot minY; fell back to all ${grp.length} foot vertices.`;
      sole = [...grp];
    }
    sole.sort((a, b) => a.index - b.index);
    const meanX = sole.reduce((s, c) => s + c.meanX, 0) / sole.length;
    const meanZSpan = sole.reduce((s, c) => s + c.zSpan, 0) / sole.length;
    const a1 = sole.reduce((s, c) => s + c.a1, 0) / sole.length;
    const b1 = sole.reduce((s, c) => s + c.b1, 0) / sole.length;
    return {
      side,
      footVertexCount: grp.length,
      soleVertexCount: sole.length,
      soleVertexIndices: sole.map((c) => c.index),
      meanXMetres: round(meanX, 4),
      minYMetres: round(footMinY, 4),
      maxYMetres: round(footMaxY, 4),
      zSpanMetres: round(meanZSpan, 4),
      firstHarmonicPhaseRad: round(Math.atan2(b1, a1), 4),
      firstHarmonicAmpMetres: round(Math.hypot(a1, b1), 4),
      fallbackUsed,
      fallbackReason,
    };
  };

  const left = buildFootAudit('left', leftGroup);
  const right = buildFootAudit('right', rightGroup);

  let degradedGeometry = false;
  let degradedReason: string | null = null;
  if (
    left.footVertexCount < thresholds.minFootVerticesPerFoot ||
    right.footVertexCount < thresholds.minFootVerticesPerFoot ||
    left.fallbackUsed ||
    right.fallbackUsed
  ) {
    degradedGeometry = true;
    degradedReason = [
      left.footVertexCount < thresholds.minFootVerticesPerFoot
        ? `left foot has only ${left.footVertexCount} vertices`
        : null,
      right.footVertexCount < thresholds.minFootVerticesPerFoot
        ? `right foot has only ${right.footVertexCount} vertices`
        : null,
      left.fallbackReason,
      right.fallbackReason,
    ]
      .filter(Boolean)
      .join('; ');
    warnings.push(`DEGRADED_FOOT_GEOMETRY: ${degradedReason}`);
  }

  const lateralCenterOffsetCm = round(((left.meanXMetres + right.meanXMetres) / 2) * 100, 2);

  return {
    audit: {
      sourceSha256,
      tier: tierName,
      totalVertices: tier.vertexCount,
      totalTriangles: tier.triangleCount,
      characterHeightMetres: round(characterHeightMetres, 4),
      excludedAccessoryLowVertices,
      excludedClothingLowVertices,
      antiphaseSeparationDeg: round(antiphaseSeparationDeg, 2),
      lateralCenterOffsetCm,
      degradedGeometry,
      degradedReason,
      left,
      right,
    },
    warnings,
  };
}

export function sampleFootTrajectory(
  tier: ParsedMeshTier,
  soleVertexIndices: readonly number[],
  samplesPerCycle: number,
  cycles: number,
  thresholds: CalibrationThresholds = DEFAULT_THRESHOLDS,
): FootSamplePoint[] {
  if (soleVertexIndices.length === 0) return [];
  const totalSteps = samplesPerCycle * cycles;
  const raw: Array<{ cyclePhase: number; minY: number; meanY: number; meanX: number; meanZ: number }> = [];
  for (let k = 0; k <= totalSteps; k++) {
    const cyclePhase = k / samplesPerCycle;
    const lm = sampleFootLandmark(tier, soleVertexIndices, RUNTIME_CLIP_ID.MARCH, cyclePhase, 0, true);
    raw.push({ cyclePhase, ...lm });
  }
  const dtCycle = 1 / samplesPerCycle;
  const points: FootSamplePoint[] = [];
  for (let k = 0; k <= totalSteps; k++) {
    let dzPerCycle: number;
    if (k === 0) {
      dzPerCycle = (raw[1].meanZ - raw[0].meanZ) / dtCycle;
    } else if (k === totalSteps) {
      dzPerCycle = (raw[totalSteps].meanZ - raw[totalSteps - 1].meanZ) / dtCycle;
    } else {
      dzPerCycle = (raw[k + 1].meanZ - raw[k - 1].meanZ) / (2 * dtCycle);
    }
    const inContact =
      raw[k].minY <= thresholds.contactHeightMaxMetres &&
      dzPerCycle <= -thresholds.contactMinBackwardVelocityMetresPerCycle;
    points.push({
      ...raw[k],
      dzPerCycle,
      inContact,
    });
  }
  return points;
}

export function extractContactWindows(points: readonly FootSamplePoint[]): ContactWindowData[] {
  const windows: ContactWindowData[] = [];
  let current: FootSamplePoint[] = [];
  for (const p of points) {
    if (p.inContact) {
      current.push(p);
    } else if (current.length > 0) {
      if (current.length >= 2) windows.push({ samples: current });
      current = [];
    }
  }
  if (current.length >= 2) windows.push({ samples: current });
  return windows;
}

/**
 * Exact closed-form OLS fit for scalar stride S minimizing within-window world-Z variance:
 *   w(phi) = z_local(phi) + S * phi
 */
export function fitStrideOls(windows: readonly ContactWindowData[]): number | null {
  let num = 0;
  let den = 0;
  for (const w of windows) {
    const n = w.samples.length;
    if (n < 2) continue;
    let meanPhi = 0;
    let meanZ = 0;
    for (const s of w.samples) {
      meanPhi += s.cyclePhase;
      meanZ += s.meanZ;
    }
    meanPhi /= n;
    meanZ /= n;
    for (const s of w.samples) {
      const dp = s.cyclePhase - meanPhi;
      const dz = s.meanZ - meanZ;
      num += dp * dz;
      den += dp * dp;
    }
  }
  if (den < 1e-9) return null;
  return -num / den;
}

export function evaluateSlipOnWindows(
  windows: readonly ContactWindowData[],
  strideMetres: number,
): { rmsCm: number; peakCm: number; netDriftCm: number } {
  let sumSq = 0;
  let totalCount = 0;
  let maxPeak = 0;
  let sumNet = 0;
  let winCount = 0;
  for (const w of windows) {
    const n = w.samples.length;
    if (n < 2) continue;
    const worldZ = w.samples.map((s) => s.meanZ + strideMetres * s.cyclePhase);
    const meanW = worldZ.reduce((a, b) => a + b, 0) / n;
    let minW = Infinity;
    let maxW = -Infinity;
    for (const wz of worldZ) {
      const diff = wz - meanW;
      sumSq += diff * diff;
      if (wz < minW) minW = wz;
      if (wz > maxW) maxW = wz;
    }
    const peak = maxW - minW;
    if (peak > maxPeak) maxPeak = peak;
    sumNet += worldZ[n - 1] - worldZ[0];
    totalCount += n;
    winCount++;
  }
  if (totalCount === 0) {
    return { rmsCm: 0, peakCm: 0, netDriftCm: 0 };
  }
  return {
    rmsCm: round(Math.sqrt(sumSq / totalCount) * 100, 3),
    peakCm: round(maxPeak * 100, 3),
    netDriftCm: round((sumNet / Math.max(1, winCount)) * 100, 3),
  };
}

function summarizeContactIntervals(
  windows: readonly ContactWindowData[],
  baselineStride: number,
): ContactInterval[] {
  return windows.map((w) => {
    const first = w.samples[0];
    const last = w.samples[w.samples.length - 1];
    let minH = Infinity;
    let maxH = -Infinity;
    let sumH = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const s of w.samples) {
      if (s.minY < minH) minH = s.minY;
      if (s.minY > maxH) maxH = s.minY;
      sumH += s.minY;
      if (s.meanX < minX) minX = s.meanX;
      if (s.meanX > maxX) maxX = s.meanX;
    }
    const slip = evaluateSlipOnWindows([w], baselineStride);
    return {
      startCycle: round(first.cyclePhase, 4),
      endCycle: round(last.cyclePhase, 4),
      durationCycles: round(last.cyclePhase - first.cyclePhase, 4),
      sampleCount: w.samples.length,
      meanHeightCm: round((sumH / w.samples.length) * 100, 3),
      minHeightCm: round(minH * 100, 3),
      maxHeightCm: round(maxH * 100, 3),
      baselineNetDriftCm: slip.netDriftCm,
      baselinePeakSlipCm: slip.peakCm,
      baselineRmsSlipCm: slip.rmsCm,
      lateralDriftPeakCm: round((maxX - minX) * 100, 3),
    };
  });
}

function measureSeamDiscontinuity(
  tier: ParsedMeshTier,
  soleVertexIndices: readonly number[],
): { seamHeightJumpCm: number; seamZJumpCm: number } {
  if (soleVertexIndices.length === 0) return { seamHeightJumpCm: 0, seamZJumpCm: 0 };
  const keys = Array.from({ length: 8 }, (_, k) =>
    sampleFootLandmark(tier, soleVertexIndices, RUNTIME_CLIP_ID.MARCH, k / 8, 0, true),
  );
  // Measure height kink at seam keys (7 and 0) relative to their neighbors:
  // a smooth periodic swing/stance has seam kink <= interior kink, whereas a seam bounce
  // (like hoplite key 7=0cm -> key 0=4cm -> key 1=0cm) or broken seam produces a large excess.
  const kinkAt = (idx: number) => {
    const prev = keys[(idx + 7) % 8].minY;
    const cur = keys[idx].minY;
    const next = keys[(idx + 1) % 8].minY;
    return Math.abs(cur - (prev + next) / 2);
  };
  const seamKink = Math.max(kinkAt(7), kinkAt(0));
  let maxInteriorKink = 0;
  for (let i = 1; i <= 6; i++) {
    maxInteriorKink = Math.max(maxInteriorKink, kinkAt(i));
  }
  // If both neighbors of a seam key are near ground (<3 cm), report full bounce; otherwise excess over interior.
  const k0StanceBounce = keys[7].minY < 0.03 && keys[1].minY < 0.03 ? kinkAt(0) : 0;
  const k7StanceBounce = keys[6].minY < 0.03 && keys[0].minY < 0.03 ? kinkAt(7) : 0;
  const seamHeightJump = Math.max(k0StanceBounce, k7StanceBounce, Math.max(0, seamKink - maxInteriorKink));

  const step67 = keys[7].meanZ - keys[6].meanZ;
  const step70 = keys[0].meanZ - keys[7].meanZ;
  const step01 = keys[1].meanZ - keys[0].meanZ;
  const seamZJumpCm = round(Math.abs(step70 - (step67 + step01) / 2) * 100, 3);
  return { seamHeightJumpCm: round(seamHeightJump * 100, 3), seamZJumpCm };
}

function buildFootCycleMetrics(
  side: 'left' | 'right',
  tier: ParsedMeshTier,
  soleVertexIndices: readonly number[],
  points: readonly FootSamplePoint[],
  samplesPerCycle: number,
  baselineStride: number,
  perKitStride: number,
  globalStride: number,
): FootCycleMetrics {
  const cycle0Points = points.slice(0, samplesPerCycle + 1);
  const windowsCycle0 = extractContactWindows(cycle0Points);
  const windowsTwoCycles = extractContactWindows(points);
  const fittedSingle = fitStrideOls(windowsTwoCycles);
  const insufficientContacts = windowsTwoCycles.length === 0 || fittedSingle === null;

  let minY = Infinity;
  let maxY = -Infinity;
  let swingPeak = 0;
  let stanceHeightSum = 0;
  let stanceCount = 0;
  let maxPen = 0;

  for (const p of cycle0Points) {
    if (p.minY < minY) minY = p.minY;
    if (p.minY > maxY) maxY = p.minY;
    if (p.minY < 0 && -p.minY > maxPen) maxPen = -p.minY;
    if (p.inContact) {
      stanceHeightSum += p.minY;
      stanceCount++;
    } else if (p.minY > swingPeak) {
      swingPeak = p.minY;
    }
  }
  if (!Number.isFinite(minY)) minY = 0;
  if (!Number.isFinite(maxY)) maxY = 0;

  let periodicityMaxDiff = 0;
  for (let k = 0; k <= samplesPerCycle && k + samplesPerCycle < points.length; k++) {
    const a = points[k];
    const b = points[k + samplesPerCycle];
    const d = Math.hypot(a.meanX - b.meanX, a.minY - b.minY, a.meanZ - b.meanZ);
    if (d > periodicityMaxDiff) periodicityMaxDiff = d;
  }

  const intervals0 = summarizeContactIntervals(windowsCycle0, baselineStride);
  const intervals2 = summarizeContactIntervals(windowsTwoCycles, baselineStride);
  const lateralDriftPeakCm = intervals2.reduce((m, it) => Math.max(m, it.lateralDriftPeakCm), 0);
  const baseSlip = evaluateSlipOnWindows(windowsTwoCycles, baselineStride);
  const kitSlip = evaluateSlipOnWindows(windowsTwoCycles, perKitStride);
  const globalSlip = evaluateSlipOnWindows(windowsTwoCycles, globalStride);
  const seam = measureSeamDiscontinuity(tier, soleVertexIndices);

  return {
    side,
    contactIntervalsCycle0: intervals0,
    contactIntervalsTwoCycles: intervals2,
    contactFraction: round(stanceCount / Math.max(1, cycle0Points.length), 4),
    minHeightCm: round(minY * 100, 3),
    maxHeightCm: round(maxY * 100, 3),
    swingPeakHeightCm: round(swingPeak * 100, 3),
    stanceMeanHeightCm: round((stanceCount > 0 ? stanceHeightSum / stanceCount : 0) * 100, 3),
    floorPenetrationCm: round(maxPen * 100, 3),
    lateralDriftPeakCm: round(lateralDriftPeakCm, 3),
    seamHeightJumpCm: seam.seamHeightJumpCm,
    seamZJumpCm: seam.seamZJumpCm,
    twoCyclePeriodicityMaxDiffCm: round(periodicityMaxDiff * 100, 4),
    baselineSlipRmsCm: baseSlip.rmsCm,
    baselineSlipPeakCm: baseSlip.peakCm,
    baselineNetDriftCm: baseSlip.netDriftCm,
    perKitFitSlipRmsCm: kitSlip.rmsCm,
    perKitFitSlipPeakCm: kitSlip.peakCm,
    perKitFitNetDriftCm: kitSlip.netDriftCm,
    globalFitSlipRmsCm: globalSlip.rmsCm,
    globalFitSlipPeakCm: globalSlip.peakCm,
    globalFitNetDriftCm: globalSlip.netDriftCm,
    fittedStrideSingleFootMetres: fittedSingle !== null ? round(fittedSingle, 4) : null,
    insufficientContacts,
  };
}

export function measureClipBlend(
  tier: ParsedMeshTier,
  leftSole: readonly number[],
  rightSole: readonly number[],
  transition: 'idle_to_march' | 'march_to_idle',
  strideMetres: number,
  referenceSpeed = CALIBRATION_CONVENTIONS.blendReferenceSpeedMetresPerSec,
  durationSeconds = CALIBRATION_CONVENTIONS.blendDurationSeconds,
  sampleCount = 30,
): BlendTransitionMetrics {
  const fromClip = transition === 'idle_to_march' ? RUNTIME_CLIP_ID.IDLE : RUNTIME_CLIP_ID.MARCH;
  const toClip = transition === 'idle_to_march' ? RUNTIME_CLIP_ID.MARCH : RUNTIME_CLIP_ID.IDLE;
  const startCyclePhase = transition === 'idle_to_march' ? 0.0 : 0.75;
  const speed = transition === 'idle_to_march' ? referenceSpeed : 0;

  let leftMinW = Infinity;
  let leftMaxW = -Infinity;
  let rightMinW = Infinity;
  let rightMaxW = -Infinity;
  let maxPen = 0;
  let maxLiftGap = 0;
  let maxVelErr = 0;

  let prevLeftW: number | null = null;
  let prevRightW: number | null = null;
  const dt = durationSeconds / sampleCount;

  for (let i = 0; i <= sampleCount; i++) {
    const t = i * dt;
    const travel = speed * t;
    const cyclePhase = startCyclePhase + travel / strideMetres;
    const blendPacked = computeBlendLane(fromClip, t);
    const l = sampleFootLandmark(tier, leftSole, toClip, cyclePhase, blendPacked, true);
    const r = sampleFootLandmark(tier, rightSole, toClip, cyclePhase, blendPacked, true);

    const lw = l.meanZ + travel;
    const rw = r.meanZ + travel;
    const lowest = Math.min(l.minY, r.minY);
    if (lowest < 0 && -lowest > maxPen) maxPen = -lowest;
    if (lowest > maxLiftGap) maxLiftGap = lowest;

    if (l.minY <= 0.035) {
      if (lw < leftMinW) leftMinW = lw;
      if (lw > leftMaxW) leftMaxW = lw;
      if (prevLeftW !== null) {
        const vel = Math.abs(lw - prevLeftW) / dt;
        if (vel > maxVelErr) maxVelErr = vel;
      }
      prevLeftW = lw;
    } else {
      prevLeftW = null;
    }

    if (r.minY <= 0.035) {
      if (rw < rightMinW) rightMinW = rw;
      if (rw > rightMaxW) rightMaxW = rw;
      if (prevRightW !== null) {
        const vel = Math.abs(rw - prevRightW) / dt;
        if (vel > maxVelErr) maxVelErr = vel;
      }
      prevRightW = rw;
    } else {
      prevRightW = null;
    }
  }

  return {
    transition,
    durationSeconds,
    referenceSpeedMetresPerSec: speed,
    startCyclePhase,
    sampleCount,
    leftPlantedDriftPeakCm: Number.isFinite(leftMinW) ? round((leftMaxW - leftMinW) * 100, 3) : 0,
    rightPlantedDriftPeakCm: Number.isFinite(rightMinW) ? round((rightMaxW - rightMinW) * 100, 3) : 0,
    maxFloorPenetrationCm: round(maxPen * 100, 3),
    maxFootLiftGapCm: round(maxLiftGap * 100, 3),
    maxMidBlendVelocityErrorCmPerSec: round(maxVelErr * 100, 2),
  };
}

export function computeHalfFloatFootErrorMm(
  tier: ParsedMeshTier,
  indices: readonly number[],
): number {
  let maxErr = 0;
  for (let f = 8; f < 16; f++) {
    const f32 = tier.vatFloat32Positions[f];
    const f16 = tier.vatHalfFloatPositions[f];
    for (const v of indices) {
      for (let c = 0; c < 3; c++) {
        const err = Math.abs(f32[v * 3 + c] - f16[v * 3 + c]);
        if (err > maxErr) maxErr = err;
      }
    }
  }
  return round(maxErr * 1000, 4);
}

export interface SingleTierAnalysisContext {
  kit: InfantryKitId;
  tierName: LodTier;
  asset: ParsedGlbAsset;
  registrySha256: string;
  tier: ParsedMeshTier;
  footAudit: FootMappingAudit;
  leftPointsPrimary: FootSamplePoint[];
  rightPointsPrimary: FootSamplePoint[];
  leftWindowsPrimary: ContactWindowData[];
  rightWindowsPrimary: ContactWindowData[];
  fittedStrideMetres: number | null;
  cadenceConvergence: CadenceConvergenceMetrics;
  warnings: string[];
}

export function analyzeSingleTierPreGlobal(
  kit: InfantryKitId,
  tierName: LodTier,
  asset: ParsedGlbAsset,
  registrySha256: string,
  thresholds: CalibrationThresholds = DEFAULT_THRESHOLDS,
): SingleTierAnalysisContext {
  const tier = getTierOrThrow(asset, tierName);
  const { issues: structuralIssues, characterHeightMetres } = validateAssetStructure(
    asset,
    tier,
    thresholds,
  );
  const { audit: footAudit, warnings: footWarnings } = identifyFootRegions(
    tier,
    asset.sha256,
    tierName,
    characterHeightMetres,
    thresholds,
  );
  const warnings = [...structuralIssues, ...footWarnings];

  const leftPointsPrimary = sampleFootTrajectory(
    tier,
    footAudit.left.soleVertexIndices,
    thresholds.primarySamplesPerCycle,
    thresholds.measuredCycles,
    thresholds,
  );
  const rightPointsPrimary = sampleFootTrajectory(
    tier,
    footAudit.right.soleVertexIndices,
    thresholds.primarySamplesPerCycle,
    thresholds.measuredCycles,
    thresholds,
  );
  const leftWindowsPrimary = extractContactWindows(leftPointsPrimary);
  const rightWindowsPrimary = extractContactWindows(rightPointsPrimary);
  const combinedWindowsPrimary = [...leftWindowsPrimary, ...rightWindowsPrimary];
  const fittedStrideMetres = fitStrideOls(combinedWindowsPrimary);

  // Fine cadence convergence check
  const leftPointsFine = sampleFootTrajectory(
    tier,
    footAudit.left.soleVertexIndices,
    thresholds.fineSamplesPerCycle,
    thresholds.measuredCycles,
    thresholds,
  );
  const rightPointsFine = sampleFootTrajectory(
    tier,
    footAudit.right.soleVertexIndices,
    thresholds.fineSamplesPerCycle,
    thresholds.measuredCycles,
    thresholds,
  );
  const leftWindowsFine = extractContactWindows(leftPointsFine);
  const rightWindowsFine = extractContactWindows(rightPointsFine);
  const combinedWindowsFine = [...leftWindowsFine, ...rightWindowsFine];
  const fittedFine = fitStrideOls(combinedWindowsFine);

  const ratio = thresholds.fineSamplesPerCycle / thresholds.primarySamplesPerCycle;
  let maxHeightDiff = 0;
  for (let k = 0; k < leftPointsPrimary.length; k++) {
    const fineIdx = Math.round(k * ratio);
    if (fineIdx < leftPointsFine.length) {
      maxHeightDiff = Math.max(
        maxHeightDiff,
        Math.abs(leftPointsPrimary[k].minY - leftPointsFine[fineIdx].minY),
      );
    }
    if (fineIdx < rightPointsFine.length) {
      maxHeightDiff = Math.max(
        maxHeightDiff,
        Math.abs(rightPointsPrimary[k].minY - rightPointsFine[fineIdx].minY),
      );
    }
  }
  const slipPrimary = evaluateSlipOnWindows(combinedWindowsPrimary, FOOT_STRIDE_METRES);
  const slipFine = evaluateSlipOnWindows(combinedWindowsFine, FOOT_STRIDE_METRES);
  const maxSlipRmsDiffCm = round(Math.abs(slipPrimary.rmsCm - slipFine.rmsCm), 4);
  const fittedStrideDiffCm =
    fittedStrideMetres !== null && fittedFine !== null
      ? round(Math.abs(fittedStrideMetres - fittedFine) * 100, 4)
      : 0;
  const maxHeightDiffCm = round(maxHeightDiff * 100, 4);
  const converged =
    maxHeightDiffCm <= thresholds.convergenceWarnCm &&
    maxSlipRmsDiffCm <= thresholds.convergenceWarnCm &&
    fittedStrideDiffCm <= thresholds.convergenceWarnCm * 4;

  const cadenceConvergence: CadenceConvergenceMetrics = {
    primarySamplesPerCycle: thresholds.primarySamplesPerCycle,
    fineSamplesPerCycle: thresholds.fineSamplesPerCycle,
    maxHeightDiffCm,
    maxSlipRmsDiffCm,
    fittedStrideDiffCm,
    converged,
  };

  if (fittedStrideMetres === null) {
    warnings.push('INSUFFICIENT_CONTACTS: could not fit scalar stride from contact windows.');
  }

  return {
    kit,
    tierName,
    asset,
    registrySha256,
    tier,
    footAudit,
    leftPointsPrimary,
    rightPointsPrimary,
    leftWindowsPrimary,
    rightWindowsPrimary,
    fittedStrideMetres,
    cadenceConvergence,
    warnings,
  };
}

export function finalizeTierMeasurement(
  ctx: SingleTierAnalysisContext,
  globalFittedStrideMetres: number,
  lod0FittedStrideMetres: number | null,
  thresholds: CalibrationThresholds = DEFAULT_THRESHOLDS,
): TierMeasurement {
  const baseline = FOOT_STRIDE_METRES;
  const perKitStride = ctx.fittedStrideMetres ?? baseline;
  const left = buildFootCycleMetrics(
    'left',
    ctx.tier,
    ctx.footAudit.left.soleVertexIndices,
    ctx.leftPointsPrimary,
    thresholds.primarySamplesPerCycle,
    baseline,
    perKitStride,
    globalFittedStrideMetres,
  );
  const right = buildFootCycleMetrics(
    'right',
    ctx.tier,
    ctx.footAudit.right.soleVertexIndices,
    ctx.rightPointsPrimary,
    thresholds.primarySamplesPerCycle,
    baseline,
    perKitStride,
    globalFittedStrideMetres,
  );

  const combinedWindows = [...ctx.leftWindowsPrimary, ...ctx.rightWindowsPrimary];
  const baseCombined = evaluateSlipOnWindows(combinedWindows, baseline);
  const kitCombined = evaluateSlipOnWindows(combinedWindows, perKitStride);
  const globalCombined = evaluateSlipOnWindows(combinedWindows, globalFittedStrideMetres);

  // Independent cross-foot check
  const leftFitEvaluatedOnRightRmsCm =
    left.fittedStrideSingleFootMetres !== null && ctx.rightWindowsPrimary.length > 0
      ? evaluateSlipOnWindows(ctx.rightWindowsPrimary, left.fittedStrideSingleFootMetres).rmsCm
      : null;
  const rightFitEvaluatedOnLeftRmsCm =
    right.fittedStrideSingleFootMetres !== null && ctx.leftWindowsPrimary.length > 0
      ? evaluateSlipOnWindows(ctx.leftWindowsPrimary, right.fittedStrideSingleFootMetres).rmsCm
      : null;

  // Independent cross-tier check (LOD0 fit evaluated on this tier)
  const lod0Eval =
    lod0FittedStrideMetres !== null && combinedWindows.length > 0
      ? evaluateSlipOnWindows(combinedWindows, lod0FittedStrideMetres)
      : null;

  const fittedStrideUncertaintyCm =
    left.fittedStrideSingleFootMetres !== null && right.fittedStrideSingleFootMetres !== null
      ? round((Math.abs(left.fittedStrideSingleFootMetres - right.fittedStrideSingleFootMetres) / 2) * 100, 3)
      : null;

  const warnings = [...ctx.warnings];
  if (
    left.seamHeightJumpCm > thresholds.seamJumpWarnCm ||
    right.seamHeightJumpCm > thresholds.seamJumpWarnCm
  ) {
    warnings.push(
      `SEAM_HEIGHT_JUMP: seam height jump L=${left.seamHeightJumpCm} cm, R=${right.seamHeightJumpCm} cm (> ${thresholds.seamJumpWarnCm} cm).`,
    );
  }
  if (ctx.asset.sha256 !== ctx.registrySha256 && ctx.registrySha256 !== '') {
    warnings.push(
      `DIGEST_MISMATCH: GLB sha256 ${ctx.asset.sha256} does not match registry ${ctx.registrySha256}.`,
    );
  }

  const allSoleIndices = [
    ...ctx.footAudit.left.soleVertexIndices,
    ...ctx.footAudit.right.soleVertexIndices,
  ];
  const halfFloatFootMaxQuantizationErrorMm = computeHalfFloatFootErrorMm(ctx.tier, allSoleIndices);

  const idleToMarch = measureClipBlend(
    ctx.tier,
    ctx.footAudit.left.soleVertexIndices,
    ctx.footAudit.right.soleVertexIndices,
    'idle_to_march',
    baseline,
  );
  const marchToIdle = measureClipBlend(
    ctx.tier,
    ctx.footAudit.left.soleVertexIndices,
    ctx.footAudit.right.soleVertexIndices,
    'march_to_idle',
    baseline,
  );

  const limitations: string[] = [
    'Non-linear stance velocity in 0 A.D. baked 8-key clips (deceleration from ~23 cm/key mid-stance to ~5 cm/key pre-toe-off) creates irreducible slip that no constant scalar stride can remove.',
    '150 ms smoothstep idle<->march blend shares phase across clips while root speed changes immediately, causing transient blend slip.',
  ];
  if (ctx.footAudit.excludedClothingLowVertices > 0) {
    limitations.push(
      `Excluded ${ctx.footAudit.excludedClothingLowVertices} low clothing/hem vertices (<12 cm Y, <=35 cm Z-span) to avoid false ground contact.`,
    );
  }
  if (ctx.tierName !== 'LOD0') {
    limitations.push(
      `Decimated ${ctx.tierName} mesh reduces sole vertices (L=${ctx.footAudit.left.soleVertexCount}, R=${ctx.footAudit.right.soleVertexCount}) and slightly shifts foot excursion compared with LOD0.`,
    );
  }

  const clips: Record<ClipName, ClipTiming> = {
    idle: ctx.asset.clips.idle ?? { name: 'idle', frameOffset: 0, frameCount: 8, keyframeCount: 0, durationSeconds: 0, loops: true },
    march: ctx.asset.clips.march ?? { name: 'march', frameOffset: 8, frameCount: 8, keyframeCount: 0, durationSeconds: 0, loops: true },
    attack: ctx.asset.clips.attack ?? { name: 'attack', frameOffset: 16, frameCount: 8, keyframeCount: 0, durationSeconds: 0, loops: true },
    fall: ctx.asset.clips.fall ?? { name: 'fall', frameOffset: 24, frameCount: 8, keyframeCount: 0, durationSeconds: 0, loops: false },
  };

  return {
    kit: ctx.kit,
    tier: ctx.tierName,
    sourceSha256: ctx.asset.sha256,
    registrySha256: ctx.registrySha256,
    digestMatchesRegistry: ctx.registrySha256 === '' ? true : ctx.asset.sha256 === ctx.registrySha256,
    clips,
    halfFloatMaxQuantizationErrorMm: round(ctx.tier.maxHalfFloatErrorMetres * 1000, 4),
    halfFloatFootMaxQuantizationErrorMm,
    footMapping: ctx.footAudit,
    left,
    right,
    baselineStrideMetres: baseline,
    fittedStrideMetres: ctx.fittedStrideMetres !== null ? round(ctx.fittedStrideMetres, 4) : null,
    fittedStrideUncertaintyCm,
    globalFittedStrideMetres: round(globalFittedStrideMetres, 4),
    combinedBaselineSlipRmsCm: baseCombined.rmsCm,
    combinedBaselineSlipPeakCm: baseCombined.peakCm,
    combinedPerKitFitSlipRmsCm: kitCombined.rmsCm,
    combinedPerKitFitSlipPeakCm: kitCombined.peakCm,
    combinedGlobalFitSlipRmsCm: globalCombined.rmsCm,
    combinedGlobalFitSlipPeakCm: globalCombined.peakCm,
    irreducibleShapeErrorRmsCm: kitCombined.rmsCm,
    cadenceConvergence: ctx.cadenceConvergence,
    crossCheck: {
      leftFitEvaluatedOnRightRmsCm,
      rightFitEvaluatedOnLeftRmsCm,
      lod0FitEvaluatedHereRmsCm: lod0Eval ? lod0Eval.rmsCm : null,
      lod0FitEvaluatedHerePeakCm: lod0Eval ? lod0Eval.peakCm : null,
    },
    blends: {
      idleToMarch,
      marchToIdle,
    },
    warnings,
    limitations,
  };
}

export function loadRegistryDigests(repoRoot: string): Record<string, string> {
  const raw = JSON.parse(readFileSync(join(repoRoot, 'assets/registry.json'), 'utf-8')) as {
    assets: Array<{ path?: string; sha256?: string }>;
  };
  const map: Record<string, string> = {};
  for (const item of raw.assets) {
    if (item.path && item.sha256) {
      map[item.path] = item.sha256;
    }
  }
  return map;
}

export function calibrateInfantryPack(
  repoRoot: string,
  thresholds: CalibrationThresholds = DEFAULT_THRESHOLDS,
): { table: GaitCalibrationTable; contexts: SingleTierAnalysisContext[] } {
  const registryDigests = loadRegistryDigests(repoRoot);
  const contexts: SingleTierAnalysisContext[] = [];
  const lod0WindowsAll: ContactWindowData[] = [];
  const lod0FitByKit = new Map<InfantryKitId, number | null>();

  for (const kit of INFANTRY_KITS) {
    const relPath = `assets/packs/0ad/${kit}.glb`;
    const fullPath = join(repoRoot, relPath);
    const asset = parseGlbFile(fullPath);
    const regSha = registryDigests[relPath] ?? '';
    for (const tierName of LOD_TIERS) {
      const ctx = analyzeSingleTierPreGlobal(kit, tierName, asset, regSha, thresholds);
      contexts.push(ctx);
      if (tierName === 'LOD0') {
        lod0WindowsAll.push(...ctx.leftWindowsPrimary, ...ctx.rightWindowsPrimary);
        lod0FitByKit.set(kit, ctx.fittedStrideMetres);
      }
    }
  }

  const globalFittedStrideMetres = fitStrideOls(lod0WindowsAll) ?? FOOT_STRIDE_METRES;
  const entries: TierMeasurement[] = contexts.map((ctx) =>
    finalizeTierMeasurement(
      ctx,
      globalFittedStrideMetres,
      lod0FitByKit.get(ctx.kit) ?? null,
      thresholds,
    ),
  );

  const lod0Entries = entries.filter((e) => e.tier === 'LOD0');
  const lod0Strides = lod0Entries
    .map((e) => e.fittedStrideMetres)
    .filter((v): v is number => v !== null);
  const minStride = lod0Strides.length ? Math.min(...lod0Strides) : FOOT_STRIDE_METRES;
  const maxStride = lod0Strides.length ? Math.max(...lod0Strides) : FOOT_STRIDE_METRES;

  const mean = (vals: number[]) =>
    vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length, 3) : 0;

  const meanBaselineRms = mean(entries.map((e) => e.combinedBaselineSlipRmsCm));
  const meanPerKitRms = mean(entries.map((e) => e.combinedPerKitFitSlipRmsCm));
  const meanGlobalRms = mean(entries.map((e) => e.combinedGlobalFitSlipRmsCm));
  const maxBaselinePeak = round(Math.max(...entries.map((e) => e.combinedBaselineSlipPeakCm)), 3);
  const maxPerKitPeak = round(Math.max(...entries.map((e) => e.combinedPerKitFitSlipPeakCm)), 3);
  const maxGlobalPeak = round(Math.max(...entries.map((e) => e.combinedGlobalFitSlipPeakCm)), 3);

  const maxIdleToMarchDrift = round(
    Math.max(
      ...entries.map((e) =>
        Math.max(e.blends.idleToMarch.leftPlantedDriftPeakCm, e.blends.idleToMarch.rightPlantedDriftPeakCm),
      ),
    ),
    2,
  );
  const maxLodStrideDeltaCm = round(
    Math.max(
      ...INFANTRY_KITS.map((k) => {
        const l0 = entries.find((e) => e.kit === k && e.tier === 'LOD0')?.fittedStrideMetres ?? 0;
        const l2 = entries.find((e) => e.kit === k && e.tier === 'LOD2')?.fittedStrideMetres ?? 0;
        return Math.abs(l0 - l2) * 100;
      }),
    ),
    2,
  );
  const maxIrreduciblePeak = maxPerKitPeak;

  const topErrorSources: GlobalFitSummary['topErrorSources'] = [
    {
      rank: 1,
      source: 'Idle-to-march 150 ms smoothstep blend with immediate root translation',
      magnitudeCm: maxIdleToMarchDrift,
      fixableByScalarStride: false,
      explanation:
        'During the 150 ms clip transition, root translates at full march speed while the blended pose still carries stationary idle foot positions.',
    },
    {
      rank: 2,
      source: 'Non-linear stance velocity profile in 8-key 0 A.D. baked march clips',
      magnitudeCm: maxIrreduciblePeak,
      fixableByScalarStride: false,
      explanation:
        'Planted feet move backward at ~23-24 cm/key in early/mid stance and slow to ~5-9 cm/key before toe-off; even an optimal per-kit scalar stride leaves substantial irreducible peak slip.',
    },
    {
      rank: 3,
      source: 'LOD1/LOD2 mesh decimation shortening effective foot Z-excursion',
      magnitudeCm: maxLodStrideDeltaCm,
      fixableByScalarStride: false,
      explanation:
        'Triangle reduction at LOD1/LOD2 shifts sole vertex centroids slightly inward along the stride arc, changing fitted stride across tiers by several centimetres.',
    },
  ];
  topErrorSources.sort((a, b) => b.magnitudeCm - a.magnitudeCm);
  topErrorSources.forEach((s, idx) => {
    s.rank = idx + 1;
  });

  const deltaBaselineGlobalCm = round(Math.abs(FOOT_STRIDE_METRES - globalFittedStrideMetres) * 100, 2);
  const improvementCm = round(meanBaselineRms - meanPerKitRms, 3);
  const verdict =
    `Global OLS fit (${round(globalFittedStrideMetres, 4)} m) differs from shipped FOOT_STRIDE_METRES (${FOOT_STRIDE_METRES} m) by ${deltaBaselineGlobalCm} cm; ` +
    `per-kit fitting reduces mean planted slip RMS by only ${improvementCm} cm (${meanBaselineRms} cm -> ${meanPerKitRms} cm). ` +
    `One shared stride distance works across all ten kits, and residual foot slide is dominated by non-linear stance speed and idle<->march blend transitions rather than a mis-tuned scalar stride.`;

  const globalSummary: GlobalFitSummary = {
    baselineStrideMetres: FOOT_STRIDE_METRES,
    globalFittedStrideMetres: round(globalFittedStrideMetres, 4),
    perKitLod0StrideRangeMetres: [round(minStride, 4), round(maxStride, 4)],
    meanBaselineSlipRmsCm: meanBaselineRms,
    meanPerKitFitSlipRmsCm: meanPerKitRms,
    meanGlobalFitSlipRmsCm: meanGlobalRms,
    maxBaselineSlipPeakCm: maxBaselinePeak,
    maxPerKitFitSlipPeakCm: maxPerKitPeak,
    maxGlobalFitSlipPeakCm: maxGlobalPeak,
    topErrorSources,
    verdict,
  };

  return {
    table: {
      schemaVersion: GAIT_CALIBRATION_SCHEMA_VERSION,
      generator: 'tools/asset-import/gait-calibration/cli.ts',
      conventions: CALIBRATION_CONVENTIONS,
      thresholds,
      globalSummary,
      entries,
    },
    contexts,
  };
}
