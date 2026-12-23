/** Read only the General's ordinary fair-reports argument. No commander
 * memory, rollout labels, scenario name, seed or opponent policy enter here. */
import assert from 'node:assert/strict';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import { postFor, free } from '../../../packages/simulation-core/src/v3/chain/board.js';

export const STATE = 80,
  ACTION = 112;
export type Input = Parameters<Council['pick']>;
const bit = (x: unknown) => (x ? 1 : 0);
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
// Bound every coordinate and use the exact same signed bytes for replay
// and in-battle inference. A zero row denotes missing history.
function bytes(width: number, x: number[]) {
  assert.equal(x.length, width);
  assert(x.every(Number.isFinite));
  return Int8Array.from(x, (v) => Math.round(127 * Math.max(-1, Math.min(1, v))));
}
export function encodeVote(args: Input, lastTick: number) {
  const [b, slot, duty, units, menu] = args;
  const v = b.v;
  assert(slot === -1 && duty === 'continue' && menu.length > 1 && lastTick >= 0 && v.tick > lastTick);
  assert(v.vision === 'fair-reports');
  const { context, groups, plans } = observe(b, slot, duty, units, menu);
  const all = units.map((_, i) => i);
  const pool = (which: number[]) => groups[0].map((_, k) => avg(which.map((i) => groups[i][k])));
  const known = new Set(units.map((g) => g.index));
  const reports = v.dispatches.filter((r) => known.has(r.source));
  const state = bytes(STATE, [
    ...context,
    ...pool(all),
    bit(lastTick > 0),
    (v.tick - lastTick) / 1200,
    bit(b.contact && b.contact.received > lastTick),
    reports.filter((d) => d.arrives > lastTick).length / 4,
    bit(reports.some((d) => d.cause === 'partner')),
    bit(reports.some((d) => d.cause === 'withdrawal')),
    bit(reports.some((d) => d.cause === 'empty')),
    bit(reports.some((d) => d.cause === 'blocked')),
  ]);
  const actions = menu.map((p, j) => {
    assert('focus' in p && 'transfers' in p);
    const focus = p.focus;
    const z = focus < 0 ? undefined : v.zones[postFor(b, focus)];
    const ids = all.filter(
      (i) => focus < 0 || units[i].sector === focus || p.transfers.some((t) => t.unit === units[i].index),
    );
    const local = ids.map((i) => units[i]);
    const heard = reports.filter((d) => local.some((u) => u.index === d.source));
    const time = (i: number) => v.tick - units[i].lastAssigned;
    const distance = (i: number) => Math.hypot(units[i].goal.x - units[i].x, units[i].goal.z - units[i].z);
    const frac = (pred: (i: number) => boolean) => avg(ids.map((i) => bit(pred(i))));
    return bytes(ACTION, [
      ...plans[j],
      ...pool(ids),
      frac((i) => free(units[i])),
      frac((i) => units[i].committed),
      frac((i) => units[i].available),
      frac((i) => distance(i) <= 12),
      frac((i) => time(i) < 400),
      frac((i) => units[i].lastAssigned > lastTick),
      frac((i) => units[i].lastDuty === 'press'),
      frac((i) => units[i].lastDuty === 'protect'),
      avg(ids.map((i) => Math.min(1, distance(i) / (30 * Math.max(0.1, units[i].pace))))),
      z ? avg(local.map((u) => Math.min(1, Math.hypot(z.x - u.x, z.z - u.z) / 180))) : 0,
      z ? z.radius / 120 : 0,
      bit(z),
      bit(heard.some((d) => d.arrives > lastTick)),
      bit(heard.some((d) => d.cause === 'withdrawal')),
      bit(heard.some((d) => d.cause === 'empty')),
      bit(heard.some((d) => d.cause === 'partner')),
    ]);
  });
  return { state, actions };
}
export function pack(rows: Int8Array[]) {
  return Buffer.concat(rows.map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))).toString('base64');
}
