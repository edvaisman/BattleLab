import { SUPPLY_POSTS, type ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation, Reinforcement } from '@battlelab/simulation-core';
import type { CallCount } from '../livemap/postControl.js';
import { exactCommandTime } from './fieldReply.js';

/** A tape entry, a distress signal, a dispatch and arrival are separate facts.
 * Use the issuing side's dated receipt, never a future player order. */
export function describeCall(
  world: BattleSimulation,
  side: ArmyId,
  r: Reinforcement,
  counts?: readonly CallCount[],
) {
  if (world.formations[r.unit]?.armyId !== side || r.at > world.tick) return '';
  const post = SUPPLY_POSTS[r.post].name;
  const witness = r.signal && world.formations[r.signal.unit];
  if (r.signal && (!witness || witness.armyId !== side || r.signal.tick > world.tick)) return '';
  const count = counts?.find(
    (c) => c.source === r.source && c.tick === r.signal?.tick && c.unit === r.unit && c.post === r.post,
  );
  const prior = count && count.inside > 0 ? count.inside + ' of ' + count.people + ' already inside. ' : '';
  const call =
    r.signal && witness
      ? post +
        ' called at ' +
        exactCommandTime(r.signal.tick) +
        ' · ' +
        r.signal.left +
        ' of ' +
        witness.initialCount +
        ' defenders left. ' +
        prior
      : '';
  switch (r.status) {
    case 'waiting':
      return 'Under command. Waiting for a group at ' + post + ' to lose 20%.';
    case 'called':
      return call + 'Awaiting dispatch.';
    case 'sent':
      return call + r.sent + ' sent. Watching for arrivals.';
    case 'arrived':
      if (r.signal && r.at === r.signal.tick + 1)
        return call + 'First count after orders · ' + r.inside + ' of ' + r.sent + ' at the post.';
      return call + r.inside + ' of ' + r.sent + ' reached the post by ' + exactCommandTime(r.at) + '.';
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
