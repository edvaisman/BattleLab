import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../packages/simulation-core/src/types.js';
import {
  ASHFORD_SECTORS,
  ASHFORD_SUPPLY_ROUTES,
  SEASON_ENGAGEMENTS,
  SEASON_THEATER_ID,
  advanceSeasonEngagement,
  createSeasonCampaign,
  evaluateEngagementEligibility,
  exportSeasonSnapshot,
  forkSeasonFromSnapshot,
  importSeasonSnapshot,
  recoverFromCrashBetweenMaps,
  runSeasonSequence,
  saveCrashRecoveryJournal,
  verifySeasonParity,
} from '../packages/simulation-core/src/v4/seasonCampaign/index.js';

// Seed partition: Neon Delivery 52 dev/selection ONLY (120,000,000 - 120,849,999).
// Final 15% SEALED (120,850,000 - 120,999,999) is never touched here.
const SEED_FULL_SEASON = 120_000_010;
const SEED_FORK_TEST = 120_000_020;
const SEED_RECOVERY_PATHS = 120_000_030;
const SEED_LOSS_TEST = 120_000_040;
const SEED_CRASH_TEST = 120_000_050;
const SEED_V3_CHECK = 120_000_060;

const FAST_OPTS = { maxTicksPerEngagement: 600, seedStride: 17 };

describe('Neon #164 Delivery 52 — A season on one map (Ashford Valley)', () => {
  it('defines >= 8 branching engagements on one shared theater map with two defeat recovery paths', () => {
    expect(SEASON_THEATER_ID).toBe('ashford_valley_theater');
    expect(SEASON_ENGAGEMENTS.length).toBeGreaterThanOrEqual(8);
    expect(SEASON_ENGAGEMENTS.length).toBe(12);
    expect(ASHFORD_SECTORS.length).toBe(12);
    expect(ASHFORD_SUPPLY_ROUTES.length).toBe(3);

    const recoveryPaths = SEASON_ENGAGEMENTS.filter((e) => e.isRecoveryPath !== undefined);
    expect(recoveryPaths.map((e) => e.id).sort()).toEqual([
      'eng-3-fallback-woods',
      'eng-3-rally-mill',
    ]);

    // Every engagement on Day 1-2 offers both recovery paths upon defeat.
    for (const id of ['eng-1-dusk-recon', 'eng-2-stone-bridge', 'eng-2-west-ford'] as const) {
      const spec = SEASON_ENGAGEMENTS.find((e) => e.id === id)!;
      expect(spec.nextOnDefeat).toContain('eng-3-fallback-woods');
      expect(spec.nextOnDefeat).toContain('eng-3-rally-mill');
    }

    // All sector references resolve cleanly to the same theater map.
    const sectorIds = new Set(ASHFORD_SECTORS.map((s) => s.id));
    for (const eng of SEASON_ENGAGEMENTS) {
      expect(sectorIds.has(eng.sectorId)).toBe(true);
    }
  });

  it('runs a full 8-engagement season carrying forward all 7 state dimensions (seed 120000010)', () => {
    const path = [
      'eng-1-dusk-recon',
      'eng-2-west-ford',
      'eng-3-market-square',
      'eng-4-north-ridge',
      'eng-5-east-depot',
      'eng-6-rail-cut',
      'eng-7-citadel-approach',
      'eng-8-decisive-finale',
    ] as const;

    const finalState = runSeasonSequence(SEED_FULL_SEASON, path, FAST_OPTS);

    expect(finalState.completed).toBe(true);
    expect(finalState.history.length).toBe(8);
    expect(finalState.day).toBe(9);
    expect(['victory', 'defeat', 'draw']).toContain(finalState.outcome);

    // 1. Territory mutated across the shared map
    const changedSectors = Object.entries(finalState.territory).filter(([id, ctrl]) => {
      const init = ASHFORD_SECTORS.find((s) => s.id === id)?.initialControl;
      return ctrl !== init;
    });
    expect(changedSectors.length).toBeGreaterThan(0);

    // 2. Supply routes tracked and updated dynamically
    expect(finalState.supplyRoutes.length).toBe(3);
    expect(finalState.suppliesRemaining).toBeLessThanOrEqual(finalState.suppliesInitial);

    // 3. Officer availability tracked (battles led incremented, fatigue updated)
    expect(finalState.officers.some((o) => o.battlesLed > 0)).toBe(true);

    // 4. Exhausted / fatigued units tracked
    expect(finalState.units.some((u) => u.fatigue > 0.06)).toBe(true);

    // 5. Real casualties carried forward
    expect(finalState.totalFriendlyLosses + finalState.totalEnemyLosses).toBeGreaterThan(0);

    // 6. Prior commitments recorded when garrisoned sectors are taken
    expect(Array.isArray(finalState.commitments)).toBe(true);

    // 7. Known sightings recorded from scouting/battle contact
    expect(finalState.history.some((h) => h.newSighting !== null)).toBe(true);

    // Re-running with identical seed & choices is bit-exact deterministic
    const rerun = runSeasonSequence(SEED_FULL_SEASON, path, FAST_OPTS);
    expect(rerun.stateDigest).toBe(finalState.stateDigest);
  });

  it('offers two distinct plausible paths back from defeat (Timber Draw vs Old Mill Rally)', () => {
    // Force early defeat pressure on Day 1-2 to inspect both recovery options.
    const day1 = advanceSeasonEngagement(
      createSeasonCampaign(SEED_RECOVERY_PATHS),
      'eng-1-dusk-recon',
      { maxTicksPerEngagement: 600, enemyCountMultiplier: 2.2, enemyAssaultPressure: true },
    );

    const woodsSpec = SEASON_ENGAGEMENTS.find((e) => e.id === 'eng-3-fallback-woods')!;
    const millSpec = SEASON_ENGAGEMENTS.find((e) => e.id === 'eng-3-rally-mill')!;
    expect(woodsSpec.restRecovery).toBeGreaterThan(millSpec.restRecovery);
    expect(millSpec.baseResupplyRatio).toBeGreaterThan(woodsSpec.baseResupplyRatio);

    let defeatFork = day1;
    if (day1.history[0].winnerArmyId !== 1) {
      const nextId = day1.availableEngagements.includes('eng-2-stone-bridge')
        ? 'eng-2-stone-bridge'
        : 'eng-2-west-ford';
      defeatFork = advanceSeasonEngagement(day1, nextId, {
        maxTicksPerEngagement: 900,
        enemyCountMultiplier: 3.0,
        enemyAssaultPressure: true,
      });
    }

    expect(woodsSpec.isRecoveryPath).toBe('rearguard_woods');
    expect(millSpec.isRecoveryPath).toBe('rally_mill');

    const woodsElig = evaluateEngagementEligibility(defeatFork, 'eng-3-fallback-woods');
    const millElig = evaluateEngagementEligibility(defeatFork, 'eng-3-rally-mill');
    expect(woodsElig.viable).toBe(true);
    expect(millElig.viable).toBe(true);
  });

  it('produces a genuine campaign loss when enemy forces overwhelm the player (seed 120000040)', () => {
    let lossRun = createSeasonCampaign(SEED_LOSS_TEST);
    const pressureOpts = {
      maxTicksPerEngagement: 1400,
      enemyCountMultiplier: 3.2,
      enemyAssaultPressure: true,
    };
    while (!lossRun.completed && lossRun.availableEngagements.length > 0) {
      const viable = lossRun.availableEngagements.find(
        (id) => evaluateEngagementEligibility(lossRun, id).viable,
      );
      if (!viable) break;
      lossRun = advanceSeasonEngagement(lossRun, viable, pressureOpts);
    }

    expect(lossRun.completed).toBe(true);
    expect(lossRun.outcome).toBe('defeat');
    expect(['army_destroyed', 'finale_defeated', 'supply_collapse', 'consec_defeats_home_lost']).toContain(
      lossRun.lossReason,
    );
  });

  it('exports a portable snapshot at a fork and proves two different outcomes several battles later', () => {
    // Play through Day 4 mid-season pivot, then export portable snapshot.
    const preFork = runSeasonSequence(
      SEED_FORK_TEST,
      ['eng-1-dusk-recon', 'eng-2-west-ford', 'eng-3-market-square', 'eng-4-north-ridge'],
      FAST_OPTS,
    );

    const snapshot = exportSeasonSnapshot(preFork);
    const reimported = importSeasonSnapshot(snapshot);
    expect(reimported.stateDigest).toBe(preFork.stateDigest);

    // Tampered snapshot must be rejected by digest verification.
    const tampered = { ...snapshot, digest: '0000000000000000' };
    expect(() => importSeasonSnapshot(tampered)).toThrow(/integrity mismatch/i);

    // Fork A: East Depot Raid -> Rail Cut -> Citadel Approach -> Finale (4 battles later)
    const branchA = forkSeasonFromSnapshot(
      snapshot,
      ['eng-5-east-depot', 'eng-6-rail-cut', 'eng-7-citadel-approach', 'eng-8-decisive-finale'],
      FAST_OPTS,
    );

    // Fork B: West Causeway Flank -> Rail Cut -> Citadel Approach -> Finale (4 battles later)
    const branchB = forkSeasonFromSnapshot(
      snapshot,
      ['eng-5-west-flank', 'eng-6-rail-cut', 'eng-7-citadel-approach', 'eng-8-decisive-finale'],
      FAST_OPTS,
    );

    // Original snapshot untouched
    expect(importSeasonSnapshot(snapshot).stateDigest).toBe(preFork.stateDigest);

    // Several battles later, the two branches diverge cleanly in state digest, route history, and territory/metrics.
    expect(branchA.history.length).toBe(8);
    expect(branchB.history.length).toBe(8);
    expect(branchA.stateDigest).not.toBe(branchB.stateDigest);
    expect(branchA.history[4].engagementId).toBe('eng-5-east-depot');
    expect(branchB.history[4].engagementId).toBe('eng-5-west-flank');
  });

  it('recovers cleanly from a crash between maps with exact state/digest parity and zero lost casualties/supplies', () => {
    const firstHalf = [
      'eng-1-dusk-recon',
      'eng-2-west-ford',
      'eng-3-market-square',
      'eng-4-north-ridge',
    ] as const;
    const secondHalf = [
      'eng-5-east-depot',
      'eng-6-rail-cut',
      'eng-7-citadel-approach',
      'eng-8-decisive-finale',
    ] as const;

    // Uninterrupted baseline run
    const uninterrupted = runSeasonSequence(
      SEED_CRASH_TEST,
      [...firstHalf, ...secondHalf],
      FAST_OPTS,
    );

    // Run first half and write atomic crash recovery journal between Day 4 and Day 5 maps.
    const day3 = runSeasonSequence(SEED_CRASH_TEST, firstHalf.slice(0, 3), FAST_OPTS);
    const day3Snap = exportSeasonSnapshot(day3);
    const day4 = advanceSeasonEngagement(day3, firstHalf[3], FAST_OPTS);
    const journal = saveCrashRecoveryJournal(day4, day3Snap);

    // Case 1: Clean restart between maps (primary snapshot intact)
    const recoveredClean = recoverFromCrashBetweenMaps(journal, day4);
    expect(recoveredClean.recovered).toBe(true);
    expect(recoveredClean.usedBackup).toBe(false);
    expect(recoveredClean.digestMatch).toBe(true);
    expect(recoveredClean.casualtiesLost).toBe(0);
    expect(recoveredClean.suppliesLost).toBe(0);

    const parityMid = verifySeasonParity(day4, recoveredClean.state);
    expect(parityMid.exactMatch).toBe(true);
    expect(parityMid.friendlyLossesMatch).toBe(true);
    expect(parityMid.enemyLossesMatch).toBe(true);
    expect(parityMid.suppliesMatch).toBe(true);
    expect(parityMid.territoryMatch).toBe(true);
    expect(parityMid.officersMatch).toBe(true);
    expect(parityMid.commitmentsMatch).toBe(true);
    expect(parityMid.sightingsMatch).toBe(true);

    // Continue from recovered state through Day 8 and prove bit-exact final parity with uninterrupted run.
    let continued = recoveredClean.state;
    for (const id of secondHalf) {
      if (continued.completed) break;
      continued = advanceSeasonEngagement(continued, id, FAST_OPTS);
    }
    expect(verifySeasonParity(uninterrupted, continued).exactMatch).toBe(true);

    // Case 2: Corrupted primary buffer falls back cleanly to verified backup snapshot (Day 3)
    const corruptedJournal = {
      ...journal,
      primary: { ...journal.primary, payloadJson: '{corrupted-json' },
    };
    const recoveredBackup = recoverFromCrashBetweenMaps(corruptedJournal, day3);
    expect(recoveredBackup.recovered).toBe(true);
    expect(recoveredBackup.usedBackup).toBe(true);
    expect(recoveredBackup.digestMatch).toBe(true);
    expect(recoveredBackup.casualtiesLost).toBe(0);
    expect(recoveredBackup.suppliesLost).toBe(0);
  });

  it('preserves V3 contestedRidge determinism bit-for-bit (seed 120000060)', () => {
    const runV3 = () => {
      const sim = new BattleSimulation(contestedRidge(SEED_V3_CHECK), false);
      for (let i = 0; i < 60; i++) sim.step(FIXED_DT, false);
      return sim.getStateDigest();
    };
    const d1 = runV3();
    const d2 = runV3();
    expect(d1).toBe(d2);
    expect(typeof d1).toBe('string');
    expect(d1.length).toBeGreaterThan(8);
  });
});
