/** A view of one field command, independent of the engine or outcome.
 * Membership joins are resolved here. The predictor gets neither names,
 * numeric IDs, scenario/seat labels nor the policy's selected index. */
import assert from 'node:assert/strict';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import { initial } from '../../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { methods, type Formation } from '../../../packages/simulation-core/src/v3/chain/types.js';
import type { Task } from '../../../packages/simulation-core/src/v3/fieldState.js';

export type Pick = Parameters<Council['pick']>;
export type Features = {
  context: number[];
  members: number[][];
  plans: number[][][];
};
const tasks: Task[] = ['secure', 'support', 'wing', 'reserve', 'relieve', 'rally'];
const flag = (x: unknown) => (x ? 1 : 0);
function vector(width: number, x: number[]) {
  assert.equal(x.length, width);
  assert(x.every(Number.isFinite));
  return x.map((t) => Math.max(-1, Math.min(t, 1)));
}

export function describe(args: Pick): Features {
  const [board, slot, duty, units, menu, prior] = args;
  const v = board.v;
  assert(v.vision === 'fair-reports' && slot >= 0 && units.length && menu.length >= 2);
  // Reuse the certified group and context channels only. Do not use its
  // pooled plan row, which has a one-hot tactic identifier.
  const { context, groups } = observe(board, slot, duty, units, menu);
  const sight = v.groups.find((g) => g.relation === 'other');
  function features(
    u: Formation,
    x: number,
    z: number,
    post: number,
    task: Task,
    method: string | undefined,
    link?: Formation,
  ) {
    const area = v.zones[post];
    const centerX = area?.x ?? 0,
      centerZ = area?.z ?? 0;
    const h = Math.max(1, area?.radius ?? 25);
    const side = Math.sign(u.homeZ - centerZ) || 1;
    const distance = Math.hypot(x - u.x, z - u.z);
    const speed = Math.max(0.1, u.pace);
    return vector(32, [
      ...tasks.map((t) => flag(t === task)),
      ...methods.map((m) => flag(m === method)),
      (x - u.x) / 180,
      (side * (z - u.z)) / 180,
      distance / 180,
      distance / (speed * 30),
      (x - centerX) / h,
      (side * (z - centerZ)) / h,
      Math.hypot(x - centerX, z - centerZ) / (h * 2),
      flag(area?.leader === 'own'),
      flag(area?.leader === 'other'),
      flag(post !== u.post),
      flag(link),
      link ? Math.hypot(link.x - u.x, link.z - u.z) / 180 : 0,
      link ? Math.hypot(link.x - x, link.z - z) / 180 : 0,
      link?.energy ?? 0,
      sight ? Math.hypot(x - sight.x, z - sight.z) / 180 : 0,
      sight ? Math.hypot(u.x - sight.x, u.z - sight.z) / 180 : 0,
      Math.hypot(x - u.goal.x, z - u.goal.z) / 120,
      flag(distance <= 12),
    ]);
  }
  const members = units.map((u, i) => {
    const requests = v.dispatches.filter((r) => r.source === u.index);
    return vector(80, [
      ...groups[i],
      ...features(
        u,
        u.goal.x,
        u.goal.z,
        u.post,
        u.assignment,
        u.method,
        units.find((t) => t.id === u.partner),
      ),
      ...(['pressure', 'losses', 'blocked', 'empty', 'withdrawal', 'partner'] as const).map((c) =>
        flag(requests.some((r) => r.cause === c)),
      ),
      flag(u.available),
      flag(u.committed),
    ]);
  });
  const plans = menu.map((p) => {
    assert('orders' in p);
    const byID = new Map(p.orders.map((o) => [o.groupIndex, o]));
    assert(
      byID.size === p.orders.length && p.orders.every((a) => units.some((u) => u.index === a.groupIndex)),
    );
    return units.map((u, i) => {
      const next = byID.get(u.index);
      if (!next) return vector(36, [...members[i].slice(40, 72), 0, 0, 0, 0]);
      const current = Math.hypot(u.x - u.goal.x, u.z - u.goal.z);
      const proposed = Math.hypot(u.x - next.x, u.z - next.z);
      return vector(36, [
        ...features(
          u,
          next.x,
          next.z,
          next.post,
          next.task,
          next.method,
          units.find((t) => t.index === next.partner),
        ),
        1,
        flag(next.releaseReserve),
        flag(u.assignment !== next.task),
        (proposed - current) / 120,
      ]);
    });
  });
  return { context: vector(56, [...context, ...(prior ?? initial(slot))]), members, plans };
}
