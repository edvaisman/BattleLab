import { describe, expect, it } from 'vitest';
import {
  D132_ABLATION_CONFIGS,
  D132_DAYS_PER_CAMPAIGN,
  D132_INITIAL_BLUE_ROSTER,
  D132_INITIAL_ENEMY_PER_DAY,
  D132_PAIRED_SEEDS,
  D132_SEED_MAX,
  D132_SEED_MIN,
  D132_TICKS_PER_DAY,
  D132_TOTAL_SOLDIERS_PER_DAY,
  assertD132Seed,
  auditSupplyConservation,
  buildD132AblationReport,
  createInitialSupplyLedger,
  generateD132SeedSchedule,
  runD132AblationCampaign,
  toD132SeedRecord,
  totalSupplySpawned,
  type D132SeedConfigRecord,
} from '../packages/simulation-core/src/v4/d132_division_ablation/index.js';

describe('BattleLab D132 — Bicentennial 10,000-Soldier Division-Scale Combined-Ops Ablation', () => {
  it('enforces bicentennial seed partition [200M, 200.999M] and rejects Astra [67M, 69.99M]', () => {
    expect(assertD132Seed(200_000_001)).toBe('dev');
    expect(assertD132Seed(200_000_002)).toBe('dev');
    expect(assertD132Seed(200_850_000)).toBe('sealed');
    expect(assertD132Seed(D132_SEED_MAX)).toBe('sealed');

    expect(() => assertD132Seed(D132_SEED_MIN - 1)).toThrow(RangeError);
    expect(() => assertD132Seed(D132_SEED_MAX + 1)).toThrow(RangeError);
    expect(() => assertD132Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD132Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD132Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD132Seed(200_000_001.5)).toThrow(RangeError);
  });

  it('defines exact 10,000-soldier division scale and 5 paired ablation configs', () => {
    expect(D132_INITIAL_BLUE_ROSTER).toBe(5_000);
    expect(D132_INITIAL_ENEMY_PER_DAY).toBe(5_000);
    expect(D132_TOTAL_SOLDIERS_PER_DAY).toBe(10_000);
    expect(D132_DAYS_PER_CAMPAIGN).toBe(4);
    expect(D132_TICKS_PER_DAY).toBe(400);
    expect(D132_PAIRED_SEEDS).toEqual([200_000_001, 200_000_002]);
    expect(D132_ABLATION_CONFIGS.map((c) => c.id)).toEqual([
      'baseline_none',
      'ablate_no_refusal',
      'ablate_no_rescue',
      'ablate_no_bridge',
      'full_combined_ops',
    ]);
  });

  it('initializes division-scale integer supply ledger with zero drift', () => {
    const ledger = createInitialSupplyLedger();
    expect(ledger.ammo.spawned).toBe(300_000);
    expect(ledger.rations.spawned).toBe(225_000);
    expect(ledger.fuel.spawned).toBe(150_000);
    expect(ledger.medkits.spawned).toBe(30_000);
    expect(totalSupplySpawned(ledger)).toBe(705_000);
    expect(auditSupplyConservation(ledger)).toBe(0);
  });

  it('generates deterministic scaled seed schedules', () => {
    const s1a = generateD132SeedSchedule(200_000_001);
    const s1b = generateD132SeedSchedule(200_000_001);
    const s2 = generateD132SeedSchedule(200_000_002);

    expect(s1a.scheduleDigest).toBe(s1b.scheduleDigest);
    expect(s1a.scheduleDigest).not.toBe(s2.scheduleDigest);
    expect(s1a.days).toHaveLength(4);
    expect(s1a.days[2].ambushDownTarget).toBeGreaterThanOrEqual(150);
    expect(s1a.days[2].ambushDownTarget).toBeLessThanOrEqual(300);
  });

  it('runs a live 10,000-soldier division-scale campaign slice with zero conservation violations', () => {
    const res = runD132AblationCampaign({
      seed: 200_000_001,
      configId: 'full_combined_ops',
      initialBlueRoster: 5_000,
    });
    expect(res.peakTotalSoldiersOnField).toBe(10_000);
    expect(res.totalTicks).toBe(1_600);
    expect(res.days).toHaveLength(4);
    expect(res.totalSimConservationViolations).toBe(0);
    expect(res.maxRosterDrift).toBe(0);
    expect(res.maxSupplyDrift).toBe(0);
    expect(res.totalNonFiniteViolations).toBe(0);
    expect(res.totalOutOfBoundsViolations).toBe(0);
    expect(res.totalTrueDeadViolations).toBe(0);
    expect(res.totalFogLeakViolations).toBe(0);
    expect(res.finalBridge.deadlockTicks).toBe(0);
    expect(toD132SeedRecord(res).totalViolations).toBe(0);
  }, 120_000);

  it('computes exact marginal lifts and synergy residual across 5 configs', () => {
    const mockRecord = (
      configId: (typeof D132_ABLATION_CONFIGS)[number]['id'],
      survivalPct: number,
      totalPermanentLosses: number,
      permanentKia: number,
      bleedoutDeaths: number,
      nonEvacuatedWounded: number,
      rescuesCompleted: number,
      refusalsTriggered: number,
      bridgeDeadlocks: number,
      supplyDeliveryRatio: number,
      enemyKia: number,
    ): D132SeedConfigRecord => {
      const cfg = D132_ABLATION_CONFIGS.find((c) => c.id === configId)!;
      return {
        seed: 200_000_001,
        configId,
        enableRefusalGate: cfg.enableRefusalGate,
        enableRescue: cfg.enableRescue,
        enableBridgeArbitration: cfg.enableBridgeArbitration,
        nemesisWeightDigest: '92ebc3f5edb62f6b',
        nemesisParamCount: 495,
        survivalPct,
        trueBlueVeteranSurvivors: Math.round((survivalPct / 100) * 5_000),
        totalPermanentLosses,
        permanentKia,
        bleedoutDeaths,
        nonEvacuatedWounded,
        downs: rescuesCompleted + bleedoutDeaths + nonEvacuatedWounded,
        rescuesCompleted,
        evacuationsCompleted: 0,
        rescuesAndEvacTotal: rescuesCompleted,
        rescueRate:
          rescuesCompleted > 0
            ? rescuesCompleted / (rescuesCompleted + bleedoutDeaths + nonEvacuatedWounded)
            : 0,
        refusalsTriggered,
        totalDecisions: 80,
        bridgeDeadlocks,
        bridgeRepairCompleted: cfg.enableBridgeArbitration,
        supplyDeliveryRatio,
        enemyKia,
        exchangeRatio: totalPermanentLosses > 0 ? enemyKia / totalPermanentLosses : 0,
        peakEngagedCount: 3_000,
        elapsedMs: 100,
        meanTickMs: 25,
        p95TickMs: 45,
        peakRssMb: 160,
        maxRosterDrift: 0,
        maxSupplyDrift: 0,
        totalViolations: 0,
        campaignDigest: `mock-${configId}`,
      };
    };

    const records: D132SeedConfigRecord[] = [
      mockRecord('baseline_none', 0.7, 4965, 3158, 1688, 119, 0, 0, 92, 0.1115, 2026),
      mockRecord('ablate_no_refusal', 33.15, 3342, 3310, 0, 32, 3510, 0, 0, 0.3752, 3287),
      mockRecord('ablate_no_rescue', 31.19, 3440, 1609, 1786, 45, 0, 57, 0, 0.3807, 1215),
      mockRecord('ablate_no_bridge', 70.97, 1451, 1444, 0, 7, 2329, 56, 92, 0.108, 1725),
      mockRecord('full_combined_ops', 71.07, 1446, 1441, 0, 5, 2346, 56, 0, 0.377, 1737),
    ];

    const report = buildD132AblationReport(
      records,
      [200_000_001],
      D132_ABLATION_CONFIGS.map((c) => c.id),
      500,
    );
    expect(report.configs).toHaveLength(5);
    expect(report.marginalLifts).toHaveLength(3);
    expect(report.marginalLifts[0].survivalPctLift).toBeCloseTo(37.92, 2);
    expect(report.marginalLifts[1].survivalPctLift).toBeCloseTo(39.88, 2);
    expect(report.marginalLifts[2].bridgeDeadlocksDelta).toBe(-92);
    expect(report.synergyResidual.totalLiftFullMinusBaseline.survivalPct).toBeCloseTo(70.37, 2);
    expect(report.totals.totalViolations).toBe(0);
  });
});
