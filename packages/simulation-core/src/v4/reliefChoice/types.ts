import type { Profile } from '@battlelab/scenario-schema';

/** Candidate decision for relieving an incumbent guard at a post. */
export type ReliefActionKind = 'dispatch' | 'keep_plan' | 'ask_support';

/** Explicit factor breakdown explaining why a relief option was scored the way it was. */
export interface ReliefFactorBreakdown {
  /** Bonus/penalty based on whether candidate already has physical feet inside the post. */
  alreadyInsideScore: number;
  /** Penalty if dispatching this candidate leaves its own post/line dangerously uncovered. */
  gapPenalty: number;
  /** Penalty scaled by estimated travel ticks relative to the remaining arrival window. */
  travelTimePenalty: number;
  /** Score reflecting candidate stamina/stress vs. incumbent fatigue relief gain. */
  fatigueScore: number;
  /** Penalty proportional to candidate casualties already suffered. */
  lossesPenalty: number;
  /** Preservation penalty for units that must survive for later phases / tomorrow. */
  survivalPenalty: number;
  /** Tactical suitability bonus (e.g., fresh spear block relieving a spear block vs. riders). */
  roleFitScore: number;
}

export interface ReliefCandidate {
  kind: ReliefActionKind;
  /** Group index for 'dispatch', or -1 for 'keep_plan' / 'ask_support'. */
  groupIndex: number;
  groupId: string;
  role: Profile['role'] | 'none';
  riding: boolean;
  ranged: boolean;
  /** Physical feet inside the incumbent's target post zone. */
  feetInsideTargetPost: number;
  /** Fraction of candidate's living soldiers already inside the target post zone. */
  insideRatio: number;
  /** Whether moving this unit would vacate its own post below quorum or leave a contested gap. */
  wouldLeaveGap: boolean;
  /** Estimated travel ticks to reach the incumbent's relief position. */
  travelTicks: number;
  /** Candidate average stamina [0, 1]. */
  stamina: number;
  /** Candidate stress [0, 1]. */
  stress: number;
  /** Candidate casualty ratio [0, 1] = (initial - alive) / initial. */
  casualtyRatio: number;
  /** Living soldier count. */
  aliveCount: number;
  /** Whether candidate is currently held in army reserve. */
  inReserve: boolean;
  /** True if candidate passes physical readiness eligibility. */
  eligible: boolean;
  /** Human-readable disqualification reason when eligible is false. */
  disqualifiedReason?: string;
  factors: ReliefFactorBreakdown;
  totalScore: number;
}

export interface ReliefChoiceContext {
  tick: number;
  armyId: 0 | 1;
  incumbentIndex: number;
  incumbentPost: number;
  /** Remaining ticks in which a relief can arrive before capture/expiry. */
  arrivalWindowTicks: number;
  /** Minimum ratio of alive soldiers preserved to value "what has to survive tomorrow". */
  tomorrowReserveWeight: number;
  /** Whether the incumbent is currently under active enemy pressure. */
  incumbentPressured: boolean;
  /** Active relief threshold override for ablation/control runs. */
  controlNoOp?: boolean;
}

export interface ReliefDecision {
  tick: number;
  armyId: 0 | 1;
  incumbentIndex: number;
  post: number;
  selected: ReliefCandidate;
  candidates: ReliefCandidate[];
  reason: string;
  /** True when controlNoOp was enabled and the selector intentionally changed nothing. */
  isControlNoOp: boolean;
}

export interface HandoverVerification {
  verified: boolean;
  reason: string;
  distToIncumbent: number;
  arrivalSpan: number;
  replacementFeetInside: number;
  requiredFeetInside: number;
  incumbentFeetInside: number;
  replacementReady: boolean;
  /** True when the candidate's bounding span overlapped but physical feet inside did not meet quorum. */
  halfInsideBlocked: boolean;
}

export type TurnBackReason =
  | 'incapacitated'
  | 'routing'
  | 'recalled'
  | 'player_lock'
  | 'pinned_intercepted'
  | 'link_lost';

export interface ReliefRecoveryRecord {
  tick: number;
  armyId: 0 | 1;
  post: number;
  incumbentIndex: number;
  failedResponderIndex: number;
  reason: TurnBackReason;
  /** Original guard retained the post or a fallback responder was assigned. */
  action: 'incumbent_retained' | 'fallback_assigned';
  fallbackIndex: number;
  incumbentFeetInside: number;
}

export interface ReliefPolicyOptions {
  /** Minimum incumbent fatigue threshold (stamina below this triggers evaluation). Default 0.42. */
  incumbentFatigueThreshold?: number;
  /** Minimum incumbent casualty ratio to trigger relief evaluation. Default 0.35. */
  incumbentLossThreshold?: number;
  /** Minimum incumbent stress to trigger relief evaluation. Default 0.24. */
  incumbentStressThreshold?: number;
  /** Weight for preserving high-value / depleted units for tomorrow. Default 1.0. */
  tomorrowReserveWeight?: number;
  /** Control mode: evaluate and log candidates, but apply zero order changes. */
  controlNoOp?: boolean;
  /**
   * D61 opt-in guard: when a native engine relief handover flips `handedOver`
   * mid-step before `verifyPhysicalReplacement()` passes, revert `handedOver`
   * to `false` and retain the incumbent at its post instead of allowing an
   * early abandonment. Default `false` preserves D46/V3 behavior.
   */
  guardEarlyAbandonment?: boolean;
}

export interface EqualTimeSnapshot {
  tick: number;
  army0Alive: number;
  army1Alive: number;
  army0Stamina: number;
  army1Stamina: number;
  army0ZoneFeet: number;
  army1ZoneFeet: number;
  army0HeldTicks: number;
  army1HeldTicks: number;
  leader: -1 | 0 | 1;
  completedHandovers: number;
  blockedHalfInside: number;
  earlyAbandonments: number;
  turnBackRecoveries: number;
  digest: string;
}

export interface ReliefEvaluationMetrics {
  decisionsEvaluated: number;
  dispatchesIssued: number;
  keepPlanChosen: number;
  askSupportChosen: number;
  completedHandovers: number;
  blockedHalfInside: number;
  earlyAbandonments: number;
  turnBackRecoveries: number;
  fallbackAssignments: number;
  /** Count of dispatches by responder type. */
  dispatchedByRole: Record<string, number>;
  /** Total gap-leaving dispatches avoided by selector scoring. */
  gapsAvoided: number;
  /** Total tomorrow-preservation vetoes/penalties applied. */
  tomorrowPreservations: number;
}
