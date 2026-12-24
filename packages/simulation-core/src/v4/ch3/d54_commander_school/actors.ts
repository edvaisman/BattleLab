/**
 * Neon #164 Delivery 54 — Commander & General Actors.
 *
 * Includes:
 *   - Feature extraction (fixed 22-dim vector)
 *   - Deterministic rule-based Commander (standard 6 choices vs richer 10 choices)
 *   - Expert demonstration oracle (for imitation phase)
 *   - Learnable Linear-Softmax policy with exact SHA-256 checkpointing
 *   - Role-specific (4 separate heads) vs Shared (1 pooled head) Commander actors
 *   - Rule-based and Learnable General actors (for both freeze protocols)
 *
 * Zero process.env flags.
 */

import { simulateActionContinuation } from './environment.js';
import { sha256Hex } from './rng.js';
import {
  COMMANDER_ROLES,
  GENERAL_ACTIONS,
  getActionsForMode,
  type ActionSpaceMode,
  type CommanderAction,
  type CommanderCheckpoint,
  type CommanderRole,
  type CommanderSituation,
  type GeneralAction,
  type GeneralCheckpoint,
  type GeneralProfile,
  type LinearPolicyCheckpoint,
} from './types.js';

export const SITUATION_FEATURE_DIM = 26;

export function extractSituationFeatures(s: CommanderSituation): number[] {
  return [
    1.0, // bias term
    s.threatFront,
    s.threatFlank,
    s.friendlyStrength,
    s.ammoRatio,
    s.staminaRatio,
    s.moraleRatio,
    s.fogOpacity,
    s.routeBlocked,
    s.timeRemainingRatio,
    s.reliefAvailable,
    s.preventableLossRisk,
    s.deadlinePressure,
    s.officerAlive ? 1.0 : 0.0,
    s.supplyLineExposed,
    // Observable tactical ratios (NO hidden ground-truth flags leaked directly)
    s.friendlyStrength - s.threatFront,
    s.threatFront * (1 - s.ammoRatio),
    s.routeBlocked * s.deadlinePressure,
    // Observable non-linear pressure interactions (fair across all learned policies)
    (1 - s.friendlyStrength) * s.threatFront,
    (1 - s.staminaRatio) * s.reliefAvailable,
    (1 - s.threatFlank) * (1 - s.fogOpacity),
    s.supplyLineExposed * (1 - s.ammoRatio),
    // Role one-hot (4 dims)
    s.role === 'vanguard' ? 1.0 : 0.0,
    s.role === 'flank_guard' ? 1.0 : 0.0,
    s.role === 'reserve' ? 1.0 : 0.0,
    s.role === 'escort' ? 1.0 : 0.0,
  ];
}

export function softmax(logits: readonly number[]): number[] {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const exps: number[] = new Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - maxVal);
    exps[i] = e;
    sum += e;
  }
  const inv = sum > 0 ? 1 / sum : 1 / logits.length;
  for (let i = 0; i < exps.length; i++) {
    exps[i] *= inv;
  }
  return exps;
}

/**
 * Baseline deterministic rule-based commander (NO learning).
 * Intentionally imperfect on subtle interactions (e.g. conservative thresholds),
 * while properly leveraging the richer action space when `actionSpace === 'richer'`.
 */
export function selectRuleCommanderAction(
  s: CommanderSituation,
  actionSpace: ActionSpaceMode
): CommanderAction {
  if (actionSpace === 'richer') {
    // Richer non-learned heuristics can express nuanced tactical options
    if (s.routeBlocked > 0.56 && s.threatFront > 0.58) {
      return 'staggered_echelon_delay';
    }
    if (s.fogOpacity > 0.52 && s.threatFront < 0.72 && s.friendlyStrength > 0.42) {
      return 'counter_probe_under_fog';
    }
    if (s.threatFlank > 0.60 && s.reliefAvailable > 0.36) {
      return 'cross_sector_loan_request';
    }
    if (s.deadlinePressure > 0.58 && s.friendlyStrength < 0.58 && s.friendlyStrength > 0.34) {
      return 'partial_commit_and_report';
    }
  }

  // Standard 6-choice rule doctrine
  if (s.friendlyStrength < 0.36 && s.threatFront > 0.74) {
    return 'refuse_with_cause';
  }
  if (!s.officerAlive && s.threatFront > 0.68) {
    return 'withdraw_to_preserve';
  }
  if (s.staminaRatio < 0.36 && s.reliefAvailable > 0.45 && s.threatFront > 0.52) {
    return 'request_relief';
  }
  if (s.threatFlank < 0.40 && s.fogOpacity < 0.55 && s.friendlyStrength > 0.56 && s.staminaRatio > 0.44) {
    return 'local_initiative_flank';
  }
  if (s.threatFront > 0.64 && s.friendlyStrength < 0.60) {
    return 'hold_defensive';
  }
  return 'execute_as_ordered';
}

/**
 * Expert teacher that selects the highest-scoring continuation under a methodical General.
 * Used ONLY for demonstration generation on the dev partition.
 */
export function selectExpertDemonstration(
  s: CommanderSituation,
  actionSpace: ActionSpaceMode
): { action: CommanderAction; rationale: string } {
  const actions = getActionsForMode(actionSpace);
  const generalAction = selectRuleGeneralAction(s, 'methodical');
  let bestAction: CommanderAction = actions[0];
  let bestReward = -Infinity;
  let bestRationale = '';
  for (const a of actions) {
    const out = simulateActionContinuation(s, a, generalAction, 'rules');
    if (out.reward > bestReward) {
      bestReward = out.reward;
      bestAction = a;
      bestRationale = out.rationale;
    }
  }
  return { action: bestAction, rationale: bestRationale };
}

/**
 * Rule-based General policy used both as the frozen baseline (Protocol A)
 * and as opponent profiles (`methodical`, `aggressive`, `cautious`, `deceptive`).
 */
export function selectRuleGeneralAction(
  s: CommanderSituation,
  profile: GeneralProfile
): GeneralAction {
  switch (profile) {
    case 'aggressive':
      if (s.orderInfeasible && s.friendlyStrength < 0.30) return 'accept_refusal_reassign';
      if (s.timeRemainingRatio < 0.45) return 'tighten_deadline';
      return 'confirm_order';
    case 'cautious':
      if (s.orderInfeasible) return 'accept_refusal_reassign';
      if (s.reliefNeeded || s.staminaRatio < 0.45) return 'grant_relief';
      return 'confirm_order';
    case 'deceptive':
      if (s.orderInfeasible) return 'accept_refusal_reassign';
      if (s.initiativeWindowOpen || s.fogOpacity > 0.50) return 'authorize_initiative';
      if (s.reliefNeeded) return 'grant_relief';
      return 'confirm_order';
    case 'methodical':
    default:
      if (s.orderInfeasible) return 'accept_refusal_reassign';
      if (s.reliefNeeded && s.reliefAvailable > 0.35) return 'grant_relief';
      if (s.initiativeWindowOpen) return 'authorize_initiative';
      if (s.friendlyStrength > 0.62 && s.threatFront < 0.52) return 'tighten_deadline';
      return 'confirm_order';
  }
}

export class LinearSoftmaxPolicy {
  public readonly label: string;
  public readonly inputDim: number;
  public readonly actionCount: number;
  public readonly actionSpace: ActionSpaceMode;
  public weights: number[][];
  public biases: number[];

  constructor(
    label: string,
    inputDim: number,
    actionCount: number,
    actionSpace: ActionSpaceMode,
    weights?: number[][],
    biases?: number[]
  ) {
    this.label = label;
    this.inputDim = inputDim;
    this.actionCount = actionCount;
    this.actionSpace = actionSpace;
    this.weights =
      weights ??
      Array.from({ length: actionCount }, () => new Array<number>(inputDim).fill(0));
    this.biases = biases ?? new Array<number>(actionCount).fill(0);
  }

  forwardProbs(features: readonly number[]): number[] {
    const logits: number[] = new Array(this.actionCount);
    for (let a = 0; a < this.actionCount; a++) {
      let z = this.biases[a];
      const w = this.weights[a];
      for (let j = 0; j < this.inputDim; j++) {
        z += w[j] * features[j];
      }
      logits[a] = z;
    }
    return softmax(logits);
  }

  selectActionIndex(features: readonly number[]): number {
    const probs = this.forwardProbs(features);
    let bestIdx = 0;
    let bestP = probs[0];
    for (let i = 1; i < probs.length; i++) {
      if (probs[i] > bestP) {
        bestP = probs[i];
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /**
   * Applies one cross-entropy SGD step with L2 weight decay.
   * Returns negative log-likelihood loss before the update.
   */
  applyCrossEntropyStep(
    features: readonly number[],
    targetActionIdx: number,
    lr: number,
    sampleWeight = 1.0,
    l2 = 1e-4
  ): number {
    const probs = this.forwardProbs(features);
    const pTarget = Math.max(1e-8, probs[targetActionIdx]);
    const loss = -Math.log(pTarget) * sampleWeight;
    const effLr = lr * sampleWeight;

    for (let a = 0; a < this.actionCount; a++) {
      const grad = probs[a] - (a === targetActionIdx ? 1.0 : 0.0);
      this.biases[a] -= effLr * grad;
      const w = this.weights[a];
      for (let j = 0; j < this.inputDim; j++) {
        w[j] -= effLr * (grad * features[j] + l2 * w[j]);
      }
    }
    return loss;
  }

  clone(newLabel?: string): LinearSoftmaxPolicy {
    return new LinearSoftmaxPolicy(
      newLabel ?? this.label,
      this.inputDim,
      this.actionCount,
      this.actionSpace,
      this.weights.map((row) => row.slice()),
      this.biases.slice()
    );
  }

  toCheckpoint(): LinearPolicyCheckpoint {
    const canonical = JSON.stringify({
      label: this.label,
      inputDim: this.inputDim,
      actionCount: this.actionCount,
      actionSpace: this.actionSpace,
      weights: this.weights.map((r) => r.map((v) => Math.round(v * 1e6) / 1e6)),
      biases: this.biases.map((v) => Math.round(v * 1e6) / 1e6),
    });
    return {
      label: this.label,
      inputDim: this.inputDim,
      actionCount: this.actionCount,
      actionSpace: this.actionSpace,
      weights: this.weights.map((row) => row.slice()),
      biases: this.biases.slice(),
      sha256: sha256Hex(canonical),
    };
  }

  static fromCheckpoint(cp: LinearPolicyCheckpoint): LinearSoftmaxPolicy {
    return new LinearSoftmaxPolicy(
      cp.label,
      cp.inputDim,
      cp.actionCount,
      cp.actionSpace,
      cp.weights.map((row) => row.slice()),
      cp.biases.slice()
    );
  }
}

export class CommanderActor {
  public readonly architecture: 'role_specific' | 'shared';
  public readonly actionSpace: ActionSpaceMode;
  public readonly label: string;
  private readonly heads: Record<string, LinearSoftmaxPolicy>;

  constructor(
    architecture: 'role_specific' | 'shared',
    actionSpace: ActionSpaceMode,
    label: string,
    heads?: Record<string, LinearSoftmaxPolicy>
  ) {
    this.architecture = architecture;
    this.actionSpace = actionSpace;
    this.label = label;
    const actionCount = getActionsForMode(actionSpace).length;

    if (heads) {
      this.heads = heads;
    } else if (architecture === 'shared') {
      this.heads = {
        shared: new LinearSoftmaxPolicy(`${label}:shared`, SITUATION_FEATURE_DIM, actionCount, actionSpace),
      };
    } else {
      this.heads = {};
      for (const role of COMMANDER_ROLES) {
        this.heads[role] = new LinearSoftmaxPolicy(
          `${label}:${role}`,
          SITUATION_FEATURE_DIM,
          actionCount,
          actionSpace
        );
      }
    }
  }

  getHead(role: CommanderRole): LinearSoftmaxPolicy {
    return this.architecture === 'shared' ? this.heads.shared : this.heads[role];
  }

  selectAction(s: CommanderSituation): CommanderAction {
    const actions = getActionsForMode(this.actionSpace);
    const features = extractSituationFeatures(s);
    const idx = this.getHead(s.role).selectActionIndex(features);
    return actions[idx];
  }

  updateFromTarget(
    s: CommanderSituation,
    targetAction: CommanderAction,
    lr: number,
    sampleWeight = 1.0
  ): number {
    const actions = getActionsForMode(this.actionSpace);
    const idx = actions.indexOf(targetAction);
    if (idx < 0) return 0;
    const features = extractSituationFeatures(s);
    return this.getHead(s.role).applyCrossEntropyStep(features, idx, lr, sampleWeight);
  }

  clone(newLabel?: string): CommanderActor {
    const copiedHeads: Record<string, LinearSoftmaxPolicy> = {};
    for (const key of Object.keys(this.heads)) {
      copiedHeads[key] = this.heads[key].clone();
    }
    return new CommanderActor(
      this.architecture,
      this.actionSpace,
      newLabel ?? this.label,
      copiedHeads
    );
  }

  toCheckpoint(): CommanderCheckpoint {
    const headsCp: Record<string, LinearPolicyCheckpoint> = {};
    for (const key of Object.keys(this.heads).sort()) {
      headsCp[key] = this.heads[key].toCheckpoint();
    }
    const sha256 = sha256Hex(
      JSON.stringify({
        architecture: this.architecture,
        actionSpace: this.actionSpace,
        heads: Object.keys(headsCp).map((k) => [k, headsCp[k].sha256]),
      })
    );
    return {
      architecture: this.architecture,
      actionSpace: this.actionSpace,
      label: this.label,
      heads: headsCp,
      sha256,
    };
  }

  checksum(): string {
    return this.toCheckpoint().sha256;
  }
}

export class GeneralActor {
  public readonly mode: 'rules' | 'learned';
  public readonly label: string;
  public readonly profile: GeneralProfile;
  private readonly policy: LinearSoftmaxPolicy | null;

  constructor(
    mode: 'rules' | 'learned',
    label: string,
    profile: GeneralProfile = 'methodical',
    policy?: LinearSoftmaxPolicy | null
  ) {
    this.mode = mode;
    this.label = label;
    this.profile = profile;
    if (mode === 'learned') {
      this.policy =
        policy ??
        new LinearSoftmaxPolicy(`${label}:general`, SITUATION_FEATURE_DIM, GENERAL_ACTIONS.length, 'standard');
    } else {
      this.policy = null;
    }
  }

  selectAction(s: CommanderSituation): GeneralAction {
    if (this.mode === 'rules' || !this.policy) {
      return selectRuleGeneralAction(s, this.profile);
    }
    const features = extractSituationFeatures(s);
    const idx = this.policy.selectActionIndex(features);
    return GENERAL_ACTIONS[idx];
  }

  updateFromTarget(
    s: CommanderSituation,
    targetAction: GeneralAction,
    lr: number,
    sampleWeight = 1.0
  ): number {
    if (!this.policy) return 0;
    const idx = GENERAL_ACTIONS.indexOf(targetAction);
    if (idx < 0) return 0;
    const features = extractSituationFeatures(s);
    return this.policy.applyCrossEntropyStep(features, idx, lr, sampleWeight);
  }

  toCheckpoint(): GeneralCheckpoint {
    const policyCp = this.policy ? this.policy.toCheckpoint() : null;
    const sha256 = sha256Hex(
      JSON.stringify({
        mode: this.mode,
        label: this.label,
        profile: this.profile,
        policySha256: policyCp?.sha256 ?? null,
      })
    );
    return {
      mode: this.mode,
      label: this.label,
      profile: this.profile,
      policy: policyCp,
      sha256,
    };
  }

  checksum(): string {
    return this.toCheckpoint().sha256;
  }
}
