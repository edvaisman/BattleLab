import type { BattleSimulation } from '../../BattleSimulation.js';
import { assign, ready } from '../../v3/assignment.js';
import { replacementReady } from '../../v3/chain/coordination.js';
import { note } from '../../v3/fieldState.js';
import { inZone } from '../../v3/objective.js';
import { reliefArrivalSpan } from '../../v3/reliefHandover.js';
import type { MissionState } from '../../v3/state.js';
import { evaluateReliefChoice } from './selector.js';
import type {
  HandoverVerification,
  ReliefRecoveryRecord,
  TurnBackReason,
} from './types.js';

/**
 * Strictly verify that a replacement formation is physically present and ready
 * inside the incumbent's post before releasing the incumbent guard.
 * Blocks early abandonment and "half-inside" phantom centroid overlaps.
 */
export function verifyPhysicalReplacement(
  w: BattleSimulation,
  s: MissionState,
  incumbentIndex: number,
  replacementIndex: number,
): HandoverVerification {
  const inc = w.formations[incumbentIndex];
  const rep = w.formations[replacementIndex];
  const incGroup = s.groups[incumbentIndex];
  const repGroup = s.groups[replacementIndex];
  const incField = incGroup.field!;
  const repField = repGroup.field!;

  const distToIncumbent = Math.hypot(rep.centroidX - inc.centroidX, rep.centroidZ - inc.centroidZ);
  const arrivalSpan = reliefArrivalSpan(inc, rep);
  const isReady = replacementReady(w, s, replacementIndex);
  const incumbentFeetInside = incField.inside;
  const replacementFeetInside = repGroup.post === incGroup.post ? repField.inside : 0;

  // Require at least 50% of the incumbent's feet inside (capped at 20, min 1 when incumbent scores).
  const requiredFeetInside = incumbentFeetInside > 0
    ? Math.min(20, Math.max(1, Math.floor(incumbentFeetInside * 0.5)))
    : 0;

  const spanReached = distToIncumbent <= arrivalSpan;
  const feetSatisfied = incumbentFeetInside === 0 || replacementFeetInside >= requiredFeetInside;
  const samePost = repGroup.post === incGroup.post;

  if (!isReady) {
    return {
      verified: false,
      reason: 'replacement_not_ready',
      distToIncumbent: Number(distToIncumbent.toFixed(2)),
      arrivalSpan: Number(arrivalSpan.toFixed(2)),
      replacementFeetInside,
      requiredFeetInside,
      incumbentFeetInside,
      replacementReady: false,
      halfInsideBlocked: false,
    };
  }

  if (!spanReached) {
    return {
      verified: false,
      reason: 'replacement_still_in_transit',
      distToIncumbent: Number(distToIncumbent.toFixed(2)),
      arrivalSpan: Number(arrivalSpan.toFixed(2)),
      replacementFeetInside,
      requiredFeetInside,
      incumbentFeetInside,
      replacementReady: true,
      halfInsideBlocked: false,
    };
  }

  if (!samePost || !feetSatisfied) {
    return {
      verified: false,
      reason: 'half_inside_insufficient_feet',
      distToIncumbent: Number(distToIncumbent.toFixed(2)),
      arrivalSpan: Number(arrivalSpan.toFixed(2)),
      replacementFeetInside,
      requiredFeetInside,
      incumbentFeetInside,
      replacementReady: true,
      halfInsideBlocked: true,
    };
  }

  return {
    verified: true,
    reason: 'physical_replacement_verified',
    distToIncumbent: Number(distToIncumbent.toFixed(2)),
    arrivalSpan: Number(arrivalSpan.toFixed(2)),
    replacementFeetInside,
    requiredFeetInside,
    incumbentFeetInside,
    replacementReady: true,
    halfInsideBlocked: false,
  };
}

/**
 * Detect whether an in-transit relief responder has turned back, been recalled,
 * player-locked, routed, incapacitated, or intercepted mid-transit.
 */
export function detectTurnBack(
  w: BattleSimulation,
  s: MissionState,
  incumbentIndex: number,
  responderIndex: number,
): TurnBackReason | null {
  const rep = w.formations[responderIndex];
  const repGroup = s.groups[responderIndex];
  const repField = repGroup?.field;

  if (!rep || rep.aliveCount <= 0) return 'incapacitated';
  if (rep.isRouting) return 'routing';
  if (repGroup.lock) return 'player_lock';
  if (!ready(rep, repGroup)) return 'incapacitated';
  if (!repField || repField.order.task !== 'relieve' || repField.order.partner !== incumbentIndex) {
    return 'recalled';
  }
  if (repField.stress > 0.34 && repField.front && repField.front.distance < 4.5) {
    return 'pinned_intercepted';
  }
  return null;
}

/**
 * Recover cleanly when a relief responder turns back mid-transit:
 * - If the original guard is still able to hold, it RETAINS its assigned ground
 *   (handedOver stays false, never abandoning the post).
 * - If the original guard is critically compromised, select a verified fallback
 *   responder via `evaluateReliefChoice` and issue a replacement order.
 */
export function recoverFromTurnBack(
  w: BattleSimulation,
  s: MissionState,
  incumbentIndex: number,
  failedResponderIndex: number,
  reason: TurnBackReason,
  arrivalWindowTicks: number,
): ReliefRecoveryRecord {
  const inc = w.formations[incumbentIndex];
  const incGroup = s.groups[incumbentIndex];
  const incField = incGroup.field!;
  const zone = s.score.zones[incGroup.post];
  const here = zone ? inZone(zone, inc.centroidX, inc.centroidZ) : false;

  // Never mark the post as handed over when help turned back.
  incField.handedOver = false;

  const incHealthyEnoughToHold = ready(inc, incGroup) && inc.avgStamina >= 0.22 && inc.aliveCount > 0;
  let fallbackIndex = -1;
  let action: ReliefRecoveryRecord['action'] = 'incumbent_retained';

  if (!incHealthyEnoughToHold) {
    const fallbackDecision = evaluateReliefChoice(w, s, {
      tick: w.tick,
      armyId: inc.armyId as 0 | 1,
      incumbentIndex,
      incumbentPost: incGroup.post,
      arrivalWindowTicks,
      tomorrowReserveWeight: 1.0,
      incumbentPressured: !!incField.front && incField.front.distance < 24,
    });
    if (
      fallbackDecision.selected.kind === 'dispatch' &&
      fallbackDecision.selected.groupIndex !== failedResponderIndex &&
      fallbackDecision.selected.eligible
    ) {
      fallbackIndex = fallbackDecision.selected.groupIndex;
      const fb = w.formations[fallbackIndex];
      const fbGroup = s.groups[fallbackIndex];
      action = 'fallback_assigned';
      assign(w, s, fb, {
        task: 'relieve',
        partner: incumbentIndex,
        tick: w.tick,
        reason: `Fallback relief after ${reason}`,
        x: inc.centroidX,
        z: inc.centroidZ,
      });
      fbGroup.released = true;
      assign(w, s, inc, {
        task: 'rally',
        partner: fallbackIndex,
        tick: w.tick,
        reason: `Retain post until fallback arrives (${reason})`,
        x: here ? inc.centroidX : (zone?.x ?? incGroup.goalX),
        z: here ? inc.centroidZ : (zone?.z ?? incGroup.goalZ),
        method: 'rest',
      });
      note(s, w.tick, incumbentIndex, 'revision', `Relief turned back (${reason}) · fallback assigned`, undefined, fallbackIndex);
    }
  }

  if (action === 'incumbent_retained') {
    assign(w, s, inc, {
      task: 'secure',
      partner: -1,
      tick: w.tick,
      reason: `Relief turned back (${reason}) · retain assigned ground`,
      x: here ? inc.centroidX : (zone?.x ?? incGroup.goalX),
      z: here ? inc.centroidZ : (zone?.z ?? incGroup.goalZ),
    });
    note(s, w.tick, incumbentIndex, 'revision', `Relief turned back (${reason}) · incumbent retained post`, undefined, failedResponderIndex);
  }

  return {
    tick: w.tick,
    armyId: inc.armyId as 0 | 1,
    post: incGroup.post,
    incumbentIndex,
    failedResponderIndex,
    reason,
    action,
    fallbackIndex,
    incumbentFeetInside: incField.inside,
  };
}
