/**
 * Deterministic seeded episode generator, reproducible training dataset builder,
 * and canonical replayable failure cases for Neon #164 Delivery 53.
 *
 * Uses ONLY dev seeds in [121_000_000, 121_849_999]. Sealed split untouched.
 */

import { auditCreditAssignment } from './creditAudit.js';
import {
  assertSeedInRange,
  DEV_SEED_MAX,
  SEED_MIN,
  type OrderLifecycleRecord,
  type ReplayableFailureCase,
  type TrainingDatasetSample,
  type TrainingSample,
} from './types.js';

/** Deterministic Mulberry32 PRNG keyed strictly by an assigned Neon seed. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a realistic, deterministic instruction -> acceptance -> movement -> outcome
 * episode containing clean voluntary actions AND every audited trap category:
 *  - early outcome arriving before acceptance/movement
 *  - unit already in place before instruction
 *  - duplicated team reward pool shared across 2-3 units
 *  - forced single-option review
 *  - rejected order
 *  - missed opportunity
 */
export function generateSeededLifecycleEpisode(seed: number): OrderLifecycleRecord[] {
  assertSeedInRange(seed, 'dev');
  const rng = mulberry32(seed);
  const t0 = 20 + Math.floor(rng() * 40);
  const poolId = `team-pool-${seed}-objA`;
  const poolMag = 1.0;

  return [
    // 1. Clean voluntary success contributing to shared team pool
    {
      recordId: `${seed}-vol-1`,
      seed,
      side: 0,
      slot: 0,
      unitId: 'u-north-1',
      actionId: 'drive_objA',
      optionCount: 3,
      instructionTick: t0,
      acceptanceTick: t0 + 4,
      movementStartTick: t0 + 6,
      arrivalTick: t0 + 40,
      outcomeTick: t0 + 48,
      accepted: true,
      alreadyInPlace: false,
      missedOpportunity: false,
      rawReward: 0.4,
      teamRewardPoolId: poolId,
      teamRewardMagnitude: poolMag,
    },
    // 2. Second voluntary mover sharing the SAME team reward pool (must split, not double)
    {
      recordId: `${seed}-vol-2`,
      seed,
      side: 0,
      slot: 1,
      unitId: 'u-north-2',
      actionId: 'flank_objA',
      optionCount: 2,
      instructionTick: t0 + 2,
      acceptanceTick: t0 + 6,
      movementStartTick: t0 + 9,
      arrivalTick: t0 + 44,
      outcomeTick: t0 + 48,
      accepted: true,
      alreadyInPlace: false,
      missedOpportunity: false,
      rawReward: 0.3,
      teamRewardPoolId: poolId,
      teamRewardMagnitude: poolMag,
    },
    // 3. Earlier-event trap: outcome occurred BEFORE acceptance/movement
    {
      recordId: `${seed}-early-1`,
      seed,
      side: 0,
      slot: 0,
      unitId: 'u-north-3',
      actionId: 'press_ridge',
      optionCount: 3,
      instructionTick: t0 + 100,
      acceptanceTick: t0 + 105,
      movementStartTick: t0 + 108,
      arrivalTick: null,
      outcomeTick: t0 + 92, // 8 ticks BEFORE instruction, 16 before movement
      accepted: true,
      alreadyInPlace: false,
      missedOpportunity: false,
      rawReward: 0.75,
      teamRewardPoolId: null,
      teamRewardMagnitude: 0,
    },
    // 4. Already-in-place trap: unit stood on objective before instruction
    {
      recordId: `${seed}-inplace-1`,
      seed,
      side: 0,
      slot: 1,
      unitId: 'u-north-4',
      actionId: 'hold_objA',
      optionCount: 2,
      instructionTick: t0 + 20,
      acceptanceTick: t0 + 22,
      movementStartTick: null,
      arrivalTick: t0 + 20,
      outcomeTick: t0 + 48,
      accepted: true,
      alreadyInPlace: true,
      missedOpportunity: false,
      rawReward: 0.5,
      teamRewardPoolId: poolId,
      teamRewardMagnitude: poolMag,
    },
    // 5. Forced option (only 1 legal choice) -> excluded from voluntary credit
    {
      recordId: `${seed}-forced-1`,
      seed,
      side: 0,
      slot: 0,
      unitId: 'u-north-5',
      actionId: 'keep',
      optionCount: 1,
      instructionTick: t0 + 60,
      acceptanceTick: t0 + 60,
      movementStartTick: null,
      arrivalTick: null,
      outcomeTick: t0 + 90,
      accepted: true,
      alreadyInPlace: false,
      missedOpportunity: false,
      rawReward: 0.25,
      teamRewardPoolId: null,
      teamRewardMagnitude: 0,
    },
    // 6. Rejected order -> excluded from execution credit
    {
      recordId: `${seed}-rejected-1`,
      seed,
      side: 0,
      slot: 1,
      unitId: 'u-north-6',
      actionId: 'cross_ford',
      optionCount: 3,
      instructionTick: t0 + 70,
      acceptanceTick: null,
      movementStartTick: null,
      arrivalTick: null,
      outcomeTick: t0 + 110,
      accepted: false,
      alreadyInPlace: false,
      missedOpportunity: false,
      rawReward: 0.6,
      teamRewardPoolId: null,
      teamRewardMagnitude: 0,
      rejectionReason: 'Order refused: unit pinned in melee',
    },
    // 7. Missed opportunity -> excluded from action credit
    {
      recordId: `${seed}-missed-1`,
      seed,
      side: 0,
      slot: 0,
      unitId: 'u-north-7',
      actionId: 'intercept_convoy',
      optionCount: 2,
      instructionTick: t0 + 80,
      acceptanceTick: null,
      movementStartTick: null,
      arrivalTick: null,
      outcomeTick: t0 + 130,
      accepted: false,
      alreadyInPlace: false,
      missedOpportunity: true,
      rawReward: 0.9,
      teamRewardPoolId: null,
      teamRewardMagnitude: 0,
    },
  ];
}

/** Build a compact, reproducible training dataset containing ONLY strictly-audited voluntary examples. */
export function buildTrainingDatasetSample(seeds: readonly number[]): TrainingDatasetSample {
  for (const s of seeds) assertSeedInRange(s, 'dev');
  const allRecords = seeds.flatMap((s) => generateSeededLifecycleEpisode(s));
  const audit = auditCreditAssignment(allRecords, 'strict');
  const byId = new Map(allRecords.map((r) => [r.recordId, r]));

  const samples: TrainingSample[] = [];
  for (const e of audit.entries) {
    if (!e.eligibleForTraining || e.category !== 'voluntary') continue;
    const rec = byId.get(e.recordId)!;
    samples.push({
      sampleId: e.recordId,
      seed: e.seed,
      side: e.side,
      slot: e.slot,
      unitId: e.unitId,
      actionId: e.actionId,
      instructionTick: rec.instructionTick,
      acceptanceTick: rec.acceptanceTick!,
      movementStartTick: rec.movementStartTick ?? rec.acceptanceTick!,
      outcomeTick: rec.outcomeTick,
      optionCount: rec.optionCount,
      targetReward: e.creditedReward,
      teamRewardShare: e.teamRewardShare,
      causalChainValid: true,
      category: 'voluntary',
    });
  }

  return {
    version: 'd53-v1',
    seedPartition: 'dev',
    seedRange: [SEED_MIN, DEV_SEED_MAX],
    seeds: [...seeds],
    totalInputRecords: allRecords.length,
    includedVoluntaryCount: samples.length,
    excludedCounts: {
      forced: audit.blockedCounts.forcedOption,
      rejected: audit.blockedCounts.orderRejected,
      missed: audit.blockedCounts.missedOpportunity,
      earlyEvent: audit.blockedCounts.earlyEvent,
      alreadyInPlace: audit.blockedCounts.alreadyInPlace,
    },
    samples,
  };
}

/** Four canonical replayable failure cases proving each D53 safeguard catches its defect. */
export function buildReplayableFailureCases(): ReplayableFailureCase[] {
  return [
    {
      caseId: 'early_event_credit',
      seed: 121_000_101,
      description: 'Outcome fires 12 ticks before the order instruction and 18 ticks before movement starts.',
      records: [
        {
          recordId: 'fail-early-121000101',
          seed: 121_000_101,
          side: 0,
          slot: 0,
          unitId: 'u-early',
          actionId: 'press_hill',
          optionCount: 3,
          instructionTick: 120,
          acceptanceTick: 124,
          movementStartTick: 126,
          arrivalTick: null,
          outcomeTick: 108,
          accepted: true,
          alreadyInPlace: false,
          missedOpportunity: false,
          rawReward: 0.8,
          teamRewardPoolId: null,
          teamRewardMagnitude: 0,
        },
      ],
      expectedStrictCredit: 0,
      expectedLegacyCredit: 0.8,
      expectedLeakage: 0.8,
    },
    {
      caseId: 'already_in_place_credit',
      seed: 121_000_102,
      description: 'Unit was already holding the objective before the instruction was issued.',
      records: [
        {
          recordId: 'fail-inplace-121000102',
          seed: 121_000_102,
          side: 0,
          slot: 1,
          unitId: 'u-parked',
          actionId: 'hold_bridge',
          optionCount: 2,
          instructionTick: 60,
          acceptanceTick: 62,
          movementStartTick: null,
          arrivalTick: 60,
          outcomeTick: 95,
          accepted: true,
          alreadyInPlace: true,
          missedOpportunity: false,
          rawReward: 0.5,
          teamRewardPoolId: 'pool-bridge-102',
          teamRewardMagnitude: 1.0,
        },
      ],
      expectedStrictCredit: 0,
      expectedLegacyCredit: 1.5,
      expectedLeakage: 1.5,
    },
    {
      caseId: 'duplicated_team_reward',
      seed: 121_000_103,
      description: 'Three voluntary movers share one 1.2 team capture pool; legacy pays 3.6 instead of 1.2.',
      records: [0, 1, 2].map((i) => ({
        recordId: `fail-teamdup-121000103-${i}`,
        seed: 121_000_103,
        side: 0 as const,
        slot: i,
        unitId: `u-mover-${i}`,
        actionId: 'capture_town',
        optionCount: 3,
        instructionTick: 40 + i,
        acceptanceTick: 44 + i,
        movementStartTick: 47 + i,
        arrivalTick: 80 + i,
        outcomeTick: 90,
        accepted: true,
        alreadyInPlace: false,
        missedOpportunity: false,
        rawReward: 0.2,
        teamRewardPoolId: 'pool-town-103',
        teamRewardMagnitude: 1.2,
      })),
      expectedStrictCredit: 1.8, // 3 * 0.2 + 1.2 shared pool
      expectedLegacyCredit: 4.2, // 3 * 0.2 + 3 * 1.2 duplicated pool
      expectedLeakage: 2.4,
    },
    {
      caseId: 'memory_state_reset',
      seed: 121_000_104,
      description: 'Checkpoint loader must reject out-of-range hidden state and stale model fingerprints.',
      memoryExpectation: {
        expectedCorruptedRejected: true,
        expectedStaleFingerprintRejected: true,
      },
    },
  ];
}
