import { describe, expect, it } from 'vitest';
import { BattleSimulation as CurrentBattleSimulation } from '@battlelab/simulation-core';
import {
  getOverlapWeightsSha256,
  loadCounterfactualEngine,
  patchOverlapSource,
  runPairedComparison,
  runThresholdRegressions,
} from '../tools/neon-neural-overlap/study.js';

const EXPECTED_WEIGHTS_SHA256 =
  '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90';

describe('PR #113: stable crowd-separation overlap key counterfactual', () => {
  it('pins the frozen update-40 weights.json SHA-256 hash', () => {
    expect(getOverlapWeightsSha256()).toBe(EXPECTED_WEIGHTS_SHA256);
  });

  it('source guard rejects unexpected or mutated BattleSimulation.ts source', () => {
    expect(() => patchOverlapSource('export class BattleSimulation {}')).toThrow(
      /Source guard failed/,
    );
  });

  it('fixes both the District 15500001 B tick-673 near-overlap and synthetic coincident-pair regressions while preserving normal listing', async () => {
    const handle = await loadCounterfactualEngine();
    try {
      const reg = runThresholdRegressions(handle.BattleSimulation);
      expect(reg.districtTick673.distance).toBeLessThanOrEqual(1e-4);
      expect(reg.districtTick673.currentNormalVsSwappedEqual).toBe(false);
      expect(reg.districtTick673.counterfactualPreservesNormal).toBe(true);
      expect(reg.districtTick673.counterfactualNormalVsSwappedEqual).toBe(true);

      expect(reg.syntheticCoincidentPair.currentNormalVsSwappedEqual).toBe(false);
      expect(reg.syntheticCoincidentPair.counterfactualPreservesNormal).toBe(true);
      expect(reg.syntheticCoincidentPair.counterfactualNormalVsSwappedEqual).toBe(true);
      expect(reg.syntheticCoincidentPair.counterfactualOverlapTriggers).toBeGreaterThan(0);
    } finally {
      handle.cleanup();
    }
  });

  it('no-overlap negative control & duplicate on Salt Plain 15500000 s0 preserve bitwise state and zero triggers', async () => {
    const handle = await loadCounterfactualEngine();
    try {
      const cur = runPairedComparison(
        CurrentBattleSimulation,
        'current',
        'neon_salt_plain_standard',
        15_500_000,
        0,
      );
      const cf = runPairedComparison(
        handle.BattleSimulation,
        'counterfactual',
        'neon_salt_plain_standard',
        15_500_000,
        0,
      );
      const dup = runPairedComparison(
        handle.BattleSimulation,
        'counterfactual',
        'neon_salt_plain_standard',
        15_500_000,
        0,
      );
      expect(cf.normal.rawDigest).toBe(cur.normal.rawDigest);
      expect(cf.normal.rawDigest).toBe(dup.normal.rawDigest);
      expect(cf.swapped.rawDigest).toBe(dup.swapped.rawDigest);
      expect(cf.normal.overlapTriggerCount).toBe(0);
      expect(cf.swapped.overlapTriggerCount).toBe(0);
      expect(cf.firstResidualDiscrepancy).toBeNull();
    } finally {
      handle.cleanup();
    }
  });
});
