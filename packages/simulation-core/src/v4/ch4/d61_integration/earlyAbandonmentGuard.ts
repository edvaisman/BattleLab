/**
 * Neon #164 Delivery 61 — Combined Early-Abandonment & Post-Abandonment Guard.
 *
 * Wires D60's `guardPostAbandonment()` together with D46's
 * `verifyPhysicalReplacement()` so neither relief handovers nor deputy sector
 * loans can prematurely abandon a defended post.
 */
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { assign } from '../../../v3/assignment.js';
import { note } from '../../../v3/fieldState.js';
import type { MissionState } from '../../../v3/state.js';
import { verifyPhysicalReplacement } from '../../reliefChoice/handover.js';
import type { HandoverVerification } from '../../reliefChoice/types.js';
import { loanSubformationToSector } from '../../s3/deputies/engine.js';
import type { V4DeputiesState } from '../../s3/deputies/types.js';
import {
  guardPostAbandonment,
  type PostAbandonmentGuardResult,
} from '../d60_break_repair/repairs.js';

export interface DeputiesLoanGuardContext {
  deputiesState: V4DeputiesState;
  fromCommanderId: string;
  subformationId: string;
}

export interface CombinedHandoverGuardResult {
  allowed: boolean;
  revertedPrematureHandover: boolean;
  physicalCheck: HandoverVerification;
  postGuard: PostAbandonmentGuardResult | null;
  reason: string;
}

/**
 * Verifies both D46 physical replacement readiness and (optionally) D60 sector
 * post-abandonment safety before permitting an incumbent formation to release
 * its post. If the engine flipped `incField.handedOver` mid-step without
 * verified replacement, reverts `handedOver = false` and retains the incumbent.
 */
export function verifyAndGuardReliefHandover(
  sim: BattleSimulation,
  state: MissionState,
  incumbentIndex: number,
  responderIndex: number,
  deputiesContext?: DeputiesLoanGuardContext,
): CombinedHandoverGuardResult {
  const physicalCheck = verifyPhysicalReplacement(sim, state, incumbentIndex, responderIndex);
  const postGuard = deputiesContext
    ? guardPostAbandonment(
        deputiesContext.deputiesState,
        deputiesContext.fromCommanderId,
        deputiesContext.subformationId,
      )
    : null;

  const incGroup = state.groups[incumbentIndex];
  const incField = incGroup?.field;
  const postBlocked = postGuard !== null && !postGuard.allowed;

  if (!physicalCheck.verified || postBlocked) {
    let reverted = false;
    if (incField && incField.handedOver) {
      incField.handedOver = false;
      reverted = true;
      const inc = sim.formations[incumbentIndex];
      if (inc && inc.aliveCount > 0 && !inc.isRouting && incField.inside > 0) {
        const zone = state.score.zones[incGroup.post];
        assign(sim, state, inc, {
          task: 'secure',
          partner: responderIndex,
          tick: sim.tick,
          reason: postBlocked
            ? `D61 combined guard blocked loan abandonment (${postGuard.code})`
            : `D61 combined guard blocked premature handover (${physicalCheck.reason})`,
          x: zone?.x ?? inc.centroidX,
          z: zone?.z ?? inc.centroidZ,
        });
        note(
          state,
          sim.tick,
          incumbentIndex,
          'revision',
          postBlocked ? `Blocked post abandonment (${postGuard.code})` : `Blocked premature handover (${physicalCheck.reason})`,
          undefined,
          responderIndex,
        );
      }
    }
    return {
      allowed: false,
      revertedPrematureHandover: reverted,
      physicalCheck,
      postGuard,
      reason: postBlocked
        ? postGuard.reason
        : `Physical replacement not verified (${physicalCheck.reason})`,
    };
  }

  return {
    allowed: true,
    revertedPrematureHandover: false,
    physicalCheck,
    postGuard,
    reason: 'Physical replacement verified and post-abandonment guard passed.',
  };
}

export type GuardedLoanResult =
  | {
      ok: true;
      guard: PostAbandonmentGuardResult;
    }
  | {
      ok: false;
      guard: PostAbandonmentGuardResult;
      reason: string;
    };

/**
 * Guarded wrapper around `loanSubformationToSector()` that checks D60's
 * `guardPostAbandonment()` before mutating deputy state.
 */
export function guardedLoanSubformation(
  sim: BattleSimulation,
  depState: V4DeputiesState,
  args: Parameters<typeof loanSubformationToSector>[2],
): GuardedLoanResult {
  const guard = guardPostAbandonment(depState, args.fromCommanderId, args.subformationId);
  if (!guard.allowed) {
    return {
      ok: false,
      guard,
      reason: guard.reason,
    };
  }
  loanSubformationToSector(sim, depState, args);
  return {
    ok: true,
    guard,
  };
}
