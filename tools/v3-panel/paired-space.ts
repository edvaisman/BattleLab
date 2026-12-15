import assert from 'node:assert/strict';
import type { SpaceRow } from './space.js';

const fields = ['ally', 'shared', 'mixed', 'far', 'same', 'other', 'inside', 'error'] as const;
type Metric = (typeof fields)[number];
type Reading = Pick<SpaceRow, Metric | 'n' | 't' | 'id' | 'order' | 'stuck'>;
type Weight = { sample: Reading; weight: number };
function index(rows: Reading[]) {
  const records = new Map<string, Reading>();
  for (const row of rows) {
    assert(Number.isSafeInteger(row.id) && row.id >= 0 && Number.isSafeInteger(row.t) && row.t > 0);
    const k = row.t + ':' + row.id;
    assert(!records.has(k), 'Duplicate group-second');
    assert(Number.isSafeInteger(row.n) && row.n > 0);
    for (const field of fields) {
      const v = row[field];
      assert(
        Number.isFinite(v) &&
          v >= 0 &&
          (field === 'error' ? v <= 50 * row.n : Number.isSafeInteger(v) && v <= row.n),
      );
    }
    assert(row.ally + row.same + row.other <= row.far);
    records.set(k, row);
  }
  return records;
}

function summarize(items: Weight[]) {
  const members = items.reduce((n, w) => n + w.weight, 0);
  const rates = {} as Record<Metric, number | null>;
  for (const field of fields) {
    const count = items.reduce((n, { sample, weight }) => n + (sample[field] * weight) / sample.n, 0);
    rates[field] = members ? Math.round((count / members) * 1e6) / 1e6 : null;
  }
  return { seconds: items.length, members, stalled: items.filter((a) => a.sample.stuck).length, ...rates };
}
const byMembers = (sample: Reading) => ({ sample, weight: sample.n });
export function allSpace(rows: Reading[]) {
  index(rows);
  return summarize(rows.map(byMembers));
}
export function matchedSpace(before: Reading[], after: Reading[]) {
  const left = index(before),
    right = index(after);
  const pairs: [Weight[], Weight[]] = [[], []];
  for (const [k, a] of left) {
    const b = right.get(k);
    if (!b) continue;
    const weight = Math.min(a.n, b.n);
    pairs[0].push({ sample: a, weight });
    pairs[1].push({ sample: b, weight });
  }
  const complete = [before, after].map((rows) => rows.map(byMembers));
  return {
    matched: pairs.map(summarize),
    approach: pairs.map((rows) => summarize(rows.filter((r) => r.sample.t <= 120))),
    later: pairs.map((rows) => summarize(rows.filter((r) => r.sample.t > 120))),
    all: complete.map(summarize),
    reform: complete.map((rows) => summarize(rows.filter((r) => r.sample.order === 'reform'))),
  };
}
