/**
 * Small-unit tactical planner supporting three modes:
 *   - rigid_mandate: strict mandate-only baseline
 *   - bounded_deputy: deputy-level autonomous adjustments within explicit bounds
 *   - platoon_trial: opt-in platoon-level micro-initiative (local cover shift,
 *     focus-fire discipline, early pull-back on flank threat, avoiding over-pursuit)
 *
 * Strictly reads ONLY fog-of-war-filtered visibleContacts.
 */

import { distance2D } from './bounds.js';
import type {
  CoverFeature,
  CrossingZone,
  FormationInitiativeState,
  InitiativeMode,
  OfficerMandate,
  ProposedInitiativeAction,
  Vec2,
  VisibleEnemyContact,
} from './types.js';

function normalize(vec: Vec2): Vec2 {
  const len = Math.hypot(vec.x, vec.y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: vec.x / len, y: vec.y / len };
}

function findNearestCover(
  unit: FormationInitiativeState,
  mandate: OfficerMandate,
  coverFeatures: CoverFeature[],
): CoverFeature | undefined {
  let best: CoverFeature | undefined;
  let bestScore = Infinity;
  for (const c of coverFeatures) {
    const distFromAnchor = distance2D(c.position, mandate.anchor);
    if (distFromAnchor > mandate.bounds.maxDisplacementM) continue;
    const distFromUnit = distance2D(unit.position, c.position);
    const score = distFromUnit - c.protectionFactor * 10;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function selectFocusFireTarget(
  unit: FormationInitiativeState,
  contacts: VisibleEnemyContact[],
): VisibleEnemyContact | undefined {
  const inRange = contacts.filter(
    (c) => c.aliveCount > 0 && c.distanceM <= unit.attackRangeM,
  );
  if (inRange.length === 0) return undefined;

  // Platoon focus-fire discipline: prioritize flankers first, then lowest aliveCount
  // (to eliminate enemy DPS fastest), then closest distance.
  return [...inRange].sort((a, b) => {
    const aFlank = a.threatVector === 'left_flank' || a.threatVector === 'right_flank' || a.threatVector === 'rear' ? 0 : 1;
    const bFlank = b.threatVector === 'left_flank' || b.threatVector === 'right_flank' || b.threatVector === 'rear' ? 0 : 1;
    if (aFlank !== bFlank) return aFlank - bFlank;
    if (a.aliveCount !== b.aliveCount) return a.aliveCount - b.aliveCount;
    return a.distanceM - b.distanceM;
  })[0];
}

function selectNearestContact(
  contacts: VisibleEnemyContact[],
  maxRangeM: number,
): VisibleEnemyContact | undefined {
  const inRange = contacts.filter((c) => c.aliveCount > 0 && c.distanceM <= maxRangeM);
  if (inRange.length === 0) return undefined;
  return [...inRange].sort((a, b) => a.distanceM - b.distanceM)[0];
}

function selectFlankThreat(
  contacts: VisibleEnemyContact[],
  maxDistM: number,
): VisibleEnemyContact | undefined {
  const threats = contacts.filter(
    (c) =>
      c.aliveCount > 0 &&
      !c.retreating &&
      c.distanceM <= maxDistM &&
      (c.threatVector === 'left_flank' ||
        c.threatVector === 'right_flank' ||
        c.threatVector === 'rear'),
  );
  if (threats.length === 0) return undefined;
  return [...threats].sort((a, b) => b.estimatedStrength - a.estimatedStrength)[0];
}

/**
 * Generates a proposed autonomous action for one friendly unit on the current tick.
 * Note: The caller MUST pass this proposal through evaluateAndBoundAction before applying it.
 */
export function planUnitInitiative(
  mode: InitiativeMode,
  unit: FormationInitiativeState,
  mandate: OfficerMandate,
  visibleContacts: VisibleEnemyContact[],
  coverFeatures: CoverFeature[],
  crossingZones: CrossingZone[],
  dt: number,
): ProposedInitiativeAction {
  const stepMax = unit.speedMps * dt;
  const ammoRatio = unit.maxAmmo > 0 ? unit.ammo / unit.maxAmmo : 0;
  const nearestInRange = selectNearestContact(visibleContacts, unit.attackRangeM);
  const nearestAny = selectNearestContact(visibleContacts, Infinity);
  const baseVolley =
    unit.unitClass === 'archers' && unit.ammo > 0 && nearestInRange
      ? Math.min(unit.ammo, mandate.bounds.maxSafeVolleyPerTick)
      : 0;

  // ------------------------------------------------------------------
  // 1) RIGID MANDATE BASELINE
  //    Literally holds anchor or chases nearest retreating target blindly
  //    when advance_order is issued. No cover shift, no focus-fire, no pullback.
  // ------------------------------------------------------------------
  if (mode === 'rigid_mandate') {
    if (mandate.type === 'hold_crossing' && nearestAny && nearestAny.retreating && nearestAny.distanceM < 90) {
      // Rigid baseline lacks over-pursuit discipline: attempts to pursue retreating foe
      const dir = normalize({
        x: nearestAny.position.x - unit.position.x,
        y: nearestAny.position.y - unit.position.y,
      });
      return {
        trigger: 'over_pursuit_risk',
        proposedAction: 'rigid_pursue_retreating_enemy',
        proposedDeltaPos: { x: dir.x * stepMax, y: dir.y * stepMax },
        proposedAmmoSpend: baseVolley,
        proposedFocusTargetId: nearestInRange?.enemyId,
        reason: 'Rigid mandate reacts linearly to retreating contact without pursuit restraint',
        isPursuit: true,
        isCrossingExitAttempt: true,
      };
    }

    // Hold anchor with default nearest target
    const toAnchor = {
      x: mandate.anchor.x - unit.position.x,
      y: mandate.anchor.y - unit.position.y,
    };
    const distAnchor = Math.hypot(toAnchor.x, toAnchor.y);
    const dir = distAnchor > 0.5 ? normalize(toAnchor) : { x: 0, y: 0 };
    const moveLen = Math.min(stepMax, distAnchor);
    return {
      trigger: 'none',
      proposedAction: 'hold_mandate_anchor',
      proposedDeltaPos: { x: dir.x * moveLen, y: dir.y * moveLen },
      proposedAmmoSpend: baseVolley,
      proposedFocusTargetId: nearestInRange?.enemyId,
      reason: 'Rigid mandate baseline: hold ordered anchor and engage nearest enemy',
    };
  }

  // ------------------------------------------------------------------
  // 2) BOUNDED DEPUTY INITIATIVE (also forms base layer of platoon_trial)
  // ------------------------------------------------------------------
  const flankThreat = selectFlankThreat(visibleContacts, 85);

  // Critical ammo conservation for archers
  const ammoThrottled =
    unit.unitClass === 'archers' && ammoRatio > 0 && ammoRatio < 0.25;
  const deputyVolley = ammoThrottled
    ? Math.max(1, Math.floor(baseVolley * 0.5))
    : baseVolley;

  // ------------------------------------------------------------------
  // 3) OPT-IN PLATOON-LEVEL MICRO-INITIATIVE
  //    Adds: local cover shift, focus-fire discipline, early pull-back
  //    on flank threat, and avoiding over-pursuit.
  // ------------------------------------------------------------------
  if (mode === 'platoon_trial') {
    const focusTarget = selectFocusFireTarget(unit, visibleContacts);
    const focusVolley =
      unit.unitClass === 'archers' && unit.ammo > 0 && focusTarget
        ? Math.min(
            unit.ammo,
            Math.max(
              1,
              Math.floor(
                (ammoThrottled ? deputyVolley : mandate.bounds.maxSafeVolleyPerTick) *
                  (focusTarget.aliveCount <= 12 ? 1.0 : 1.0),
              ),
            ),
          )
        : 0;

    // Micro-behavior A: Avoid over-pursuit of retreating enemies beyond maxPursuitDistanceM
    if (nearestAny && nearestAny.retreating) {
      const distFromAnchor = distance2D(unit.position, mandate.anchor);
      if (distFromAnchor > mandate.bounds.maxPursuitDistanceM * 0.65) {
        const toAnchor = normalize({
          x: mandate.anchor.x - unit.position.x,
          y: mandate.anchor.y - unit.position.y,
        });
        return {
          trigger: 'over_pursuit_risk',
          proposedAction: 'avoid_over_pursuit_reanchor',
          proposedDeltaPos: { x: toAnchor.x * stepMax * 0.7, y: toAnchor.y * stepMax * 0.7 },
          proposedAmmoSpend: focusVolley,
          proposedFocusTargetId: focusTarget?.enemyId,
          reason: `Platoon holds discipline at ${distFromAnchor.toFixed(1)}m from anchor instead of over-pursuing retreating ${nearestAny.enemyId}`,
        };
      }
    }

    // Micro-behavior B: Early pull-back on flank threat (bounded, respects crossing hold)
    if (
      flankThreat &&
      mandate.bounds.allowFlankPullback &&
      (unit.unitClass === 'archers' || unit.hp / unit.maxHp < 0.75 || flankThreat.distanceM < 55)
    ) {
      const away = normalize({
        x: unit.position.x - flankThreat.position.x,
        y: unit.position.y - flankThreat.position.y,
      });
      const moveLen = Math.min(stepMax, mandate.bounds.maxPullbackDistanceM * 0.5);
      return {
        trigger: 'flank_threat',
        proposedAction: 'platoon_early_flank_pullback',
        proposedDeltaPos: { x: away.x * moveLen, y: away.y * moveLen },
        proposedAmmoSpend: focusVolley,
        proposedFocusTargetId: focusTarget?.enemyId ?? flankThreat.enemyId,
        reason: `Early bounded pullback from visible flank threat ${flankThreat.enemyId} at ${flankThreat.distanceM.toFixed(1)}m`,
        isPullback: true,
      };
    }

    // Micro-behavior C: Local cover shift when taking pressure and not yet in optimal cover
    const cover = findNearestCover(unit, mandate, coverFeatures);
    if (cover && !unit.inCover && (unit.engaged || nearestAny !== undefined)) {
      const toCover = {
        x: cover.position.x - unit.position.x,
        y: cover.position.y - unit.position.y,
      };
      const distCover = Math.hypot(toCover.x, toCover.y);
      if (distCover > 1.0) {
        const dir = normalize(toCover);
        const moveLen = Math.min(stepMax, distCover);
        return {
          trigger: 'local_cover_available',
          proposedAction: 'platoon_shift_to_cover',
          proposedDeltaPos: { x: dir.x * moveLen, y: dir.y * moveLen },
          proposedAmmoSpend: focusVolley,
          proposedFocusTargetId: focusTarget?.enemyId,
          reason: `Shifting to local cover ${cover.id} (prot=${cover.protectionFactor.toFixed(2)}) within mandate bound`,
        };
      }
    }

    // Micro-behavior D: Focus-fire discipline on highest-priority visible contact
    if (focusTarget && unit.unitClass === 'archers') {
      return {
        trigger: ammoThrottled ? 'ammo_critical' : 'focus_fire_opportunity',
        proposedAction: ammoThrottled ? 'platoon_focus_fire_conserve' : 'platoon_focus_fire',
        proposedDeltaPos: { x: 0, y: 0 },
        proposedAmmoSpend: focusVolley,
        proposedFocusTargetId: focusTarget.enemyId,
        reason: `Focus fire on ${focusTarget.enemyId} (alive=${focusTarget.aliveCount}, vector=${focusTarget.threatVector})`,
      };
    }
  }

  // Shared bounded_deputy tactical actions:
  // Archer preservation when enemy closes within 65m
  if (
    unit.unitClass === 'archers' &&
    mandate.type === 'preserve_archers' &&
    nearestAny &&
    nearestAny.distanceM < 65
  ) {
    const away = normalize({
      x: unit.position.x - nearestAny.position.x,
      y: unit.position.y - nearestAny.position.y,
    });
    return {
      trigger: 'archer_exposure',
      proposedAction: 'deputy_preserve_archers_step_back',
      proposedDeltaPos: { x: away.x * stepMax * 0.85, y: away.y * stepMax * 0.85 },
      proposedAmmoSpend: deputyVolley,
      proposedFocusTargetId: nearestInRange?.enemyId,
      reason: `Deputy stepping archers back from exposed threat ${nearestAny.enemyId} (${nearestAny.distanceM.toFixed(1)}m)`,
      isPullback: true,
    };
  }

  // Crossing pressure: adjust within crossing zone toward threat side
  if (mandate.type === 'hold_crossing' && nearestAny && nearestAny.distanceM < 55) {
    const zone = crossingZones.find((z) => z.id === mandate.crossingZoneId);
    const toThreat = normalize({
      x: nearestAny.position.x - unit.position.x,
      y: nearestAny.position.y - unit.position.y,
    });
    const maxShift = zone ? Math.min(stepMax * 0.5, zone.radiusM * 0.25) : stepMax * 0.4;
    return {
      trigger: 'crossing_pressure',
      proposedAction: 'deputy_brace_crossing_lip',
      proposedDeltaPos: { x: toThreat.x * maxShift, y: toThreat.y * maxShift },
      proposedAmmoSpend: deputyVolley,
      proposedFocusTargetId: nearestInRange?.enemyId,
      reason: `Deputy bracing crossing lip toward visible contact ${nearestAny.enemyId}`,
    };
  }

  // Flank screen: shift laterally within bound toward flanker
  if (mandate.type === 'screen_flank' && flankThreat) {
    const toFlank = normalize({
      x: flankThreat.position.x - unit.position.x,
      y: flankThreat.position.y - unit.position.y,
    });
    return {
      trigger: 'flank_threat',
      proposedAction: 'deputy_intercept_flank_screen',
      proposedDeltaPos: { x: toFlank.x * stepMax * 0.65, y: toFlank.y * stepMax * 0.65 },
      proposedAmmoSpend: deputyVolley,
      proposedFocusTargetId: flankThreat.enemyId,
      reason: `Deputy screening visible flank threat ${flankThreat.enemyId}`,
    };
  }

  // Ammo critical notice
  if (ammoThrottled && nearestInRange) {
    return {
      trigger: 'ammo_critical',
      proposedAction: 'deputy_throttle_ammo_volley',
      proposedDeltaPos: { x: 0, y: 0 },
      proposedAmmoSpend: deputyVolley,
      proposedFocusTargetId: nearestInRange.enemyId,
      reason: `Deputy throttling archer volley at ${(ammoRatio * 100).toFixed(1)}% ammo`,
    };
  }

  // Default: return gently to anchor
  const toAnchor = {
    x: mandate.anchor.x - unit.position.x,
    y: mandate.anchor.y - unit.position.y,
  };
  const distAnchor = Math.hypot(toAnchor.x, toAnchor.y);
  const dir = distAnchor > 0.5 ? normalize(toAnchor) : { x: 0, y: 0 };
  const moveLen = Math.min(stepMax, distAnchor);
  return {
    trigger: 'none',
    proposedAction: 'deputy_hold_mandate_anchor',
    proposedDeltaPos: { x: dir.x * moveLen, y: dir.y * moveLen },
    proposedAmmoSpend: deputyVolley,
    proposedFocusTargetId: nearestInRange?.enemyId,
    reason: 'Holding mandate anchor within permission bounds',
  };
}
