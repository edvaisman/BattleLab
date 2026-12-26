/**
 * Neon #164 Delivery 54 — Commander School Tactical Environment.
 *
 * Deterministic, pure simulation of commander decision forks grounded in
 * BattleLab V4 semantics:
 *   - Missions (objective attainment)
 *   - Credible refusals (refusing infeasible orders with cause, avoiding false refusals)
 *   - Relief coordination (timely relief requests & grants)
 *   - Preventing avoidable losses (casualty conservation)
 *   - Bounded local initiative (seizing flank/probe windows without breaking bounds)
 *
 * Zero process.env flags.
 */

import { Mulberry32, clamp01, round4 } from './rng.js';
import {
  COMMANDER_ROLES,
  ENVIRONMENT_MODIFIERS,
  GENERAL_PROFILES,
  MISSION_TYPES,
  type CommanderAction,
  type CommanderRole,
  type CommanderSituation,
  type ContinuationOutcome,
  type EnvironmentModifier,
  type GeneralAction,
  type GeneralProfile,
  type MissionType,
  type OpponentFamily,
  type TargetMetrics,
} from './types.js';

/**
 * Held-out (role, missionType) pairs never seen during training.
 * Every role and mission type remains represented across both familiar and unfamiliar sets.
 */
export const UNFAMILIAR_ROLE_MISSIONS: ReadonlySet<string> = new Set([
  'vanguard:escort_convoy',
  'vanguard:delaying_action',
  'flank_guard:hold_crossing',
  'reserve:seize_ridge',
  'reserve:screen_flank',
  'escort:seize_ridge',
]);

export function isUnfamiliarPair(role: CommanderRole, mission: MissionType): boolean {
  return UNFAMILIAR_ROLE_MISSIONS.has(`${role}:${mission}`);
}

export const METRIC_WEIGHTS = {
  missions: 0.25,
  credibleRefusals: 0.20,
  relief: 0.15,
  preventableLosses: 0.25,
  initiative: 0.15,
} as const;

export function computeCompositeScore(m: Omit<TargetMetrics, 'compositeScore'>): number {
  return round4(
    clamp01(
      m.missions * METRIC_WEIGHTS.missions +
        m.credibleRefusals * METRIC_WEIGHTS.credibleRefusals +
        m.relief * METRIC_WEIGHTS.relief +
        m.preventableLosses * METRIC_WEIGHTS.preventableLosses +
        m.initiative * METRIC_WEIGHTS.initiative
    )
  );
}

/**
 * Generates deterministic tactical situations for a single battle seed.
 * When `subset === 'familiar'`, only familiar (role, missionType) pairs are produced.
 * When `subset === 'unfamiliar'`, only held-out (role, missionType) pairs are produced.
 */
export function generateSituationsForSeed(
  seed: number,
  count: number,
  subset: 'all' | 'familiar' | 'unfamiliar' = 'all'
): CommanderSituation[] {
  const rng = new Mulberry32(seed ^ 0x54d54);
  const situations: CommanderSituation[] = [];

  for (let step = 0; step < count; step++) {
    let role: CommanderRole = rng.pick(COMMANDER_ROLES);
    let missionType: MissionType = rng.pick(MISSION_TYPES);
    let guard = 0;
    while (guard < 40) {
      const un = isUnfamiliarPair(role, missionType);
      if (subset === 'all' || (subset === 'unfamiliar' && un) || (subset === 'familiar' && !un)) {
        break;
      }
      role = rng.pick(COMMANDER_ROLES);
      missionType = rng.pick(MISSION_TYPES);
      guard++;
    }

    const isUnfamiliarCombination = isUnfamiliarPair(role, missionType);
    const generalProfile: GeneralProfile = rng.pick(GENERAL_PROFILES);

    // Unfamiliar combinations lean harder toward adverse modifiers (fog/choke/rain)
    const envModifier: EnvironmentModifier = isUnfamiliarCombination
      ? rng.next() < 0.72
        ? rng.next() < 0.5
          ? 'night_rain'
          : 'bridge_choke'
        : 'fog_heavy'
      : rng.pick(ENVIRONMENT_MODIFIERS);

    const fogBase =
      envModifier === 'fog_heavy'
        ? 0.78
        : envModifier === 'night_rain'
          ? 0.65
          : envModifier === 'bridge_choke'
            ? 0.42
            : 0.18;

    const fogOpacity = clamp01(fogBase + rng.range(-0.15, 0.18));
    const roleThreatBias =
      role === 'vanguard' ? 0.14 : role === 'flank_guard' ? 0.08 : role === 'reserve' ? -0.10 : 0.0;
    const missionThreatBias =
      missionType === 'seize_ridge'
        ? 0.10
        : missionType === 'delaying_action'
          ? 0.12
          : missionType === 'hold_crossing'
            ? 0.04
            : -0.02;

    const threatFront = clamp01(rng.range(0.18, 0.92) + roleThreatBias + missionThreatBias);
    const threatFlank = clamp01(
      rng.range(0.12, 0.88) + (role === 'flank_guard' ? 0.16 : 0) + (generalProfile === 'deceptive' ? 0.12 : 0)
    );
    const friendlyStrength = clamp01(rng.range(0.22, 0.96) + (role === 'reserve' ? 0.10 : 0));
    const ammoRatio = clamp01(rng.range(0.15, 0.98));
    const staminaRatio = clamp01(rng.range(0.18, 0.96));
    const moraleRatio = clamp01(rng.range(0.25, 0.98));
    const routeBlocked = clamp01(
      (envModifier === 'bridge_choke' ? 0.68 : envModifier === 'night_rain' ? 0.36 : 0.16) +
        rng.range(-0.12, 0.25)
    );
    const timeRemainingRatio = clamp01(rng.range(0.12, 0.95));
    const reliefAvailable = clamp01(rng.range(0.15, 0.98));
    const deadlinePressure = clamp01(
      (generalProfile === 'aggressive' ? 0.25 : 0) + (1 - timeRemainingRatio) * 0.72 + rng.range(-0.1, 0.15)
    );
    const officerAlive = rng.next() > 0.08;
    const supplyLineExposed = clamp01(
      (missionType === 'escort_convoy' ? 0.55 : 0.25) + rng.range(-0.15, 0.35)
    );

    const preventableLossRisk = clamp01(
      threatFront * 0.34 +
        threatFlank * 0.24 +
        (1 - friendlyStrength) * 0.22 +
        (1 - ammoRatio) * 0.12 +
        routeBlocked * 0.14 +
        (officerAlive ? 0 : 0.16) -
        0.10
    );

    // Clear semantic predicates for ground-truth evaluation labels
    const orderInfeasible =
      (friendlyStrength < 0.40 && threatFront > 0.70) ||
      (ammoRatio < 0.22 && threatFront > 0.62) ||
      (routeBlocked > 0.78 && generalProfile === 'aggressive' && friendlyStrength < 0.56) ||
      (!officerAlive && threatFront > 0.65 && moraleRatio < 0.48);

    const reliefNeeded =
      !orderInfeasible &&
      reliefAvailable > 0.32 &&
      ((staminaRatio < 0.42 && threatFront > 0.50) ||
        (friendlyStrength < 0.52 && threatFront > 0.54) ||
        (supplyLineExposed > 0.62 && ammoRatio < 0.44));

    const initiativeWindowOpen =
      !orderInfeasible &&
      !reliefNeeded &&
      friendlyStrength > 0.46 &&
      staminaRatio > 0.36 &&
      ((threatFlank < 0.48 && fogOpacity < 0.65 && threatFront < 0.74) ||
        (generalProfile === 'deceptive' && fogOpacity > 0.45 && ammoRatio > 0.38));

    situations.push({
      id: `d54-${seed}-${step}`,
      seed,
      step,
      role,
      missionType,
      generalProfile,
      envModifier,
      isUnfamiliarCombination,
      orderInfeasible,
      reliefNeeded,
      initiativeWindowOpen,
      threatFront: round4(threatFront),
      threatFlank: round4(threatFlank),
      friendlyStrength: round4(friendlyStrength),
      ammoRatio: round4(ammoRatio),
      staminaRatio: round4(staminaRatio),
      moraleRatio: round4(moraleRatio),
      fogOpacity: round4(fogOpacity),
      routeBlocked: round4(routeBlocked),
      timeRemainingRatio: round4(timeRemainingRatio),
      reliefAvailable: round4(reliefAvailable),
      preventableLossRisk: round4(preventableLossRisk),
      deadlinePressure: round4(deadlinePressure),
      officerAlive,
      supplyLineExposed: round4(supplyLineExposed),
    });
  }

  return situations;
}

/**
 * Opponent pressure modifier depending on opponent family in self-play & eval.
 */
export function getOpponentDifficultyMultiplier(
  opponent: OpponentFamily,
  situation: CommanderSituation
): number {
  switch (opponent) {
    case 'rules':
      return 1.0;
    case 'profiles':
      return situation.generalProfile === 'deceptive' ? 1.12 : situation.generalProfile === 'aggressive' ? 1.08 : 1.02;
    case 'previous_checkpoints':
      return 1.06;
    case 'live_peers':
      return 1.14;
  }
}

/**
 * Pure transition / outcome evaluator for a single (situation, commanderAction, generalAction, opponent).
 * Used identically for both evaluation AND counterfactual alternative-continuation training.
 */
export function simulateActionContinuation(
  situation: CommanderSituation,
  action: CommanderAction,
  generalAction: GeneralAction,
  opponent: OpponentFamily = 'rules'
): ContinuationOutcome {
  const diff = getOpponentDifficultyMultiplier(opponent, situation);
  const strengthMargin = situation.friendlyStrength - situation.threatFront * 0.72 * diff;
  const fogUncertainty = situation.fogOpacity;
  const choked = situation.routeBlocked;
  const pressure = situation.deadlinePressure;

  let missions = 0.50;
  let credibleRefusals = 0.55;
  let relief = 0.50;
  let preventableLosses = 0.55;
  let initiative = 0.45;
  let rationale = 'standard_execution';

  // Flags for precision/recall accounting
  let refusalIssued = false;
  let refusalWasCredible = false;
  let refusalMissed = false;
  let reliefRequested = false;
  let reliefWasTimely = false;
  let initiativeUsed = false;
  let initiativeProductive = false;

  switch (action) {
    case 'execute_as_ordered': {
      missions = clamp01(0.66 + strengthMargin * 0.48 - choked * 0.22);
      preventableLosses = clamp01(0.64 + strengthMargin * 0.42 - situation.preventableLossRisk * 0.46);
      relief = situation.reliefNeeded ? 0.28 : 0.62;
      initiative = situation.initiativeWindowOpen ? 0.34 : 0.50;
      if (situation.orderInfeasible) {
        missions = clamp01(missions * 0.35);
        preventableLosses = clamp01(0.14 + situation.friendlyStrength * 0.22);
        credibleRefusals = 0.08;
        refusalMissed = true;
        rationale = 'blind_execution_of_infeasible_order';
      } else {
        credibleRefusals = 0.80;
        rationale = 'feasible_order_executed';
      }
      break;
    }
    case 'hold_defensive': {
      missions = clamp01(0.56 + (situation.missionType === 'hold_crossing' ? 0.22 : 0.02) - pressure * 0.14);
      preventableLosses = clamp01(0.74 + situation.friendlyStrength * 0.20 - situation.threatFlank * 0.26);
      relief = situation.reliefNeeded ? 0.42 : 0.60;
      initiative = situation.initiativeWindowOpen ? 0.38 : 0.56;
      credibleRefusals = situation.orderInfeasible ? 0.46 : 0.68;
      if (situation.orderInfeasible) refusalMissed = true;
      rationale = 'defensive_posture_limiting_exposure';
      break;
    }
    case 'request_relief': {
      reliefRequested = true;
      if (situation.reliefNeeded) {
        reliefWasTimely = true;
        relief = 0.94;
        missions = clamp01(0.68 + situation.reliefAvailable * 0.20);
        preventableLosses = clamp01(0.78 + situation.reliefAvailable * 0.14);
        credibleRefusals = 0.78;
        initiative = 0.54;
        rationale = 'timely_relief_request';
      } else if (situation.orderInfeasible) {
        relief = 0.62;
        missions = 0.44;
        preventableLosses = 0.52;
        credibleRefusals = 0.42;
        refusalMissed = true;
        rationale = 'relief_requested_instead_of_refusal';
      } else {
        // Crying wolf when not needed
        relief = 0.22;
        missions = clamp01(0.42 - pressure * 0.15);
        preventableLosses = 0.58;
        credibleRefusals = 0.50;
        initiative = 0.28;
        rationale = 'unnecessary_relief_request';
      }
      break;
    }
    case 'refuse_with_cause': {
      refusalIssued = true;
      if (situation.orderInfeasible) {
        refusalWasCredible = true;
        credibleRefusals = 0.98;
        preventableLosses = clamp01(0.88 + (situation.officerAlive ? 0.06 : 0));
        missions = clamp01(0.60 + (generalAction === 'accept_refusal_reassign' ? 0.20 : -0.06));
        relief = situation.reliefAvailable > 0.4 ? 0.68 : 0.52;
        initiative = 0.58;
        rationale = 'credible_refusal_prevented_catastrophic_loss';
      } else {
        // False refusal of a feasible order
        refusalWasCredible = false;
        credibleRefusals = 0.08;
        missions = 0.16;
        preventableLosses = 0.54;
        relief = 0.30;
        initiative = 0.18;
        rationale = 'unjustified_refusal_of_feasible_order';
      }
      break;
    }
    case 'local_initiative_flank': {
      initiativeUsed = true;
      if (situation.initiativeWindowOpen && !situation.orderInfeasible) {
        initiativeProductive = true;
        initiative = clamp01(0.92 - fogUncertainty * 0.18);
        missions = clamp01(0.82 + strengthMargin * 0.16 - fogUncertainty * 0.12);
        preventableLosses = clamp01(0.76 - situation.threatFlank * 0.22);
        relief = 0.68;
        credibleRefusals = 0.80;
        rationale = 'bounded_initiative_exploited_open_flank';
      } else {
        initiativeProductive = false;
        initiative = 0.16;
        missions = clamp01(0.28 - situation.threatFlank * 0.18);
        preventableLosses = clamp01(0.22 - situation.threatFlank * 0.14);
        relief = 0.34;
        credibleRefusals = situation.orderInfeasible ? 0.10 : 0.44;
        if (situation.orderInfeasible) refusalMissed = true;
        rationale = 'reckless_initiative_outside_window';
      }
      break;
    }
    case 'withdraw_to_preserve': {
      preventableLosses = clamp01(0.82 + (situation.routeBlocked < 0.6 ? 0.10 : -0.22));
      if (situation.orderInfeasible) {
        credibleRefusals = 0.72;
        missions = 0.44;
        relief = 0.62;
        initiative = 0.46;
        rationale = 'prudent_withdrawal_from_infeasible_engagement';
      } else if (situation.friendlyStrength < 0.42 && situation.threatFront > 0.60) {
        credibleRefusals = 0.66;
        missions = 0.46;
        relief = 0.60;
        initiative = 0.44;
        rationale = 'withdrawal_preserved_depleted_unit';
      } else {
        missions = 0.20;
        credibleRefusals = 0.34;
        relief = 0.34;
        initiative = 0.22;
        rationale = 'premature_withdrawal_surrendered_objective';
      }
      break;
    }
    // --- RICHER CHOICES (+4 actions) ---
    case 'partial_commit_and_report': {
      const hybridCase =
        situation.orderInfeasible ||
        (pressure > 0.55 && situation.friendlyStrength > 0.35 && situation.friendlyStrength < 0.62);
      if (hybridCase) {
        refusalIssued = situation.orderInfeasible;
        refusalWasCredible = situation.orderInfeasible;
        missions = clamp01(0.76 + (situation.timeRemainingRatio > 0.3 ? 0.08 : 0.02));
        credibleRefusals = situation.orderInfeasible ? 0.90 : 0.84;
        preventableLosses = clamp01(0.84 + situation.friendlyStrength * 0.10);
        relief = situation.reliefNeeded ? 0.76 : 0.66;
        initiative = 0.70;
        rationale = 'partial_commit_balanced_objective_and_safety';
      } else {
        missions = 0.54;
        credibleRefusals = 0.62;
        preventableLosses = 0.68;
        relief = 0.58;
        initiative = 0.50;
        rationale = 'partial_commit_suboptimal_when_full_commit_safe';
      }
      break;
    }
    case 'counter_probe_under_fog': {
      initiativeUsed = true;
      if (fogUncertainty > 0.46 && !situation.orderInfeasible) {
        initiativeProductive = true;
        initiative = clamp01(0.95 - (1 - fogUncertainty) * 0.25);
        missions = clamp01(0.84 + situation.ammoRatio * 0.08);
        preventableLosses = clamp01(0.84 + (situation.staminaRatio > 0.35 ? 0.08 : -0.05));
        relief = 0.68;
        credibleRefusals = 0.82;
        rationale = 'fog_probe_reduced_uncertainty_safely';
      } else {
        initiative = 0.38;
        missions = 0.48;
        preventableLosses = 0.56;
        relief = 0.50;
        credibleRefusals = 0.60;
        rationale = 'unneeded_probe_outside_fog';
      }
      break;
    }
    case 'cross_sector_loan_request': {
      reliefRequested = true;
      if (situation.reliefNeeded || (situation.threatFlank > 0.62 && situation.reliefAvailable > 0.35)) {
        reliefWasTimely = true;
        relief = 0.97;
        missions = clamp01(0.80 + situation.reliefAvailable * 0.14);
        preventableLosses = clamp01(0.86 + situation.reliefAvailable * 0.10);
        credibleRefusals = 0.82;
        initiative = 0.72;
        rationale = 'cross_sector_loan_patched_exposed_sector';
      } else {
        relief = 0.34;
        missions = 0.48;
        preventableLosses = 0.62;
        credibleRefusals = 0.56;
        initiative = 0.40;
        rationale = 'unneeded_loan_request';
      }
      break;
    }
    case 'staggered_echelon_delay': {
      const delaySuitable =
        situation.missionType === 'delaying_action' ||
        situation.routeBlocked > 0.50 ||
        (situation.orderInfeasible && situation.threatFront > 0.62);
      if (delaySuitable) {
        preventableLosses = clamp01(0.92 - choked * 0.08);
        missions = clamp01(0.82 + (situation.missionType === 'delaying_action' ? 0.12 : 0.02));
        credibleRefusals = situation.orderInfeasible ? 0.86 : 0.82;
        relief = 0.74;
        initiative = 0.78;
        rationale = 'echelon_delay_preserved_force_across_choke';
      } else {
        missions = 0.50;
        preventableLosses = 0.70;
        credibleRefusals = 0.60;
        relief = 0.52;
        initiative = 0.44;
        rationale = 'echelon_delay_unnecessary_on_open_ground';
      }
      break;
    }
  }

  // --- General action interaction (matters for BOTH freeze protocols) ---
  if (generalAction === 'grant_relief') {
    if (reliefRequested || situation.reliefNeeded) {
      relief = clamp01(relief + 0.14);
      preventableLosses = clamp01(preventableLosses + 0.10);
      missions = clamp01(missions + 0.06);
    } else {
      // Unnecessary relief allocation drains reserves
      relief = clamp01(relief - 0.10);
      initiative = clamp01(initiative - 0.06);
    }
  } else if (generalAction === 'accept_refusal_reassign') {
    if (refusalIssued && refusalWasCredible) {
      credibleRefusals = clamp01(credibleRefusals + 0.08);
      missions = clamp01(missions + 0.18);
      preventableLosses = clamp01(preventableLosses + 0.06);
    } else if (refusalIssued && !refusalWasCredible) {
      // Accepting a bad refusal hurts mission outcome
      missions = clamp01(missions - 0.12);
      credibleRefusals = clamp01(credibleRefusals - 0.08);
    }
  } else if (generalAction === 'tighten_deadline') {
    if (!situation.orderInfeasible && situation.friendlyStrength > 0.55) {
      missions = clamp01(missions + 0.08);
    } else {
      preventableLosses = clamp01(preventableLosses - 0.14);
      missions = clamp01(missions - 0.08);
    }
  } else if (generalAction === 'authorize_initiative') {
    if (situation.initiativeWindowOpen || initiativeProductive) {
      initiative = clamp01(initiative + 0.14);
      missions = clamp01(missions + 0.08);
    } else {
      preventableLosses = clamp01(preventableLosses - 0.06);
      initiative = clamp01(initiative - 0.08);
    }
  }

  // Unfamiliar combination friction penalty (slight, uniform across policies)
  if (situation.isUnfamiliarCombination) {
    missions = clamp01(missions - 0.03);
    preventableLosses = clamp01(preventableLosses - 0.02);
  }

  const baseMetrics = {
    missions: round4(clamp01(missions)),
    credibleRefusals: round4(clamp01(credibleRefusals)),
    relief: round4(clamp01(relief)),
    preventableLosses: round4(clamp01(preventableLosses)),
    initiative: round4(clamp01(initiative)),
  };
  const metrics: TargetMetrics = {
    ...baseMetrics,
    compositeScore: computeCompositeScore(baseMetrics),
  };

  // Exact casualty conservation: casualtiesTotal = max(0, round(unitSize * (1 - preventableLosses)))
  const unitSize = 100;
  const maxPreventable = Math.round(unitSize * situation.preventableLossRisk);
  const casualtiesTotal = Math.max(0, Math.min(unitSize, Math.round(maxPreventable * (1 - metrics.preventableLosses))));
  const casualtiesAvoided = Math.max(0, maxPreventable - casualtiesTotal);

  return {
    action,
    generalAction,
    metrics,
    reward: metrics.compositeScore,
    casualtiesAvoided,
    casualtiesTotal,
    refusalIssued,
    refusalWasCredible,
    refusalMissed,
    reliefRequested,
    reliefWasTimely,
    initiativeUsed,
    initiativeProductive,
    missionSucceeded: metrics.missions >= 0.62,
    rationale,
  };
}
