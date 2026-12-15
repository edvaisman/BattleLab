import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeSingleTierPreGlobal,
  calibrateInfantryPack,
  finalizeTierMeasurement,
  loadRegistryDigests,
} from '../tools/asset-import/gait-calibration/analyzer.js';
import { compareCalibrationTables } from '../tools/asset-import/gait-calibration/compare.js';
import { renderTierDiagnosticSvg } from '../tools/asset-import/gait-calibration/diagnostics.js';
import {
  buildVatPositions,
  fromHalfFloat,
  toHalfFloat,
  type ParsedGlbAsset,
  type ParsedMeshTier,
} from '../tools/asset-import/gait-calibration/glb.js';
import {
  DEFAULT_THRESHOLDS,
  INFANTRY_KITS,
  LOD_TIERS,
  type GaitCalibrationTable,
} from '../tools/asset-import/gait-calibration/types.js';

const REPO_ROOT = resolve(new URL('..', import.meta.url).pathname);
const SAVED_TABLE_PATH = resolve(
  REPO_ROOT,
  'tools/asset-import/gait-calibration/gait-calibration.v1.json',
);

const rendererRequire = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { DataUtils }: Pick<typeof import('three'), 'DataUtils'> = await import(
  rendererRequire.resolve('three/src/extras/DataUtils.js')
);

interface SyntheticGaitOptions {
  strideMetres?: number;
  scale?: number;
  swapYZ?: boolean;
  oscillateAlongX?: boolean;
  freezeLeftFoot?: boolean;
  inPhaseHop?: boolean;
  seamHeightBreakMetres?: number;
  omitMarchClip?: boolean;
  swapSides?: boolean;
  sha256?: string;
}

/**
 * Builds a small original synthetic biped mesh (8 left-foot vertices, 8 right-foot vertices,
 * 4 torso/head vertices) with exact analytically defined gait kinematics for offline QA.
 */
function buildSyntheticBipedAsset(opts: SyntheticGaitOptions = {}): ParsedGlbAsset {
  const stride = opts.strideMetres ?? 1.6;
  const scale = opts.scale ?? 1.0;
  const leftX = (opts.swapSides ? -0.12 : 0.12) * scale;
  const rightX = (opts.swapSides ? 0.12 : -0.12) * scale;

  // 8 left sole verts + 8 right sole verts + 4 upper body verts = 20 verts
  const vCount = 20;
  const basePositions = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);

  const offsets = [
    [-0.03, 0, -0.06],
    [0.03, 0, -0.06],
    [-0.03, 0, 0.0],
    [0.03, 0, 0.0],
    [-0.03, 0, 0.06],
    [0.03, 0, 0.06],
    [-0.02, 0.02, 0.0],
    [0.02, 0.02, 0.0],
  ];

  for (let i = 0; i < 8; i++) {
    // Left foot (0..7)
    basePositions[i * 3] = leftX + offsets[i][0] * scale;
    basePositions[i * 3 + 1] = offsets[i][1] * scale;
    basePositions[i * 3 + 2] = offsets[i][2] * scale;
    uvs[i * 2] = 0.1;
    uvs[i * 2 + 1] = 0.1;

    // Right foot (8..15)
    const r = i + 8;
    basePositions[r * 3] = rightX + offsets[i][0] * scale;
    basePositions[r * 3 + 1] = offsets[i][1] * scale;
    basePositions[r * 3 + 2] = offsets[i][2] * scale;
    uvs[r * 2] = 0.1;
    uvs[r * 2 + 1] = 0.1;
  }

  // Head/torso vertices (16..19) establishing 1.72 m height
  const torso = [
    [-0.15, 0.9, 0],
    [0.15, 0.9, 0],
    [-0.08, 1.72, 0],
    [0.08, 1.72, 0],
  ];
  for (let i = 0; i < 4; i++) {
    const idx = 16 + i;
    basePositions[idx * 3] = torso[i][0] * scale;
    basePositions[idx * 3 + 1] = torso[i][1] * scale;
    basePositions[idx * 3 + 2] = torso[i][2] * scale;
    uvs[idx * 2] = 0.1;
    uvs[idx * 2 + 1] = 0.2;
  }

  // Piecewise linear constant-velocity stance over half cycle [0..0.5], swing over [0.5..1.0]
  // Stance moves linearly backward from +stride/4 to -stride/4 over delta_cycle = 0.5 -> dz/dCycle = -stride
  const footMotion = (phase01: number): { dy: number; dz: number } => {
    const p = ((phase01 % 1) + 1) % 1;
    if (p <= 0.5) {
      // Planted stance: exact constant velocity -stride * p
      const dz = (0.25 - p) * stride;
      return { dy: 0, dz };
    }
    // Swing phase: smooth arc back from -stride/4 to +stride/4 with 12 cm peak lift
    const u = (p - 0.5) / 0.5;
    const dz = (-0.25 + 0.5 * u) * stride;
    const dy = Math.sin(u * Math.PI) * 0.12;
    return { dy, dz };
  };

  const transformPoint = (x: number, y: number, z: number): [number, number, number] => {
    if (opts.swapYZ) return [x, z, y];
    return [x, y, z];
  };

  // Re-map base positions if swapYZ is requested
  if (opts.swapYZ) {
    for (let v = 0; v < vCount; v++) {
      const [nx, ny, nz] = transformPoint(
        basePositions[v * 3],
        basePositions[v * 3 + 1],
        basePositions[v * 3 + 2],
      );
      basePositions[v * 3] = nx;
      basePositions[v * 3 + 1] = ny;
      basePositions[v * 3 + 2] = nz;
    }
  }

  const morphDeltas: Float32Array[] = [];
  for (let frame = 0; frame < 32; frame++) {
    const delta = new Float32Array(vCount * 3);
    const clipIdx = Math.floor(frame / 8);
    const localKey = frame % 8;
    if (clipIdx === 1) {
      // march clip
      const phaseL = localKey / 8;
      const phaseR = opts.inPhaseHop ? phaseL : (phaseL + 0.5) % 1;
      const lm = opts.freezeLeftFoot ? { dy: 0, dz: 0 } : footMotion(phaseL);
      const rm = footMotion(phaseR);

      let seamDy = 0;
      if (opts.seamHeightBreakMetres && localKey === 7) {
        seamDy = opts.seamHeightBreakMetres;
      }

      for (let i = 0; i < 8; i++) {
        const ldx = opts.oscillateAlongX ? lm.dz * scale : 0;
        const ldy = (lm.dy + seamDy) * scale;
        const ldz = opts.oscillateAlongX ? 0 : lm.dz * scale;
        const [tlx, tly, tlz] = transformPoint(ldx, ldy, ldz);
        delta[i * 3] = tlx;
        delta[i * 3 + 1] = tly;
        delta[i * 3 + 2] = tlz;

        const r = i + 8;
        const rdx = opts.oscillateAlongX ? rm.dz * scale : 0;
        const rdy = rm.dy * scale;
        const rdz = opts.oscillateAlongX ? 0 : rm.dz * scale;
        const [trx, tryY, trz] = transformPoint(rdx, rdy, rdz);
        delta[r * 3] = trx;
        delta[r * 3 + 1] = tryY;
        delta[r * 3 + 2] = trz;
      }
    }
    morphDeltas.push(delta);
  }

  const { vatFloat32Positions, vatHalfFloatPositions, maxHalfFloatErrorMetres } = buildVatPositions(
    basePositions,
    morphDeltas,
  );

  const tier: ParsedMeshTier = {
    name: 'LOD0',
    vertexCount: vCount,
    triangleCount: 12,
    indices: new Uint32Array(36),
    basePositions,
    uvs,
    morphDeltas,
    vatFloat32Positions,
    vatHalfFloatPositions,
    maxHalfFloatErrorMetres,
  };

  const clips: ParsedGlbAsset['clips'] = {
    idle: { name: 'idle', frameOffset: 0, frameCount: 8, keyframeCount: 9, durationSeconds: 2.0, loops: true },
    attack: { name: 'attack', frameOffset: 16, frameCount: 8, keyframeCount: 9, durationSeconds: 1.0, loops: true },
    fall: { name: 'fall', frameOffset: 24, frameCount: 8, keyframeCount: 8, durationSeconds: 1.25, loops: false },
  };
  if (!opts.omitMarchClip) {
    clips.march = {
      name: 'march',
      frameOffset: 8,
      frameCount: 8,
      keyframeCount: 9,
      durationSeconds: 1.667,
      loops: true,
    };
  }

  return {
    sha256: opts.sha256 ?? 'synthetic0000000000000000000000000000000000000000000000000000000',
    copyright: 'BattleLab Contributors (MIT synthetic test fixture)',
    clips,
    availableClipNames: Object.keys(clips),
    tiers: { LOD0: tier },
  };
}

describe('Infantry gait calibration — offline pack & synthetic verification', () => {
  it('matches Three.js DataUtils half-float encoding bit-for-bit across gait coordinate range', () => {
    const samples = [0, -0, 0.0001, 0.015, 0.12345, -0.4567, 1.65, 2.345, -1.999, 0.00001];
    for (const v of samples) {
      expect(toHalfFloat(v)).toBe(DataUtils.toHalfFloat(v));
      expect(fromHalfFloat(toHalfFloat(v))).toBe(DataUtils.fromHalfFloat(DataUtils.toHalfFloat(v)));
    }
  });

  it('covers all 30 kit x tier combinations offline, matches registry digests, and reproduces the saved table deterministically', () => {
    const run1 = calibrateInfantryPack(REPO_ROOT);
    const run2 = calibrateInfantryPack(REPO_ROOT);

    // Repeatability check across two clean runs
    expect(JSON.stringify(run1.table)).toBe(JSON.stringify(run2.table));
    expect(run1.table.entries).toHaveLength(INFANTRY_KITS.length * LOD_TIERS.length);

    // Compare against committed table
    const saved = JSON.parse(readFileSync(SAVED_TABLE_PATH, 'utf-8')) as GaitCalibrationTable;
    const cmp = compareCalibrationTables(saved, run1.table);
    expect(cmp.passed).toBe(true);
    expect(cmp.issues.filter((i) => i.severity === 'error')).toHaveLength(0);

    // Verify all 10 GLB digests against assets/registry.json
    const registry = loadRegistryDigests(REPO_ROOT);
    for (const kit of INFANTRY_KITS) {
      const regSha = registry[`assets/packs/0ad/${kit}.glb`];
      expect(regSha).toBeTruthy();
      for (const tier of LOD_TIERS) {
        const entry = run1.table.entries.find((e) => e.kit === kit && e.tier === tier);
        expect(entry).toBeDefined();
        expect(entry!.sourceSha256).toBe(regSha);
        expect(entry!.digestMatchesRegistry).toBe(true);
        expect(entry!.footMapping.left.soleVertexCount).toBeGreaterThanOrEqual(
          DEFAULT_THRESHOLDS.minSoleVerticesPerFoot,
        );
        expect(entry!.footMapping.right.soleVertexCount).toBeGreaterThanOrEqual(
          DEFAULT_THRESHOLDS.minSoleVerticesPerFoot,
        );
        expect(entry!.footMapping.left.meanXMetres).toBeGreaterThan(
          entry!.footMapping.right.meanXMetres,
        );
        expect(entry!.footMapping.antiphaseSeparationDeg).toBeGreaterThan(150);
        expect(entry!.left.contactIntervalsTwoCycles.length).toBeGreaterThanOrEqual(2);
        expect(entry!.right.contactIntervalsTwoCycles.length).toBeGreaterThanOrEqual(2);
        expect(entry!.left.twoCyclePeriodicityMaxDiffCm).toBeLessThan(0.01);
        expect(entry!.right.twoCyclePeriodicityMaxDiffCm).toBeLessThan(0.01);
        expect(entry!.cadenceConvergence.converged).toBe(true);
        expect(entry!.halfFloatMaxQuantizationErrorMm).toBeLessThan(2.0);
        expect(entry!.fittedStrideMetres).toBeGreaterThan(1.3);
        expect(entry!.fittedStrideMetres).toBeLessThan(1.8);
        expect(entry!.crossCheck.leftFitEvaluatedOnRightRmsCm).not.toBeNull();
        expect(entry!.crossCheck.rightFitEvaluatedOnLeftRmsCm).not.toBeNull();
        expect(entry!.crossCheck.lod0FitEvaluatedHereRmsCm).not.toBeNull();
      }
    }

    // Hittite long robe hem must be separated from footwear
    const hittiteLod0 = run1.table.entries.find((e) => e.kit === 'hittite' && e.tier === 'LOD0')!;
    expect(hittiteLod0.footMapping.excludedClothingLowVertices).toBeGreaterThan(0);

    // Diagnostic SVG renders cleanly with phase, contact status and CC BY-SA attribution
    const svg = renderTierDiagnosticSvg(run1.contexts[0], run1.table.entries[0]);
    expect(svg).toContain('<svg');
    expect(svg).toContain('phase=0.00');
    expect(svg).toContain('PLANTED');
    expect(svg).toContain('CC BY-SA 3.0');
  });

  it('passes a clean synthetic gait and recovers exact ground-truth stride distance', () => {
    const asset = buildSyntheticBipedAsset({ strideMetres: 1.6 });
    const ctx = analyzeSingleTierPreGlobal('rome', 'LOD0', asset, '');
    const m = finalizeTierMeasurement(ctx, 1.6, ctx.fittedStrideMetres);

    expect(m.warnings).toHaveLength(0);
    expect(m.footMapping.antiphaseSeparationDeg).toBeCloseTo(180, 0);
    expect(m.fittedStrideMetres).toBeCloseTo(1.6, 2);
    expect(m.combinedPerKitFitSlipRmsCm).toBeLessThan(0.5);
    expect(m.left.seamHeightJumpCm).toBeLessThan(0.5);
    expect(m.right.seamHeightJumpCm).toBeLessThan(0.5);
    expect(m.cadenceConvergence.converged).toBe(true);
  });

  it('catches a frozen foot', () => {
    const asset = buildSyntheticBipedAsset({ freezeLeftFoot: true });
    const ctx = analyzeSingleTierPreGlobal('rome', 'LOD0', asset, '');
    const m = finalizeTierMeasurement(ctx, 1.6, ctx.fittedStrideMetres);

    expect(m.warnings.some((w) => w.includes('AMBIGUOUS_GAIT_PHASE') || w.includes('DEGRADED_FOOT_GEOMETRY'))).toBe(
      true,
    );
    expect(m.footMapping.left.footVertexCount + m.footMapping.right.footVertexCount).toBeLessThanOrEqual(8);
  });

  it('catches a wrong travel distance (1.65 m baseline applied to 2.25 m gait)', () => {
    const asset = buildSyntheticBipedAsset({ strideMetres: 2.25 });
    const ctx = analyzeSingleTierPreGlobal('rome', 'LOD0', asset, '');
    const m = finalizeTierMeasurement(ctx, 1.65, ctx.fittedStrideMetres);

    expect(m.fittedStrideMetres).toBeCloseTo(2.25, 2);
    expect(m.combinedBaselineSlipRmsCm).toBeGreaterThan(7.0);
    expect(m.combinedPerKitFitSlipRmsCm).toBeLessThan(0.5);
  });

  it('catches a missing required clip', () => {
    const asset = buildSyntheticBipedAsset({ omitMarchClip: true });
    const ctx = analyzeSingleTierPreGlobal('rome', 'LOD0', asset, '');
    const m = finalizeTierMeasurement(ctx, 1.6, ctx.fittedStrideMetres);

    expect(m.warnings.some((w) => w.startsWith('MISSING_CLIP:'))).toBe(true);
  });

  it('catches a switched left/right side mapping', () => {
    const normal = buildSyntheticBipedAsset({ strideMetres: 1.6, swapSides: false });
    const swapped = buildSyntheticBipedAsset({ strideMetres: 1.6, swapSides: true });
    const ctxNormal = analyzeSingleTierPreGlobal('rome', 'LOD0', normal, '');
    const ctxSwapped = analyzeSingleTierPreGlobal('rome', 'LOD0', swapped, '');

    // Normal left foot uses vertex indices 0..7; swapped geometry places vertices 8..15 on +X
    expect(ctxNormal.footAudit.left.soleVertexIndices).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(ctxSwapped.footAudit.left.soleVertexIndices).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
    // Comparing swapped against normal saved table flags changed foot mapping
    const saved = JSON.parse(readFileSync(SAVED_TABLE_PATH, 'utf-8')) as GaitCalibrationTable;
    const mNormal = finalizeTierMeasurement(ctxNormal, 1.6, ctxNormal.fittedStrideMetres);
    const mSwapped = finalizeTierMeasurement(ctxSwapped, 1.6, ctxSwapped.fittedStrideMetres);
    const cmp = compareCalibrationTables(
      { ...saved, entries: [mNormal] },
      { ...saved, entries: [mSwapped] },
    );
    expect(cmp.issues.some((i) => i.code === 'FOOT_MAPPING_CHANGED')).toBe(true);
  });

  it('catches a broken loop seam', () => {
    const asset = buildSyntheticBipedAsset({ strideMetres: 1.6, seamHeightBreakMetres: 0.08 });
    const ctx = analyzeSingleTierPreGlobal('rome', 'LOD0', asset, '');
    const m = finalizeTierMeasurement(ctx, 1.6, ctx.fittedStrideMetres);

    expect(m.left.seamHeightJumpCm).toBeGreaterThan(5.0);
    expect(m.warnings.some((w) => w.startsWith('SEAM_HEIGHT_JUMP:'))).toBe(true);
  });

  it('catches a changed input digest and stride drift via comparator', () => {
    const saved = JSON.parse(readFileSync(SAVED_TABLE_PATH, 'utf-8')) as GaitCalibrationTable;
    const mutated: GaitCalibrationTable = structuredClone(saved);
    mutated.entries[0].sourceSha256 = 'deadbeef'.repeat(8);
    mutated.entries[0].fittedStrideMetres = (mutated.entries[0].fittedStrideMetres ?? 1.5) + 0.12;

    const cmp = compareCalibrationTables(saved, mutated);
    expect(cmp.passed).toBe(false);
    expect(cmp.issues.some((i) => i.code === 'INPUT_DIGEST_CHANGED')).toBe(true);
    expect(cmp.issues.some((i) => i.code === 'STRIDE_DRIFT')).toBe(true);
  });

  it('catches an ambiguous in-phase hopping gait', () => {
    const asset = buildSyntheticBipedAsset({ strideMetres: 1.6, inPhaseHop: true });
    const ctx = analyzeSingleTierPreGlobal('rome', 'LOD0', asset, '');
    const m = finalizeTierMeasurement(ctx, 1.6, ctx.fittedStrideMetres);

    expect(m.footMapping.antiphaseSeparationDeg).toBeLessThan(10);
    expect(m.warnings.some((w) => w.startsWith('AMBIGUOUS_GAIT_PHASE:'))).toBe(true);
  });

  it('catches unit scale errors (cm instead of m) and axis errors (Z-up or X-forward)', () => {
    const cmAsset = buildSyntheticBipedAsset({ scale: 100 });
    const ctxCm = analyzeSingleTierPreGlobal('rome', 'LOD0', cmAsset, '');
    expect(ctxCm.warnings.some((w) => w.startsWith('UNIT_OR_AXIS_ERROR:'))).toBe(true);

    const zUpAsset = buildSyntheticBipedAsset({ swapYZ: true });
    const ctxZUp = analyzeSingleTierPreGlobal('rome', 'LOD0', zUpAsset, '');
    expect(ctxZUp.warnings.some((w) => w.startsWith('UNIT_OR_AXIS_ERROR:'))).toBe(true);

    const xFwdAsset = buildSyntheticBipedAsset({ oscillateAlongX: true });
    const ctxXFwd = analyzeSingleTierPreGlobal('rome', 'LOD0', xFwdAsset, '');
    expect(
      ctxXFwd.warnings.some(
        (w) => w.startsWith('UNIT_OR_AXIS_ERROR:') || w.startsWith('FROZEN_OR_MISSING_FEET:'),
      ),
    ).toBe(true);
  });
});
