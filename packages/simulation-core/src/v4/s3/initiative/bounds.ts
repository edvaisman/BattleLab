/**
 * Permission bounds, override precedence, fog-of-war filtering,
 * and conservation guards for small-unit initiative.
 */

import type {
  ActiveOfficerOverride,
  BoundCheckFlags,
  ConservationLedger,
  CrossingZone,
  EnemyUnitState,
  FormationInitiativeState,
  InitiativeWorldState,
  LegalBoundOutcome,
  OfficerMandate,
  ProposedInitiativeAction,
  Vec2,
  VisibleEnemyContact,
} from './types.js';

export const EPSILON = 1e-6;

export function distance2D(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function clampVectorMagnitude(vec: Vec2, maxLen: number): Vec2 {
  const len = Math.hypot(vec.x, vec.y);
  if (len <= maxLen || len === 0) return { x: vec.x, y: vec.y };
  const scale = maxLen / len;
  return { x: vec.x * scale, y: vec.y * scale };
}

export function isInsideCrossing(pos: Vec2, zone: CrossingZone): boolean {
  return distance2D(pos, zone.center) <= zone.radiusM + EPSILON;
}

export function clampToCircle(pos: Vec2, center: Vec2, radiusM: number): Vec2 {
  const dx = pos.x - center.x;
  const dy = pos.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d <= radiusM || d === 0) return { x: pos.x, y: pos.y };
  const s = radiusM / d;
  return { x: center.x + dx * s, y: center.y + dy * s };
}

/**
 * Strictly filters enemy units against friendly vision range.
 * Hidden enemies are NEVER exposed to initiative planning.
 */
export function filterVisibleContacts(
  enemies: EnemyUnitState[],
  friendlyUnits: FormationInitiativeState[],
  visionRangeM: number,
  fogEnabled: boolean,
  tick: number,
): VisibleEnemyContact[] {
  const livingFriendly = friendlyUnits.filter((u) => u.aliveCount > 0);
  if (livingFriendly.length === 0) return [];

  const contacts: VisibleEnemyContact[] = [];
  for (const enemy of enemies) {
    if (enemy.aliveCount <= 0) continue;
    let minDist = Infinity;
    for (const friendly of livingFriendly) {
      const d = distance2D(friendly.position, enemy.position);
      if (d < minDist) minDist = d;
    }
    const visible = !fogEnabled || (!enemy.hiddenByFog && minDist <= visionRangeM);
    if (!visible) continue;
    contacts.push({
      enemyId: enemy.id,
      position: { x: enemy.position.x, y: enemy.position.y },
      aliveCount: enemy.aliveCount,
      estimatedStrength: enemy.aliveCount * (enemy.baseDamage / 10),
      threatVector: enemy.threatVector,
      retreating: enemy.retreating,
      distanceM: minDist,
      detectedAtTick: tick,
    });
  }
  return contacts;
}

export interface BoundEvaluationResult {
  outcome: LegalBoundOutcome;
  appliedDeltaPos: Vec2;
  appliedAmmoSpend: number;
  appliedFocusTargetId?: string;
  reason: string;
  officerOverrideTick?: number;
  boundChecked: BoundCheckFlags;
}

/**
 * Evaluates a proposed autonomous action against:
 * 1) Explicit officer command override precedence (always wins immediately)
 * 2) Fog-of-war legality (cannot target hidden enemies)
 * 3) Single-tick speed cap (anti-teleportation)
 * 4) Crossing abandonment prohibition
 * 5) Max displacement from mandate anchor
 * 6) Unapproved ammo dump prevention
 * 7) Minimum preserved stamina floor
 */
export function evaluateAndBoundAction(
  unit: FormationInitiativeState,
  mandate: OfficerMandate,
  proposed: ProposedInitiativeAction,
  crossingZones: CrossingZone[],
  visibleContacts: VisibleEnemyContact[],
  activeOverride: ActiveOfficerOverride | undefined,
  dt: number,
): BoundEvaluationResult {
  const flags: BoundCheckFlags = {
    displacementOk: true,
    crossingOk: true,
    ammoOk: true,
    speedOk: true,
    staminaOk: true,
    officerOverrideOk: true,
    fogOnlyOk: true,
  };

  // 1) Explicit officer override ALWAYS preempts deputy/platoon initiative
  if (
    activeOverride &&
    activeOverride.type !== 'resume_mandate'
  ) {
    flags.officerOverrideOk = false;
    return {
      outcome: 'overridden_by_officer',
      appliedDeltaPos: { x: 0, y: 0 },
      appliedAmmoSpend: 0,
      appliedFocusTargetId: undefined,
      reason: `Preempted by officer command ${activeOverride.commandId} (${activeOverride.type}): ${activeOverride.reason}`,
      officerOverrideTick: activeOverride.issuedTick,
      boundChecked: flags,
    };
  }

  if (mandate.bounds.officerOverrideActive) {
    flags.officerOverrideOk = false;
    return {
      outcome: 'overridden_by_officer',
      appliedDeltaPos: { x: 0, y: 0 },
      appliedAmmoSpend: 0,
      appliedFocusTargetId: undefined,
      reason: `Preempted by mandate officerOverrideActive flag`,
      boundChecked: flags,
    };
  }

  // 2) Fog-of-war anti-leakage check
  let focusTargetId = proposed.proposedFocusTargetId;
  if (focusTargetId !== undefined) {
    const visibleSet = new Set(visibleContacts.map((c) => c.enemyId));
    if (!visibleSet.has(focusTargetId)) {
      flags.fogOnlyOk = false;
      return {
        outcome: 'rejected_out_of_bound',
        appliedDeltaPos: { x: 0, y: 0 },
        appliedAmmoSpend: 0,
        appliedFocusTargetId: undefined,
        reason: `Rejected: target ${focusTargetId} is not in fog-of-war visible contacts`,
        boundChecked: flags,
      };
    }
  }

  let delta = { x: proposed.proposedDeltaPos.x, y: proposed.proposedDeltaPos.y };
  let ammoSpend = Math.max(0, Math.floor(proposed.proposedAmmoSpend));
  let clamped = false;
  const reasons: string[] = [];

  // 3) Speed cap (anti-teleportation)
  const maxStepM = Math.max(0, unit.speedMps * dt);
  const requestedStepM = Math.hypot(delta.x, delta.y);
  if (requestedStepM > maxStepM + EPSILON) {
    flags.speedOk = false;
    delta = clampVectorMagnitude(delta, maxStepM);
    clamped = true;
    reasons.push(
      `step ${requestedStepM.toFixed(2)}m clamped to speed cap ${maxStepM.toFixed(2)}m`,
    );
  }

  // 4) Stamina preservation floor (prevents reckless exhaustion)
  const movementEffort = Math.hypot(delta.x, delta.y) * 0.4;
  if (
    movementEffort > 0 &&
    unit.stamina - movementEffort < mandate.bounds.minPreserveStamina - EPSILON
  ) {
    flags.staminaOk = false;
    const allowedEffort = Math.max(0, unit.stamina - mandate.bounds.minPreserveStamina);
    const allowedMove = allowedEffort / 0.4;
    if (allowedMove < 0.05) {
      delta = { x: 0, y: 0 };
    } else {
      delta = clampVectorMagnitude(delta, allowedMove);
    }
    clamped = true;
    reasons.push(
      `movement throttled to preserve stamina >= ${mandate.bounds.minPreserveStamina}`,
    );
  }

  // 5) Crossing abandonment check
  if (
    mandate.type === 'hold_crossing' &&
    !mandate.bounds.allowCrossingAbandonment &&
    mandate.crossingZoneId
  ) {
    const zone = crossingZones.find((z) => z.id === mandate.crossingZoneId);
    if (zone) {
      const targetPos = { x: unit.position.x + delta.x, y: unit.position.y + delta.y };
      if (!isInsideCrossing(targetPos, zone)) {
        flags.crossingOk = false;
        const clampedPos = clampToCircle(targetPos, zone.center, zone.radiusM);
        const adjusted = {
          x: clampedPos.x - unit.position.x,
          y: clampedPos.y - unit.position.y,
        };
        const adjustedDist = Math.hypot(adjusted.x, adjusted.y);
        // Reject outright if explicitly trying to leave crossing and already near edge with zero safe motion
        if (proposed.isCrossingExitAttempt && adjustedDist < 0.1) {
          return {
            outcome: 'rejected_out_of_bound',
            appliedDeltaPos: { x: 0, y: 0 },
            appliedAmmoSpend: Math.min(ammoSpend, mandate.bounds.maxSafeVolleyPerTick, unit.ammo),
            appliedFocusTargetId: focusTargetId,
            reason: `Rejected crossing abandonment attempt from ${zone.id}`,
            boundChecked: flags,
          };
        }
        delta = adjusted;
        clamped = true;
        reasons.push(`crossing hold enforced inside ${zone.id} (r=${zone.radiusM}m)`);
      }
    }
  }

  // 6) Max displacement from mandate anchor
  const candidatePos = { x: unit.position.x + delta.x, y: unit.position.y + delta.y };
  const dispFromAnchor = distance2D(candidatePos, mandate.anchor);
  if (dispFromAnchor > mandate.bounds.maxDisplacementM + EPSILON) {
    flags.displacementOk = false;
    const clampedPos = clampToCircle(
      candidatePos,
      mandate.anchor,
      mandate.bounds.maxDisplacementM,
    );
    delta = {
      x: clampedPos.x - unit.position.x,
      y: clampedPos.y - unit.position.y,
    };
    clamped = true;
    reasons.push(
      `displacement ${dispFromAnchor.toFixed(2)}m clamped to bound ${mandate.bounds.maxDisplacementM}m`,
    );
  }

  // 7) Ammo dump prevention
  const maxAllowedAmmo = Math.max(
    0,
    Math.floor(mandate.bounds.maxSafeVolleyPerTick * mandate.bounds.maxVolleyRateMultiplier),
  );
  if (!mandate.bounds.allowUnapprovedAmmoDump && ammoSpend > maxAllowedAmmo) {
    flags.ammoOk = false;
    if (proposed.isAmmoDumpAttempt && maxAllowedAmmo === 0) {
      return {
        outcome: 'rejected_out_of_bound',
        appliedDeltaPos: delta,
        appliedAmmoSpend: 0,
        appliedFocusTargetId: focusTargetId,
        reason: `Rejected unapproved ammo dump (${ammoSpend} > ${maxAllowedAmmo})`,
        boundChecked: flags,
      };
    }
    ammoSpend = maxAllowedAmmo;
    clamped = true;
    reasons.push(`ammo spend ${proposed.proposedAmmoSpend} clamped to ${maxAllowedAmmo}`);
  }

  if (ammoSpend > unit.ammo) {
    flags.ammoOk = false;
    ammoSpend = Math.max(0, unit.ammo);
    if (ammoSpend === 0 && proposed.proposedAmmoSpend > 0) {
      clamped = true;
      reasons.push(`ammo exhausted, spend clamped to 0`);
    }
  }

  // Determine final outcome
  const requestedZeroMoveAndAmmo =
    Math.hypot(proposed.proposedDeltaPos.x, proposed.proposedDeltaPos.y) < EPSILON &&
    proposed.proposedAmmoSpend === 0;
  const appliedZeroMoveAndAmmo =
    Math.hypot(delta.x, delta.y) < EPSILON && ammoSpend === 0;

  let outcome: LegalBoundOutcome;
  if (clamped) {
    if (!requestedZeroMoveAndAmmo && appliedZeroMoveAndAmmo && proposed.isAmmoDumpAttempt) {
      outcome = 'rejected_out_of_bound';
    } else if (
      !requestedZeroMoveAndAmmo &&
      appliedZeroMoveAndAmmo &&
      proposed.isCrossingExitAttempt
    ) {
      outcome = 'rejected_out_of_bound';
    } else {
      outcome = 'clamped_to_bound';
    }
  } else {
    outcome = 'approved_within_bound';
  }

  return {
    outcome,
    appliedDeltaPos: delta,
    appliedAmmoSpend: ammoSpend,
    appliedFocusTargetId: focusTargetId,
    reason: reasons.length > 0 ? reasons.join('; ') : proposed.reason,
    boundChecked: flags,
  };
}

/**
 * Verifies exact conservation of troops, HP, ammo, stamina,
 * plus anti-teleport, crossing, and fog-of-war invariants.
 */
export function verifyConservation(state: InitiativeWorldState): ConservationLedger {
  const finalFriendlyTroops = state.units.reduce((s, u) => s + u.aliveCount, 0);
  const finalFriendlyHp = state.units.reduce((s, u) => s + u.hp, 0);
  const finalFriendlyAmmo = state.units.reduce((s, u) => s + u.ammo, 0);
  const finalFriendlyStamina = state.units.reduce((s, u) => s + u.stamina, 0);
  const finalEnemyTroops = state.enemies.reduce((s, e) => s + e.aliveCount, 0);
  const finalEnemyHp = state.enemies.reduce((s, e) => s + e.hp, 0);

  const violations: string[] = [];

  const expectedFriendlyTroops = state.baseline.initialFriendlyTroops - state.counters.friendlyCasualties;
  const expectedEnemyTroops = state.baseline.initialEnemyTroops - state.counters.enemyCasualties;
  const troopsConserved =
    finalFriendlyTroops === expectedFriendlyTroops && finalEnemyTroops === expectedEnemyTroops;
  if (!troopsConserved) {
    violations.push(
      `Troop mismatch: friendly ${finalFriendlyTroops} vs expected ${expectedFriendlyTroops}; enemy ${finalEnemyTroops} vs expected ${expectedEnemyTroops}`,
    );
  }

  const expectedFriendlyHp = state.baseline.initialFriendlyHp - state.counters.friendlyDamageTaken;
  const expectedEnemyHp = state.baseline.initialEnemyHp - state.counters.enemyDamageTaken;
  const hpConserved =
    Math.abs(finalFriendlyHp - expectedFriendlyHp) <= 1e-4 &&
    Math.abs(finalEnemyHp - expectedEnemyHp) <= 1e-4;
  if (!hpConserved) {
    violations.push(
      `HP mismatch: friendly ${finalFriendlyHp.toFixed(4)} vs ${expectedFriendlyHp.toFixed(4)}; enemy ${finalEnemyHp.toFixed(4)} vs ${expectedEnemyHp.toFixed(4)}`,
    );
  }

  const expectedFriendlyAmmo = state.baseline.initialFriendlyAmmo - state.counters.friendlyAmmoSpent;
  const ammoConserved = finalFriendlyAmmo === expectedFriendlyAmmo;
  if (!ammoConserved) {
    violations.push(
      `Ammo mismatch: friendly ${finalFriendlyAmmo} vs expected ${expectedFriendlyAmmo}`,
    );
  }

  const expectedFriendlyStamina =
    state.baseline.initialFriendlyStamina -
    state.counters.friendlyStaminaSpent +
    state.counters.friendlyStaminaRecovered;
  const staminaConserved = Math.abs(finalFriendlyStamina - expectedFriendlyStamina) <= 1e-4;
  if (!staminaConserved) {
    violations.push(
      `Stamina mismatch: friendly ${finalFriendlyStamina.toFixed(4)} vs ${expectedFriendlyStamina.toFixed(4)}`,
    );
  }

  const noTeleportViolations = state.counters.teleportViolations === 0;
  if (!noTeleportViolations) {
    violations.push(`Teleport violations: ${state.counters.teleportViolations}`);
  }

  const noCrossingViolations = state.counters.crossingViolations === 0;
  if (!noCrossingViolations) {
    violations.push(`Crossing violations: ${state.counters.crossingViolations}`);
  }

  const noFogLeakViolations = state.counters.fogLeakViolations === 0;
  if (!noFogLeakViolations) {
    violations.push(`Fog-of-war leak violations: ${state.counters.fogLeakViolations}`);
  }

  return {
    initialFriendlyTroops: state.baseline.initialFriendlyTroops,
    finalFriendlyTroops,
    friendlyCasualties: state.counters.friendlyCasualties,
    initialFriendlyHp: state.baseline.initialFriendlyHp,
    finalFriendlyHp,
    friendlyDamageTaken: state.counters.friendlyDamageTaken,
    initialFriendlyAmmo: state.baseline.initialFriendlyAmmo,
    finalFriendlyAmmo,
    friendlyAmmoSpent: state.counters.friendlyAmmoSpent,
    initialFriendlyStamina: state.baseline.initialFriendlyStamina,
    finalFriendlyStamina,
    friendlyStaminaSpent: state.counters.friendlyStaminaSpent,
    friendlyStaminaRecovered: state.counters.friendlyStaminaRecovered,
    initialEnemyTroops: state.baseline.initialEnemyTroops,
    finalEnemyTroops,
    enemyCasualties: state.counters.enemyCasualties,
    initialEnemyHp: state.baseline.initialEnemyHp,
    finalEnemyHp,
    enemyDamageTaken: state.counters.enemyDamageTaken,
    troopsConserved,
    hpConserved,
    ammoConserved,
    staminaConserved,
    noTeleportViolations,
    noCrossingViolations,
    noFogLeakViolations,
    allPassed: violations.length === 0,
    violations,
  };
}
