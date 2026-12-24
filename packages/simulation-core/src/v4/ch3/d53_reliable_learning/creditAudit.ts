/**
 * Causal credit assignment auditor for Neon #164 Delivery 53 ("Reliable learning").
 *
 * Audits: instruction -> acceptance -> movement -> outcome
 * Prevents:
 *  - credit for earlier events (outcome before instruction/acceptance/movement)
 *  - credit for units already in place prior to instruction
 *  - duplicated team rewards across multiple units sharing one pool
 * Separates:
 *  - voluntary decisions, forced options, rejected orders, missed chances
 * Includes a deliberate legacy timing-bug control to quantify credit leakage.
 */

import type {
  CategoryCounts,
  CreditAuditEntry,
  CreditAuditMode,
  CreditAuditSummary,
  CreditBlockReason,
  DecisionCategory,
  OrderLifecycleRecord,
  TimingControlComparison,
} from './types.js';

const round6 = (x: number): number => {
  const r = Math.round(x * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};

/** Strictly classify every record into one of the four mutually exclusive buckets. */
export function classifyDecision(record: OrderLifecycleRecord): DecisionCategory {
  if (record.missedOpportunity) return 'missed';
  if (!record.accepted || record.acceptanceTick === null) return 'rejected';
  if (record.optionCount <= 1) return 'forced';
  return 'voluntary';
}

/** Validate the instruction -> acceptance -> movement -> outcome causal chain. */
function checkCausalTiming(record: OrderLifecycleRecord): {
  valid: boolean;
  reason: CreditBlockReason | null;
  marginTicks: number | null;
} {
  if (record.outcomeTick < record.instructionTick) {
    return {
      valid: false,
      reason: 'early_event_before_instruction',
      marginTicks: record.outcomeTick - record.instructionTick,
    };
  }
  if (record.acceptanceTick === null) {
    return { valid: false, reason: 'order_rejected', marginTicks: null };
  }
  if (record.acceptanceTick < record.instructionTick) {
    return {
      valid: false,
      reason: 'early_event_before_instruction',
      marginTicks: record.acceptanceTick - record.instructionTick,
    };
  }
  if (record.outcomeTick < record.acceptanceTick) {
    return {
      valid: false,
      reason: 'early_event_before_acceptance',
      marginTicks: record.outcomeTick - record.acceptanceTick,
    };
  }
  if (record.movementStartTick !== null && record.outcomeTick < record.movementStartTick) {
    return {
      valid: false,
      reason: 'early_event_before_movement',
      marginTicks: record.outcomeTick - record.movementStartTick,
    };
  }
  const anchor = record.movementStartTick ?? record.acceptanceTick;
  return {
    valid: true,
    reason: null,
    marginTicks: record.outcomeTick - anchor,
  };
}

/**
 * Audit a batch of order lifecycle records under either:
 *  - 'strict': enforces all causal timing, already-in-place, category, and team-pool guards.
 *  - 'legacy_timing_bug': deliberate control restoring the old timing/duplication errors.
 */
export function auditCreditAssignment(
  records: readonly OrderLifecycleRecord[],
  mode: CreditAuditMode = 'strict',
): CreditAuditSummary {
  const categories: CategoryCounts = {
    voluntary: 0,
    forced: 0,
    rejected: 0,
    missed: 0,
  };
  const blockedCounts = {
    earlyEvent: 0,
    alreadyInPlace: 0,
    duplicateTeamRewardDeduped: 0,
    forcedOption: 0,
    orderRejected: 0,
    missedOpportunity: 0,
  };

  // Pre-compute eligible voluntary unit counts per team reward pool for strict splitting.
  const poolEligibleCounts = new Map<string, number>();
  const poolMagnitudes = new Map<string, number>();
  for (const r of records) {
    if (r.teamRewardPoolId) {
      if (!poolMagnitudes.has(r.teamRewardPoolId)) {
        poolMagnitudes.set(r.teamRewardPoolId, r.teamRewardMagnitude);
      }
      const cat = classifyDecision(r);
      const timing = checkCausalTiming(r);
      if (cat === 'voluntary' && timing.valid && !r.alreadyInPlace) {
        poolEligibleCounts.set(
          r.teamRewardPoolId,
          (poolEligibleCounts.get(r.teamRewardPoolId) ?? 0) + 1,
        );
      }
    }
  }

  const seenTeamPoolsStrict = new Map<string, number>();
  const entries: CreditAuditEntry[] = [];
  let totalRawReward = 0;
  let totalCreditedReward = 0;
  let totalTeamRewardAssigned = 0;

  for (const r of records) {
    const category = classifyDecision(r);
    categories[category]++;
    totalRawReward += r.rawReward + (r.teamRewardPoolId ? r.teamRewardMagnitude : 0);

    const blockedReasons: CreditBlockReason[] = [];
    const timing = checkCausalTiming(r);

    if (mode === 'strict') {
      if (category === 'missed') {
        blockedReasons.push('missed_opportunity');
        blockedCounts.missedOpportunity++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: false,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      if (category === 'rejected') {
        blockedReasons.push('order_rejected');
        blockedCounts.orderRejected++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: false,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      if (category === 'forced') {
        blockedReasons.push('forced_option');
        blockedCounts.forcedOption++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: timing.valid,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      // Voluntary decision: apply strict causal timing & already-in-place guards
      if (!timing.valid && timing.reason) {
        blockedReasons.push(timing.reason);
        blockedCounts.earlyEvent++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: false,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      if (r.alreadyInPlace) {
        blockedReasons.push('already_in_place');
        blockedCounts.alreadyInPlace++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: true,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      // Deduplicate / evenly split team reward across eligible voluntary movers.
      let teamShare = 0;
      if (r.teamRewardPoolId) {
        const eligible = poolEligibleCounts.get(r.teamRewardPoolId) ?? 1;
        const alreadySeen = seenTeamPoolsStrict.get(r.teamRewardPoolId) ?? 0;
        teamShare = round6(r.teamRewardMagnitude / eligible);
        if (alreadySeen >= 1) {
          blockedReasons.push('duplicate_team_reward_deduped');
          blockedCounts.duplicateTeamRewardDeduped++;
        }
        seenTeamPoolsStrict.set(r.teamRewardPoolId, alreadySeen + 1);
      }

      const credited = round6(r.rawReward + teamShare);
      totalCreditedReward += credited;
      totalTeamRewardAssigned += teamShare;

      entries.push({
        recordId: r.recordId,
        seed: r.seed,
        side: r.side,
        slot: r.slot,
        unitId: r.unitId,
        actionId: r.actionId,
        category,
        eligibleForTraining: true,
        rawReward: round6(r.rawReward),
        creditedReward: credited,
        teamRewardShare: teamShare,
        leakedCredit: 0,
        blockedReasons,
        causalChainValid: true,
        timingMarginTicks: timing.marginTicks,
      });
    } else {
      // DELIBERATE CONTROL: 'legacy_timing_bug' restores the old timing error,
      // already-in-place crediting, and un-deduplicated team reward payouts.
      if (category === 'missed') {
        blockedReasons.push('missed_opportunity');
        blockedCounts.missedOpportunity++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: false,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }
      if (category === 'rejected') {
        blockedReasons.push('order_rejected');
        blockedCounts.orderRejected++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: false,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }
      if (category === 'forced') {
        blockedReasons.push('forced_option');
        blockedCounts.forcedOption++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: timing.valid,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      // Old bug: accepts outcomes up to 60 ticks early, credits already-in-place,
      // and pays full teamRewardMagnitude to every participating unit.
      const legacyAcceptsEarly = !timing.valid && timing.marginTicks !== null && timing.marginTicks >= -60;
      const teamShare = r.teamRewardPoolId ? round6(r.teamRewardMagnitude) : 0;
      const leakedEarly = legacyAcceptsEarly ? round6(r.rawReward + teamShare) : 0;
      const leakedInPlace = !legacyAcceptsEarly && r.alreadyInPlace ? round6(r.rawReward + teamShare) : 0;

      if (!timing.valid && !legacyAcceptsEarly && timing.reason) {
        blockedReasons.push(timing.reason);
        blockedCounts.earlyEvent++;
        entries.push({
          recordId: r.recordId,
          seed: r.seed,
          side: r.side,
          slot: r.slot,
          unitId: r.unitId,
          actionId: r.actionId,
          category,
          eligibleForTraining: false,
          rawReward: round6(r.rawReward),
          creditedReward: 0,
          teamRewardShare: 0,
          leakedCredit: 0,
          blockedReasons,
          causalChainValid: false,
          timingMarginTicks: timing.marginTicks,
        });
        continue;
      }

      const eligible = r.teamRewardPoolId ? (poolEligibleCounts.get(r.teamRewardPoolId) ?? 1) : 1;
      const strictTeamShare = r.teamRewardPoolId ? r.teamRewardMagnitude / eligible : 0;
      const leakedTeamDup =
        !legacyAcceptsEarly && !r.alreadyInPlace && r.teamRewardPoolId
          ? round6(Math.max(0, teamShare - strictTeamShare))
          : 0;

      const credited = round6(r.rawReward + teamShare);
      totalCreditedReward += credited;
      totalTeamRewardAssigned += teamShare;

      entries.push({
        recordId: r.recordId,
        seed: r.seed,
        side: r.side,
        slot: r.slot,
        unitId: r.unitId,
        actionId: r.actionId,
        category,
        eligibleForTraining: true,
        rawReward: round6(r.rawReward),
        creditedReward: credited,
        teamRewardShare: teamShare,
        leakedCredit: round6(leakedEarly + leakedInPlace + leakedTeamDup),
        blockedReasons,
        causalChainValid: timing.valid,
        timingMarginTicks: timing.marginTicks,
      });
    }
  }

  let totalTeamRewardPoolSum = 0;
  for (const mag of poolMagnitudes.values()) totalTeamRewardPoolSum += mag;

  return {
    mode,
    totalRecords: records.length,
    categories,
    trainingEligibleCount: entries.filter((e) => e.eligibleForTraining).length,
    blockedCounts,
    totalRawReward: round6(totalRawReward),
    totalCreditedReward: round6(totalCreditedReward),
    totalTeamRewardPoolSum: round6(totalTeamRewardPoolSum),
    totalTeamRewardAssigned: round6(totalTeamRewardAssigned),
    entries,
  };
}

/**
 * Compare the strict causal auditor against the deliberate legacy timing-bug control
 * and report exact measurable credit leakage by failure mode.
 */
export function compareStrictVsLegacyControl(
  records: readonly OrderLifecycleRecord[],
): TimingControlComparison {
  const strict = auditCreditAssignment(records, 'strict');
  const legacyControl = auditCreditAssignment(records, 'legacy_timing_bug');
  const strictById = new Map(strict.entries.map((e) => [e.recordId, e]));
  const recById = new Map(records.map((r) => [r.recordId, r]));

  let earlyEventLeakedCredit = 0;
  let alreadyInPlaceLeakedCredit = 0;
  let duplicateTeamRewardLeakedCredit = 0;
  let earlyEventLeakCount = 0;
  let alreadyInPlaceLeakCount = 0;
  let duplicateTeamRewardLeakCount = 0;

  for (const leg of legacyControl.entries) {
    const str = strictById.get(leg.recordId)!;
    const rec = recById.get(leg.recordId)!;
    const diff = leg.creditedReward - str.creditedReward;
    if (diff <= 1e-9) continue;

    if (!leg.causalChainValid) {
      earlyEventLeakedCredit += diff;
      earlyEventLeakCount++;
    } else if (rec.alreadyInPlace) {
      alreadyInPlaceLeakedCredit += diff;
      alreadyInPlaceLeakCount++;
    } else if (rec.teamRewardPoolId) {
      duplicateTeamRewardLeakedCredit += diff;
      duplicateTeamRewardLeakCount++;
    }
  }

  const leakedCreditTotal = round6(
    earlyEventLeakedCredit + alreadyInPlaceLeakedCredit + duplicateTeamRewardLeakedCredit,
  );
  const denominator = Math.max(1e-9, strict.totalCreditedReward + leakedCreditTotal);
  const seedCount = new Set(records.map((r) => r.seed)).size;

  return {
    seedCount,
    strict,
    legacyControl,
    leakedCreditTotal,
    earlyEventLeakedCredit: round6(earlyEventLeakedCredit),
    alreadyInPlaceLeakedCredit: round6(alreadyInPlaceLeakedCredit),
    duplicateTeamRewardLeakedCredit: round6(duplicateTeamRewardLeakedCredit),
    leakageRate: round6(leakedCreditTotal / denominator),
    earlyEventLeakCount,
    alreadyInPlaceLeakCount,
    duplicateTeamRewardLeakCount,
    controlRestoredBugConfirmed: leakedCreditTotal > 0,
  };
}
