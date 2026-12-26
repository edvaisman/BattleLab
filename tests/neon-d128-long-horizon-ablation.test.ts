import { describe, expect, it } from 'vitest';
import {
  D128_ABLATION_CONFIGS,
  D128_INITIAL_BLUE_ROSTER,
  D128_V3_NEMESIS_EXPECTED_DIGEST,
  D128_V3_NEMESIS_EXPECTED_PARAMS,
  assertD128Seed,
  buildD128AblationReport,
  runD128AblationCampaign,
  toD128SeedRecord,
} from '../packages/simulation-core/src/v4/d128_long_horizon_ablation/index.js';

describe('D128 Long-Horizon Combined-Ops Subsystem Ablation', () => {
  it('enforces seed partition 196M-196.99M and rejects Astra seeds', () => {
    expect(assertD128Seed(196_000_001)).toBe('dev');
    expect(assertD128Seed(196_850_000)).toBe('sealed');
    expect(() => assertD128Seed(67_000_001)).toThrow(RangeError);
    expect(() => assertD128Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD128Seed(192_000_001)).toThrow(RangeError);
    expect(() => assertD128Seed(197_000_000)).toThrow(RangeError);
  });

  it('defines exactly 5 paired ablation configurations with correct flags', () => {
    expect(D128_ABLATION_CONFIGS.length).toBe(5);
    const byId = Object.fromEntries(D128_ABLATION_CONFIGS.map((c) => [c.id, c]));
    expect(byId.baseline_none).toMatchObject({
      enableRefusalGate: false,
      enableRescue: false,
      enableBridgeArbitration: false,
    });
    expect(byId.ablate_no_refusal).toMatchObject({
      enableRefusalGate: false,
      enableRescue: true,
      enableBridgeArbitration: true,
    });
    expect(byId.ablate_no_rescue).toMatchObject({
      enableRefusalGate: true,
      enableRescue: false,
      enableBridgeArbitration: true,
    });
    expect(byId.ablate_no_bridge).toMatchObject({
      enableRefusalGate: true,
      enableRescue: true,
      enableBridgeArbitration: false,
    });
    expect(byId.full_combined_ops).toMatchObject({
      enableRefusalGate: true,
      enableRescue: true,
      enableBridgeArbitration: true,
    });
  });

  it('runs baseline_none vs full_combined_ops on seed 196000001 with zero violations and exact conservation', () => {
    const base = runD128AblationCampaign({
      seed: 196_000_001,
      configId: 'baseline_none',
    });
    const full = runD128AblationCampaign({
      seed: 196_000_001,
      configId: 'full_combined_ops',
    });

    for (const res of [base, full]) {
      expect(res.nemesisWeightDigest).toBe(D128_V3_NEMESIS_EXPECTED_DIGEST);
      expect(res.nemesisParamCount).toBe(D128_V3_NEMESIS_EXPECTED_PARAMS);
      expect(res.totalTicks).toBe(3200);
      expect(res.maxRosterDrift).toBe(0);
      expect(res.maxSupplyDrift).toBe(0);
      expect(res.totalSimConservationViolations).toBe(0);
      expect(res.totalTrueDeadViolations).toBe(0);
      expect(res.totalNonFiniteViolations).toBe(0);
      expect(res.totalOutOfBoundsViolations).toBe(0);
      expect(res.totalFogLeakViolations).toBe(0);
      expect(
        res.finalRoster.alive +
          res.finalRoster.evacuated +
          res.finalRoster.permanentKia +
          res.finalRoster.bleedoutDeaths +
          res.finalRoster.nonEvacuatedWounded,
      ).toBe(D128_INITIAL_BLUE_ROSTER);
    }

    expect(base.totalRescues).toBe(0);
    expect(base.totalBridgeDeadlockTicks).toBeGreaterThan(0);
    expect(full.totalBridgeDeadlockTicks).toBe(0);
    expect(full.supplyDeliveryRatio).toBeGreaterThan(base.supplyDeliveryRatio);
    expect(full.totalRescues).toBeGreaterThan(0);

    const records = D128_ABLATION_CONFIGS.map((c) =>
      c.id === 'baseline_none'
        ? toD128SeedRecord(base)
        : c.id === 'full_combined_ops'
          ? toD128SeedRecord(full)
          : toD128SeedRecord(
              runD128AblationCampaign({ seed: 196_000_001, configId: c.id }),
            ),
    );
    const report = buildD128AblationReport(
      records,
      [196_000_001],
      D128_ABLATION_CONFIGS.map((c) => c.id),
      0,
    );
    expect(report.marginalLifts.length).toBe(3);
    expect(report.totals.totalViolations).toBe(0);
    expect(report.totals.totalLiveSimTicks).toBe(16_000);
  }, 180_000);
});
