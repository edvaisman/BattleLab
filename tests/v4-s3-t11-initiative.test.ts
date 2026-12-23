import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  DEV_SEED_RANGE,
  SEALED_SEED_RANGE,
  assertSeedInPartition,
  computeInitiativeSha256,
  createInitiativeScenario,
  deserializeInitiativeState,
  evaluateAndBoundAction,
  filterVisibleContacts,
  generatePartitionSeeds,
  issueOfficerCommand,
  runInitiativeBattle,
  runPairedInitiativeTrial,
  serializeInitiativeState,
  stepInitiative,
  verifyConservation,
} from '@battlelab/simulation-core';

describe('V4 Build III · Team 11: Small-Unit Initiative', () => {
  it('enforces strict seed partition isolation (103,000,000–103,999,999)', () => {
    expect(DEV_SEED_RANGE).toEqual({ min: 103_000_000, max: 103_849_999 });
    expect(SEALED_SEED_RANGE).toEqual({ min: 103_850_000, max: 103_999_999 });

    expect(() => assertSeedInPartition(103_000_000, 'dev')).not.toThrow();
    expect(() => assertSeedInPartition(103_849_999, 'dev')).not.toThrow();
    expect(() => assertSeedInPartition(103_850_000, 'sealed')).not.toThrow();
    expect(() => assertSeedInPartition(103_999_999, 'sealed')).not.toThrow();

    // Cross-partition and external seed rejections (including Astra's 67-69M)
    expect(() => assertSeedInPartition(103_850_000, 'dev')).toThrow();
    expect(() => assertSeedInPartition(103_849_999, 'sealed')).toThrow();
    expect(() => assertSeedInPartition(68_000_000, 'dev')).toThrow();
    expect(() => assertSeedInPartition(68_000_000, 'sealed')).toThrow();
    expect(() => assertSeedInPartition(102_999_999, 'dev')).toThrow();
    expect(() => assertSeedInPartition(104_000_000, 'sealed')).toThrow();
  });

  it('logs legal bound outcomes: approved, clamped, rejected, and overridden_by_officer', () => {
    const state = createInitiativeScenario(103_000_001, 'bounded_deputy');
    const fordUnit = state.units.find((u) => u.id === 'friendly_ford_guard')!;
    const fordMandate = state.mandates.find((m) => m.id === 'mandate_hold_ford')!;
    const archerUnit = state.units.find((u) => u.id === 'friendly_archers')!;
    const archerMandate = state.mandates.find((m) => m.id === 'mandate_preserve_archers')!;

    // 1) approved_within_bound
    const approved = evaluateAndBoundAction(
      fordUnit,
      fordMandate,
      {
        trigger: 'crossing_pressure',
        proposedAction: 'brace_ford',
        proposedDeltaPos: { x: 2, y: 0 },
        proposedAmmoSpend: 0,
        reason: 'Within speed and crossing bound',
      },
      state.crossingZones,
      state.visibleContacts,
      undefined,
      1.0,
    );
    expect(approved.outcome).toBe('approved_within_bound');
    expect(approved.boundChecked.displacementOk).toBe(true);
    expect(approved.boundChecked.crossingOk).toBe(true);
    expect(approved.boundChecked.speedOk).toBe(true);
    expect(approved.appliedDeltaPos.x).toBe(2);

    // 2) clamped_to_bound (teleportation / excessive displacement attempt)
    const clampedSpeed = evaluateAndBoundAction(
      fordUnit,
      fordMandate,
      {
        trigger: 'flank_threat',
        proposedAction: 'overshoot_dash',
        proposedDeltaPos: { x: 100, y: 0 },
        proposedAmmoSpend: 0,
        reason: 'Excessive step attempt',
      },
      state.crossingZones,
      state.visibleContacts,
      undefined,
      1.0,
    );
    expect(clampedSpeed.outcome).toBe('clamped_to_bound');
    expect(clampedSpeed.boundChecked.speedOk).toBe(false);
    expect(Math.hypot(clampedSpeed.appliedDeltaPos.x, clampedSpeed.appliedDeltaPos.y)).toBeLessThanOrEqual(
      fordUnit.speedMps + 1e-6,
    );

    // 3) clamped_to_bound (unapproved ammo dump on archers)
    const clampedAmmo = evaluateAndBoundAction(
      archerUnit,
      archerMandate,
      {
        trigger: 'focus_fire_opportunity',
        proposedAction: 'ammo_dump_probe',
        proposedDeltaPos: { x: 0, y: 0 },
        proposedAmmoSpend: 50,
        reason: 'Attempted unapproved ammo dump',
        isAmmoDumpAttempt: true,
      },
      state.crossingZones,
      state.visibleContacts,
      undefined,
      1.0,
    );
    expect(clampedAmmo.outcome).toBe('clamped_to_bound');
    expect(clampedAmmo.boundChecked.ammoOk).toBe(false);
    expect(clampedAmmo.appliedAmmoSpend).toBe(archerMandate.bounds.maxSafeVolleyPerTick);

    // 4) rejected_out_of_bound (crossing abandonment when already at edge)
    const edgeUnit = { ...fordUnit, position: { x: 122, y: 100 } };
    const rejectedCross = evaluateAndBoundAction(
      edgeUnit,
      fordMandate,
      {
        trigger: 'over_pursuit_risk',
        proposedAction: 'abandon_crossing',
        proposedDeltaPos: { x: 4, y: 0 },
        proposedAmmoSpend: 0,
        reason: 'Attempted to abandon stone ford crossing',
        isCrossingExitAttempt: true,
      },
      state.crossingZones,
      state.visibleContacts,
      undefined,
      1.0,
    );
    expect(rejectedCross.outcome).toBe('rejected_out_of_bound');
    expect(rejectedCross.boundChecked.crossingOk).toBe(false);
    expect(rejectedCross.appliedDeltaPos).toEqual({ x: 0, y: 0 });

    // 5) rejected_out_of_bound (fog-of-war hidden enemy targeting attempt)
    const rejectedFog = evaluateAndBoundAction(
      archerUnit,
      archerMandate,
      {
        trigger: 'focus_fire_opportunity',
        proposedAction: 'shoot_hidden_enemy',
        proposedDeltaPos: { x: 0, y: 0 },
        proposedAmmoSpend: 2,
        proposedFocusTargetId: 'enemy_hidden_reserve',
        reason: 'Attempted to target hidden enemy',
      },
      state.crossingZones,
      state.visibleContacts,
      undefined,
      1.0,
    );
    expect(rejectedFog.outcome).toBe('rejected_out_of_bound');
    expect(rejectedFog.boundChecked.fogOnlyOk).toBe(false);

    // 6) overridden_by_officer (explicit command immediately preempts initiative)
    issueOfficerCommand(state, {
      commandId: 'cmd_hold_1',
      tick: 0,
      unitId: 'friendly_ford_guard',
      type: 'hold_position',
      reason: 'Officer hold order',
    });
    const overridden = evaluateAndBoundAction(
      fordUnit,
      fordMandate,
      {
        trigger: 'crossing_pressure',
        proposedAction: 'deputy_brace_crossing_lip',
        proposedDeltaPos: { x: 2, y: 0 },
        proposedAmmoSpend: 0,
        reason: 'Would shift if not overridden',
      },
      state.crossingZones,
      state.visibleContacts,
      state.activeOverrides['friendly_ford_guard'],
      1.0,
    );
    expect(overridden.outcome).toBe('overridden_by_officer');
    expect(overridden.boundChecked.officerOverrideOk).toBe(false);
    expect(overridden.appliedDeltaPos).toEqual({ x: 0, y: 0 });
    expect(overridden.appliedAmmoSpend).toBe(0);
  });

  it('preempts platoon initiative immediately on officer command and resumes cleanly', () => {
    const state = createInitiativeScenario(103_000_007, 'platoon_trial');
    for (let t = 0; t < 10; t++) stepInitiative(state);

    issueOfficerCommand(state, {
      commandId: 'cmd_cease_10',
      tick: state.tick,
      unitId: 'friendly_archers',
      type: 'cease_fire',
      reason: 'Hold fire during parley',
    });
    const ammoBefore = state.units.find((u) => u.id === 'friendly_archers')!.ammo;
    for (let t = 0; t < 5; t++) stepInitiative(state);
    const ammoAfter = state.units.find((u) => u.id === 'friendly_archers')!.ammo;
    expect(ammoAfter).toBe(ammoBefore);

    const archerOverrides = state.actionLog.filter(
      (e) =>
        e.unitId === 'friendly_archers' &&
        e.tick > 10 &&
        e.tick <= 15 &&
        e.outcome === 'overridden_by_officer',
    );
    expect(archerOverrides).toHaveLength(5);

    // Resume mandate and verify initiative resumes
    issueOfficerCommand(state, {
      commandId: 'cmd_resume_15',
      tick: state.tick,
      unitId: 'friendly_archers',
      type: 'resume_mandate',
      reason: 'Resume normal mandate',
    });
    stepInitiative(state);
    const latest = state.actionLog
      .filter((e) => e.unitId === 'friendly_archers')
      .at(-1)!;
    expect(latest.outcome).not.toBe('overridden_by_officer');
    expect(verifyConservation(state).allPassed).toBe(true);
  });

  it('blocks fog-of-war hidden enemy leakage across all modes', () => {
    for (const mode of ['rigid_mandate', 'bounded_deputy', 'platoon_trial'] as const) {
      const { state, conservation } = runInitiativeBattle(103_000_013, mode, 80);
      const visible = filterVisibleContacts(
        state.enemies,
        state.units,
        state.visionRangeM,
        true,
        state.tick,
      );
      expect(visible.some((c) => c.enemyId === 'enemy_hidden_reserve')).toBe(false);
      expect(state.counters.fogLeakViolations).toBe(0);
      expect(conservation.allPassed).toBe(true);
      expect(conservation.violations).toEqual([]);
    }
  });

  it('achieves bit-exact SHA-256 save/resume parity mid-battle', () => {
    for (const mode of ['rigid_mandate', 'bounded_deputy', 'platoon_trial'] as const) {
      const seed = 103_000_029;
      const full = createInitiativeScenario(seed, mode);
      const split = createInitiativeScenario(seed, mode);

      for (let t = 0; t < 30; t++) {
        stepInitiative(full);
        stepInitiative(split);
      }

      const snap = serializeInitiativeState(split);
      const resumed = deserializeInitiativeState(snap);

      // Tamper detection check
      const tampered = { ...snap, sha256: '0'.repeat(64) };
      expect(() => deserializeInitiativeState(tampered)).toThrow(/SHA-256 mismatch/);

      for (let t = 30; t < 80; t++) {
        stepInitiative(full);
        stepInitiative(resumed);
      }

      expect(computeInitiativeSha256(resumed)).toBe(computeInitiativeSha256(full));
      expect(verifyConservation(resumed).allPassed).toBe(true);
    }
  });

  it('runs paired dev and held-out sealed trials with conservation and zero exploits', () => {
    const devSeeds = generatePartitionSeeds('dev', 40, 1009);
    const sealedSeeds = generatePartitionSeeds('sealed', 20, 1009);

    const devReport = runPairedInitiativeTrial(devSeeds, 'dev', 80);
    const sealedReport = runPairedInitiativeTrial(sealedSeeds, 'sealed', 80);

    for (const report of [devReport, sealedReport]) {
      for (const mode of ['rigid_mandate', 'bounded_deputy', 'platoon_trial'] as const) {
        const agg = report.aggregates[mode];
        expect(agg.conservationPassRate).toBe(1);
        expect(agg.totalFogLeaks).toBe(0);
        expect(agg.totalTeleportViolations).toBe(0);
        expect(agg.totalCrossingViolations).toBe(0);
      }
      expect(report.aggregates.platoon_trial.avgCoverUtilizationRate).toBeGreaterThan(
        report.aggregates.rigid_mandate.avgCoverUtilizationRate,
      );
      expect(report.aggregates.platoon_trial.avgFocusFireTicks).toBeGreaterThan(0);
    }

    // Verify no overlap between dev and sealed seeds
    const devSet = new Set(devSeeds);
    for (const s of sealedSeeds) {
      expect(devSet.has(s)).toBe(false);
    }

    console.log(
      'T11_TRIAL_SUMMARY',
      JSON.stringify({
        dev: {
          seedRange: devReport.seedRange,
          seedCount: devReport.seedCount,
          aggregates: devReport.aggregates,
          deltas: devReport.deltas,
        },
        sealed: {
          seedRange: sealedReport.seedRange,
          seedCount: sealedReport.seedCount,
          aggregates: sealedReport.aggregates,
          deltas: sealedReport.deltas,
        },
      }),
    );
  });

  it('preserves ordinary V3 BattleSimulation (v3_contested_ridge) bit-for-bit', () => {
    const ridgeA = contestedRidge(73_000_000);
    ridgeA.mission!.generals = ['balanced-v1', 'balanced-v1'];
    const simA = new BattleSimulation(ridgeA);
    for (let t = 0; t < 400; t++) simA.step();
    expect(simA.getStateDigest()).toBe('e2e45edf2b538cc1');
    expect(simA.getStateHash()).toBe('3e8aac4a');

    // Partition seed determinism check on v3_contested_ridge
    const p1 = new BattleSimulation(contestedRidge(103_000_000), false);
    const p2 = new BattleSimulation(contestedRidge(103_000_000), false);
    for (let t = 0; t < 100; t++) {
      p1.step(undefined, false);
      p2.step(undefined, false);
    }
    expect(p1.getStateDigest()).toBe(p2.getStateDigest());
    expect(p1.getStateHash()).toBe(p2.getStateHash());
  });
});
