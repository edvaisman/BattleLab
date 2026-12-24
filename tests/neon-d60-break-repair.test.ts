import { describe, expect, it } from 'vitest';
import {
  D60_SEED_DEV_MAX,
  D60_SEED_MIN,
  D60_SEED_SEALED_MIN,
  D60_SEED_MAX,
  assertD60Seed,
  buildFeaturedEncounters,
  buildModernAsymmetricScenario,
  buildScaleScenario,
  runAllFailureModeProbes,
  runD60ReleaseCandidateHarness,
  runStressScenario,
  verifyCampaignSaveRoundTrip,
  verifyLocalVsWorkerParity,
  verifyOldSaveCompatibility,
} from '../packages/simulation-core/src/v4/ch4/d60_break_repair/index.js';

const DEV_BASE_SEED = 128_000_100;

describe('Neon #164 Delivery 60 — Break and repair the integrated game', () => {
  it('enforces strict D60 seed partition (128M) and blocks Astra 67M-69.99M', () => {
    expect(() => assertD60Seed(D60_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertD60Seed(D60_SEED_DEV_MAX, 'dev')).not.toThrow();
    expect(() => assertD60Seed(D60_SEED_SEALED_MIN, 'sealed')).not.toThrow();
    expect(() => assertD60Seed(D60_SEED_MAX, 'sealed')).not.toThrow();

    expect(() => assertD60Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD60Seed(69_500_000)).toThrow(RangeError);
    expect(() => assertD60Seed(104_000_001)).toThrow(RangeError);
    expect(() => assertD60Seed(D60_SEED_SEALED_MIN, 'dev')).toThrow(RangeError);
    expect(() => assertD60Seed(D60_SEED_DEV_MAX, 'sealed')).toThrow(RangeError);
  });

  it('verifies local vs Worker-style determinism/digest parity on all 3 featured encounters', () => {
    const encounters = buildFeaturedEncounters(DEV_BASE_SEED);
    expect(encounters).toHaveLength(3);

    for (const enc of encounters) {
      const parity = verifyLocalVsWorkerParity(enc.scenario, 15, 30);
      expect(parity.digestMatch, `${enc.id} digest mismatch`).toBe(true);
      expect(parity.hashMatch, `${enc.id} hash mismatch`).toBe(true);
      expect(parity.jsonBytes).toBeGreaterThan(0);
    }
  });

  it('verifies campaign save round-trip and repairs legacy old-save compatibility', () => {
    const campaign = verifyCampaignSaveRoundTrip(DEV_BASE_SEED + 10);
    expect(campaign.roundTripMatch).toBe(true);
    expect(campaign.stagesExecuted).toBeGreaterThanOrEqual(1);
    expect(campaign.checkpointBytes).toBeGreaterThan(0);

    const enc = buildFeaturedEncounters(DEV_BASE_SEED)[0];
    const compat = verifyOldSaveCompatibility(enc.scenario, 15, 30);
    // Core strictly rejects legacy save without migration
    expect(compat.rawLegacyRejectedByCore).toBe(true);
    expect(compat.coreRejectionCode).toBe('BAD_VERSION');
    // Additive repair migrates and restores bit-exactly
    expect(compat.repairedByMigration).toBe(true);
    expect(compat.postRestoreDigestMatch).toBe(true);
  });

  it('exercises all 7 required failure modes and verifies safe handling / guards', () => {
    const probes = runAllFailureModeProbes(DEV_BASE_SEED + 30);
    expect(probes).toHaveLength(7);

    const ids = new Set(probes.map((p) => p.id));
    expect(ids.has('timeout')).toBe(true);
    expect(ids.has('failed_objective')).toBe(true);
    expect(ids.has('bad_order')).toBe(true);
    expect(ids.has('captured_supplies')).toBe(true);
    expect(ids.has('finite_ammo')).toBe(true);
    expect(ids.has('lost_officer')).toBe(true);
    expect(ids.has('post_abandoned_for_help')).toBe(true);

    for (const p of probes) {
      expect(p.exercised, `${p.id} not exercised`).toBe(true);
      expect(p.handledSafely, `${p.id} not handled safely: ${p.evidence}`).toBe(true);
      expect(p.repairedOrGuarded, `${p.id} not guarded: ${p.evidence}`).toBe(true);
    }
  });

  it('stress-tests 300, 3,000, and 10,000 people plus 40 modern vs ~250 and ~1,000', () => {
    const r300 = runStressScenario('scale_300', buildScaleScenario(DEV_BASE_SEED + 20, 300), 15);
    const r3000 = runStressScenario('scale_3000', buildScaleScenario(DEV_BASE_SEED + 21, 3000), 10);
    const r10000 = runStressScenario('scale_10000', buildScaleScenario(DEV_BASE_SEED + 22, 10_000), 6);
    const m250 = runStressScenario(
      'modern_40v250',
      buildModernAsymmetricScenario(DEV_BASE_SEED + 23, 250),
      15,
    );
    const m1000 = runStressScenario(
      'modern_40v1000',
      buildModernAsymmetricScenario(DEV_BASE_SEED + 24, 1000),
      10,
    );

    for (const r of [r300, r3000, r10000, m250, m1000]) {
      expect(r.allFinite, `${r.label} non-finite`).toBe(true);
      expect(r.conservationOk, `${r.label} conservation failed: ${r.failures.join('; ')}`).toBe(true);
      expect(r.outOfBoundsAgents, `${r.label} OOB agents`).toBe(0);
      expect(r.failures).toEqual([]);
    }

    expect(r300.agentCount).toBe(300);
    expect(r3000.agentCount).toBe(3000);
    expect(r10000.agentCount).toBe(10_000);
    expect(m250.agentCount).toBe(290);
    expect(m1000.agentCount).toBe(1040);
  });

  it('runs the full integrated release-candidate harness end to end', () => {
    const report = runD60ReleaseCandidateHarness({
      baseDevSeed: DEV_BASE_SEED,
      include10k: true,
      include40v1000: true,
    });
    expect(report.overallPassed).toBe(true);
    expect(report.featuredEncounters).toHaveLength(3);
    expect(report.failureModes).toHaveLength(7);
    expect(report.stressBenchmarks).toHaveLength(5);
    expect(report.repairs.every((r) => r.afterStatus === 'PASS')).toBe(true);
  });
});
