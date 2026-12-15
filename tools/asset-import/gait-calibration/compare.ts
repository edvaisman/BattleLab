import type { CompareIssue, CompareResult, GaitCalibrationTable } from './types.js';

export interface CompareTolerances {
  strideDeltaCm: number;
  slipRmsDeltaCm: number;
  seamJumpDeltaCm: number;
  requireMatchingDigests: boolean;
}

export const DEFAULT_COMPARE_TOLERANCES: CompareTolerances = {
  strideDeltaCm: 0.5,
  slipRmsDeltaCm: 0.25,
  seamJumpDeltaCm: 0.5,
  requireMatchingDigests: true,
};

export function compareCalibrationTables(
  saved: GaitCalibrationTable,
  current: GaitCalibrationTable,
  tolerances: CompareTolerances = DEFAULT_COMPARE_TOLERANCES,
): CompareResult {
  const issues: CompareIssue[] = [];

  if (saved.schemaVersion !== current.schemaVersion) {
    issues.push({
      severity: 'error',
      kit: '*',
      tier: '*',
      code: 'SCHEMA_VERSION_MISMATCH',
      message: `Saved schemaVersion=${saved.schemaVersion} differs from current=${current.schemaVersion}.`,
    });
  }

  const savedByKey = new Map(saved.entries.map((e) => [`${e.kit}:${e.tier}`, e]));
  const currentByKey = new Map(current.entries.map((e) => [`${e.kit}:${e.tier}`, e]));

  for (const [key, savedEntry] of savedByKey) {
    const cur = currentByKey.get(key);
    if (!cur) {
      issues.push({
        severity: 'error',
        kit: savedEntry.kit,
        tier: savedEntry.tier,
        code: 'MISSING_ENTRY',
        message: `Entry ${key} present in saved table is missing in current pack.`,
      });
      continue;
    }

    if (tolerances.requireMatchingDigests && savedEntry.sourceSha256 !== cur.sourceSha256) {
      issues.push({
        severity: 'error',
        kit: cur.kit,
        tier: cur.tier,
        code: 'INPUT_DIGEST_CHANGED',
        message: `GLB sha256 changed from ${savedEntry.sourceSha256.slice(0, 12)} to ${cur.sourceSha256.slice(0, 12)}.`,
      });
    }

    if (!cur.digestMatchesRegistry) {
      issues.push({
        severity: 'error',
        kit: cur.kit,
        tier: cur.tier,
        code: 'REGISTRY_DIGEST_MISMATCH',
        message: `GLB sha256 does not match assets/registry.json (${cur.registrySha256.slice(0, 12)}).`,
      });
    }

    if (savedEntry.fittedStrideMetres !== null && cur.fittedStrideMetres !== null) {
      const diffCm = Math.abs(savedEntry.fittedStrideMetres - cur.fittedStrideMetres) * 100;
      if (diffCm > tolerances.strideDeltaCm) {
        issues.push({
          severity: 'error',
          kit: cur.kit,
          tier: cur.tier,
          code: 'STRIDE_DRIFT',
          message: `Fitted stride shifted by ${diffCm.toFixed(2)} cm (${savedEntry.fittedStrideMetres} m -> ${cur.fittedStrideMetres} m).`,
        });
      }
    } else if (savedEntry.fittedStrideMetres !== cur.fittedStrideMetres) {
      issues.push({
        severity: 'error',
        kit: cur.kit,
        tier: cur.tier,
        code: 'STRIDE_FIT_LOST',
        message: `Fitted stride availability changed (${savedEntry.fittedStrideMetres} -> ${cur.fittedStrideMetres}).`,
      });
    }

    const rmsDelta = Math.abs(savedEntry.combinedBaselineSlipRmsCm - cur.combinedBaselineSlipRmsCm);
    if (rmsDelta > tolerances.slipRmsDeltaCm) {
      issues.push({
        severity: 'error',
        kit: cur.kit,
        tier: cur.tier,
        code: 'SLIP_RMS_DRIFT',
        message: `Baseline slip RMS changed by ${rmsDelta.toFixed(2)} cm (${savedEntry.combinedBaselineSlipRmsCm} -> ${cur.combinedBaselineSlipRmsCm} cm).`,
      });
    }

    const seamDeltaL = Math.abs(savedEntry.left.seamHeightJumpCm - cur.left.seamHeightJumpCm);
    const seamDeltaR = Math.abs(savedEntry.right.seamHeightJumpCm - cur.right.seamHeightJumpCm);
    if (Math.max(seamDeltaL, seamDeltaR) > tolerances.seamJumpDeltaCm) {
      issues.push({
        severity: 'error',
        kit: cur.kit,
        tier: cur.tier,
        code: 'SEAM_REGRESSION',
        message: `Loop seam height jump changed by L=${seamDeltaL.toFixed(2)} cm, R=${seamDeltaR.toFixed(2)} cm.`,
      });
    }

    if (
      savedEntry.footMapping.left.soleVertexIndices.join(',') !==
        cur.footMapping.left.soleVertexIndices.join(',') ||
      savedEntry.footMapping.right.soleVertexIndices.join(',') !==
        cur.footMapping.right.soleVertexIndices.join(',')
    ) {
      issues.push({
        severity: 'warning',
        kit: cur.kit,
        tier: cur.tier,
        code: 'FOOT_MAPPING_CHANGED',
        message: `Selected sole vertex indices changed for ${key}.`,
      });
    }
  }

  for (const [key, cur] of currentByKey) {
    if (!savedByKey.has(key)) {
      issues.push({
        severity: 'warning',
        kit: cur.kit,
        tier: cur.tier,
        code: 'NEW_ENTRY',
        message: `Entry ${key} is new and not present in saved table.`,
      });
    }
  }

  return {
    passed: issues.every((i) => i.severity !== 'error'),
    issues,
    checkedEntries: current.entries.length,
  };
}
