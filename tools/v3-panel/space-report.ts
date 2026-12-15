import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { matchedSpace } from './paired-space.js';
import type { SpaceRow } from './space.js';

type Group = {
  id: number;
  name: string;
  side: number;
  specialist: boolean;
  role: string;
  n: number;
  samples: number;
  durable: number;
  timeout: number;
  reforms: number;
  arrived: number;
  inner: number;
  close: number;
  firstPlay: number;
  firstVisit: number;
  spent: number;
  formed: number;
};
type Stats = {
  arrived: number;
  inner: number;
  gateSeconds: number;
  durable: number;
  orders: number;
  timeouts: number;
  formed: number;
  samples: number;
};
type Run = {
  summary: {
    scenarioHash: string;
    revision: number;
    setup: string;
    digest: string;
    failures: object;
    tick: number;
    winner: number;
    reason: string;
    ordinary: Stats[];
    totals: Stats;
  };
  people: Group[];
  rows: SpaceRow[];
};

function read(path: string) {
  const data = readFileSync(path);
  const { summary, people, rows } = JSON.parse(data.toString('utf8')) as Run;
  const hash = createHash('sha256').update(data).digest('hex');
  assert.deepEqual(summary.failures, {});
  assert.equal(
    people.reduce((n, g) => n + g.n, 0),
    10000,
  );
  const roster = people.map(({ id, name, side, specialist, role, n }) => ({
    id,
    name,
    side,
    specialist,
    role,
    n,
  }));
  const counts = people.map(() => 0);
  for (const row of rows) {
    assert(row.t * 20 <= summary.tick && people[row.id]?.id === row.id && row.n <= people[row.id].n);
    assert.equal(
      Object.values(row.who).reduce((s, n) => s + n, 0),
      row.ally,
    );
    for (const key of Object.keys(row.who))
      assert(Number(key) !== row.id && people[Number(key)].side === people[row.id].side);
    counts[row.id]++;
  }
  for (const g of people) {
    assert.equal(counts[g.id], g.samples);
    if (g.specialist) {
      assert.equal(g.close, 0);
      assert(g.spent > 0);
      if (g.role === 'support') assert.equal(g.arrived, 0);
    }
  }
  return { summary, people, roster, hash, rows };
}

const [before, after, out] = process.argv.slice(2);
assert(before && after, 'Supply two --space files and optionally an output path');
const a = read(before),
  b = read(after);
assert.deepEqual(a.roster, b.roster);
assert.equal(a.summary.scenarioHash, b.summary.scenarioHash);
assert.equal(a.summary.setup, b.summary.setup);
assert(a.summary.revision < b.summary.revision);
const pair = (select: (g: Group) => boolean) =>
  matchedSpace(
    a.rows.filter((r) => select(a.people[r.id])),
    b.rows.filter((r) => select(b.people[r.id])),
  );
const teams = [0, 1].map((side) => pair((g) => g.side === side && !g.specialist));
const runs = [a, b].map(({ hash, summary: s, people }) => ({
  hash,
  revision: s.revision,
  digest: s.digest,
  tick: s.tick,
  winner: s.winner,
  reason: s.reason,
  gateSeconds: s.totals.gateSeconds,
  ordinary: s.ordinary,
  specialists: people
    .filter((g) => g.specialist)
    .map(({ id, spent, close, arrived, firstPlay, firstVisit }) => ({
      id,
      spent,
      close,
      arrived,
      firstPlay,
      firstVisit,
    })),
}));
const groups = a.roster
  .filter((g) => !g.specialist)
  .map(({ id, name, side }) => ({
    id,
    name,
    side,
    matched: pair((g) => g.id === id).matched,
    game: [a, b].map((r) => {
      const { reforms, durable, timeout, inner, arrived, formed, samples } = r.people[id];
      return { reforms, durable, timeout, inner, arrived, formed, samples };
    }),
  }));
const report = {
  version: 1,
  setup: a.summary.setup,
  scenarioHash: a.summary.scenarioHash,
  runs,
  teams,
  groups,
};
if (out) writeFileSync(out, JSON.stringify(report) + '\n', { flag: 'wx' });
const show = (n: number | null) => (n === null ? '—' : n.toFixed(3));
console.table(
  teams[0].matched.map((r, i) => ({
    rule: runs[i].revision,
    seconds: r.seconds,
    n: r.members,
    contested: show(r.ally),
    shared: show(r.shared),
    mixed: show(r.mixed),
    gap: show(r.far),
    error: show(r.error),
    idle: r.stalled,
    reform: show(teams[0].reform[i].ally),
    lasting: runs[i].ordinary[0].durable,
    of: runs[i].ordinary[0].orders,
    expired: runs[i].ordinary[0].timeouts,
    inner: runs[i].ordinary[0].inner,
    gate: runs[i].gateSeconds,
  })),
);
