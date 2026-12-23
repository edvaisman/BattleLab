import { SUPPLY_POSTS, type ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation, Reinforcement } from '@battlelab/simulation-core';
import { commandTime } from './fieldReply.js';

const at = (tick: number) =>
  commandTime(tick) + (tick % 20 ? '.' + String((tick % 20) * 5).padStart(2, '0') : '');

/** A tape entry, a distress signal, a dispatch and arrival are separate facts.
 * Use the issuing side's dated receipt, never a future player order. */
export function describeCall(world: BattleSimulation, side: ArmyId, r: Reinforcement) {
  if (world.formations[r.unit]?.armyId !== side || r.at > world.tick) return '';
  const post = SUPPLY_POSTS[r.post].name;
  const witness = r.signal && world.formations[r.signal.unit];
  if (r.signal && (!witness || witness.armyId !== side || r.signal.tick > world.tick)) return '';
  const call =
    r.signal && witness
      ? post +
        ' called at ' +
        at(r.signal.tick) +
        ' · ' +
        r.signal.left +
        ' of ' +
        witness.initialCount +
        ' defenders left. '
      : '';
  switch (r.status) {
    case 'waiting':
      return 'Under command. Waiting for a group at ' + post + ' to lose 20%.';
    case 'called':
      return call + 'Awaiting dispatch.';
    case 'sent':
      return call + r.sent + ' sent. Watching for arrivals.';
    case 'arrived':
      return call + r.inside + ' of ' + r.sent + ' reached the post by ' + at(r.at) + '.';
    case 'covered':
      return call + 'Already there. No new orders.';
    case 'refused':
      return call + 'Unavailable. No reinforcements sent.';
    case 'interrupted':
      return call + 'Order interrupted before half arrived.';
    case 'expired':
      return r.sent ? call + 'Battle ended before half arrived.' : 'No call before the battle ended.';
    case 'cancelled':
      return call + 'Plan cancelled by a later order.';
  }
}
