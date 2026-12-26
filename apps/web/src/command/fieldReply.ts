import { FIELD_ASSIGNMENT_TICKS, requestReview, type ArmyId } from '@battlelab/scenario-schema';
import { fieldMessage, type BattleSimulation, type FieldReceipt } from '@battlelab/simulation-core';

export const commandTime = (tick: number) =>
  Math.floor(tick / 1200) + ':' + String(Math.floor(tick / 20) % 60).padStart(2, '0');

export const exactCommandTime = (tick: number) =>
  commandTime(tick) + (tick % 20 ? '.' + String((tick % 20) * 5).padStart(2, '0') : '');

/** Read only the player's actual roster, dated orders and the latest review.
 * A later review must never be used to explain an earlier reply. No forecasts,
 * simulation state changes or extra fields in versioned replays. */
export function describeReply(world: BattleSimulation, side: ArmyId, reply: FieldReceipt) {
  const state = world.mission?.current;
  if (!state || reply.tick > world.tick || world.formations[reply.unit]?.armyId !== side) return '';
  const plain = fieldMessage(reply);
  const memory = state.generalDecision?.sides[side];
  const officer = memory?.chain?.commanders[reply.slot];
  if (
    memory?.lastReviewTick !== reply.tick ||
    !officer?.members.includes(reply.unit) ||
    officer.members.some(
      (i) => world.formations[i]?.armyId !== side || !state.groups[i] || state.groups[i].lock,
    )
  )
    return plain;
  const withCover = officer.members.find((i) => {
    const g = state.groups[i],
      order = g.field?.order;
    return (
      g.assignedAt === reply.tick &&
      order?.method === 'cover' &&
      order.issuer?.slot === reply.slot &&
      memory.recipients.some((x) => x.accepted && x.groupIndex === i)
    );
  });
  if (reply.status === 'accepted') {
    if (withCover !== undefined)
      return 'Accepted for this review. ' + world.formations[withCover].name + ' received a cover order.';
    if (officer.tactic === 'continue' && officer.accepted === 0)
      return 'Accepted for this review. Current orders stand.';
    if (officer.accepted > 0)
      return (
        'Accepted for this review. ' +
        officer.accepted +
        (officer.accepted === 1 ? ' formation received a new order.' : ' formations received new orders.')
      );
  }
  if (reply.status !== 'refused') return plain;
  if (officer.duty === 'protect' && reply.request === 'ask-combine' && withCover !== undefined)
    return (
      'No separate maneuver. ' +
      world.formations[withCover].name +
      ' already have cover orders to protect the post.'
    );
  if (reply.normal === 'continue' && officer.choices === 1 && officer.accepted === 0) {
    const dates = officer.members.map((i) => state.groups[i].assignedAt);
    if (dates.every((t) => t > 0 && t < reply.tick && t + FIELD_ASSIGNMENT_TICKS > reply.tick)) {
      const next = requestReview(Math.min(...dates) + FIELD_ASSIGNMENT_TICKS);
      return (
        'Declined. These formations are still carrying out recent orders. They can reconsider from ' +
        commandTime(next) +
        '.'
      );
    }
  }
  return plain;
}
