import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { movement } from '../command-chain/transfer.js';
import { source } from './model.js';
import { diagnostic } from './transfers.js';
import type { play } from './match.js';

type Game = ReturnType<typeof play>;
type Triplet = ReturnType<typeof diagnostic>;
const [folder, from = '0', stride = '1'] = process.argv.slice(2);
const archive = 'benchmarks/v3/titan-trial/';
const target = archive + 'transfers.jsonl';
const read = (p: string) =>
  readFileSync(p, 'utf8')
    .trimEnd()
    .split('\n')
    .map((x) => JSON.parse(x));
const roster: { board: string; seed: number; titanSeat: 0 | 1; opponent: string }[] = JSON.parse(
  readFileSync(source + 'titan-reported.json', 'utf8'),
);
const subset = roster.flatMap((r, i) => (r.opponent === 'neural-v2' ? [i] : []));
assert.equal(subset.length, 18);
function check(r: Triplet, g: Game) {
  assert.deepEqual([r.id, r.seed, r.seat], [g.id, g.seed, g.seat]);
  assert.equal(r.original.digest, g.digest);
  assert.deepEqual(r.original.control, g.control);
  assert.equal(r.original.winner, g.winner);
  assert.equal(r.original.orders, g.orders[g.seat]);
  assert.equal(r.original.shifts, g.counts[g.seat].transfers);
  assert.equal(r.always.shifts, 0);
  for (const a of [r.original, r.once, r.always]) {
    assert(a.moves.length === a.shifts && a.winner >= 0 && a.winner <= 2 && a.control.length === 2);
  }
  if (r.event) {
    assert.deepEqual(r.once.changes, [r.event.tick]);
    assert.equal(r.always.changes[0], r.event.tick);
    assert.deepEqual(r.once.firstOrders, r.always.firstOrders);
    assert(
      r.event.plan.transfers.some((t) => t.from >= 0) &&
        r.event.substitute.transfers.every((t) => t.from < 0),
    );
    assert(r.original.moves.some((m) => m.tick === r.event!.tick));
    for (const pos of [r.onceMotion, r.alwaysMotion]) if (pos) assert(pos.tick >= r.event.tick);
  } else {
    assert.equal(r.original.shifts, 0);
    assert.deepEqual(r.original, r.once);
    assert.deepEqual(r.original, r.always);
    assert(!r.onceMotion && !r.alwaysMotion);
  }
}
const part = Number(from),
  parts = Number(stride);
assert(Number.isSafeInteger(part) && part >= 0 && Number.isSafeInteger(parts) && parts > part && parts <= 18);
const results: Game[] | undefined = existsSync(archive + 'replay.jsonl')
  ? read(archive + 'replay.jsonl')
  : undefined;
const cache = folder && join(folder, 'transfers');
if (cache) mkdirSync(cache, { recursive: true });
const replay = folder ? undefined : (read(target) as Triplet[]);
if (replay) assert.equal(replay.length, subset.length);
const all: Triplet[] = [];
for (const [i, n] of subset.entries()) {
  if (i % parts !== part) continue;
  const file = String(n).padStart(3, '0') + '.json';
  const game: Game = results ? results[n] : JSON.parse(readFileSync(join(folder, 'replay', file), 'utf8'));
  const spec = roster[n];
  assert.deepEqual(
    [game.id, game.seed, game.seat, game.opponent, game.team],
    [spec.board, spec.seed, spec.titanSeat, 'neural-v2', 'titan'],
  );
  const path = cache && join(cache, file);
  const row: Triplet = replay
    ? replay[i]
    : existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : diagnostic(game);
  check(row, game);
  if (path && !existsSync(path)) {
    writeFileSync(path + '.pending', JSON.stringify(row) + '\n');
    renameSync(path + '.pending', path);
  }
  all.push(row);
  console.log(
    i,
    game.id,
    game.seed,
    game.seat,
    row.event?.tick ?? 'null',
    row.original.winner,
    row.once.winner,
    row.always.winner,
  );
}
if (parts === 1) {
  assert.equal(all.filter((x) => !x.event).length, 5);
  for (const k of ['original', 'once', 'always'] as const) {
    const score = (x: Triplet, b: typeof k | 'original') =>
      x[b].winner === x.seat ? 1 : x[b].winner === 2 ? 0.5 : 0;
    const scorelines = all.map((x) => score(x, k));
    const deltas = all.map((x) => score(x, k) - score(x, 'original'));
    const margin = all.map((x) => x[k].control[x.seat] - x[k].control[1 - x.seat]);
    console.log(k, {
      wdl: [1, 0.5, 0].map((v) => scorelines.filter((a) => a === v).length),
      gained: deltas.filter((a) => a > 0).length,
      lost: deltas.filter((a) => a < 0).length,
      marginSeconds: margin.reduce((n, x) => n + x, 0) / all.length / 20,
      ordersChanged: all.filter((x) => x[k].orders !== x.original.orders).length,
      movedDifferently:
        k === 'original' ? 0 : all.filter((x) => x[k === 'once' ? 'onceMotion' : 'alwaysMotion']).length,
      transfers: movement(all.flatMap((x) => x[k].moves)),
    });
  }
  const data = all.map((x) => JSON.stringify(x) + '\n').join('');
  if (existsSync(target)) assert.equal(readFileSync(target, 'utf8'), data);
  else writeFileSync(target, data);
}
