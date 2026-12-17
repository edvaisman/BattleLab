import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { playPair, type PairResult, type Player } from './match.js';
import { summarize } from './summary.js';
import { parseModel } from '../../packages/simulation-core/src/v3/neural/network.js';
import shipped from '../../packages/simulation-core/src/v3/neural/weights.json';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pairs: { type: 'string', default: '1' },
    first: { type: 'string', default: '10000000' },
    workers: { type: 'string', default: '1' },
    out: { type: 'string' },
    candidate: { type: 'string', default: 'neural-v1' },
    opponent: { type: 'string', default: 'fair' },
  },
});
const pairs = Number(values.pairs),
  first = Number(values.first),
  workers = Number(values.workers);
assert([pairs, first, workers].every((n) => Number.isSafeInteger(n) && n > 0) && first + pairs <= 2 ** 32);
const ids = positionals.length ? positionals : ['v3_district'];
assert.equal(new Set(ids).size, ids.length);
function player(value: string): Player {
  if (value === 'neural-v1' || value === 'fair' || value === 'full-board') return value;
  return parseModel(JSON.parse(readFileSync(value, 'utf8')));
}
const candidate = player(values.candidate),
  opponent = player(values.opponent);
// With an offline override all neural sides use the same sampling seam.
const custom = typeof candidate === 'object' || typeof opponent === 'object';
const resolve = (p: Player) => (custom && p === 'neural-v1' ? parseModel(shipped) : p);
function identity(p: Player) {
  if (p === 'fair' || p === 'full-board') return p;
  const model = p === 'neural-v1' ? parseModel(shipped) : p;
  return { mode: 'neural-v1', sha256: createHash('sha256').update(JSON.stringify(model)).digest('hex') };
}
const config = { first, pairs, ids, candidate: identity(candidate), opponent: identity(opponent) };
type Job = { id: string; seed: number };
const play = (job: Job) => playPair(job.id, job.seed, resolve(candidate), resolve(opponent));
if (process.send) {
  process.on('message', (j: Job) => process.send!(play(j)));
} else {
  const out = values.out;
  if (out) mkdirSync(out, { recursive: true });
  const jobs = ids.flatMap((id) => Array.from({ length: pairs }, (_, i) => ({ id, seed: first + i })));
  const rows: PairResult[] = [];
  const save = (row: PairResult) => {
    rows.push(row);
    if (rows.length % 10 === 0) console.error(rows.length + '/' + jobs.length + ' pairs');
  };
  if (workers === 1 || jobs.length === 1) {
    for (const job of jobs) save(play(job));
  } else {
    let next = 0;
    const children = Array.from({ length: Math.min(workers, jobs.length) }, () =>
      fork(fileURLToPath(import.meta.url), process.argv.slice(2)),
    );
    try {
      await Promise.all(
        children.map(
          (child) =>
            new Promise<void>((resolve, reject) => {
              const send = () => {
                if (next < jobs.length) child.send(jobs[next++]);
                else child.disconnect();
              };
              child.on('message', (row: PairResult) => {
                save(row);
                send();
              });
              child.on('error', reject);
              child.on('exit', (code) =>
                code === 0 ? resolve() : reject(new Error('Match worker exited: ' + code)),
              );
              send();
            }),
        ),
      );
    } finally {
      for (const child of children) if (child.connected) child.kill();
    }
  }
  assert.equal(rows.length, jobs.length);
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id) || a.seed - b.seed);
  const results = ids.map((id) => summarize(rows.filter((r) => r.id === id)));
  const report = JSON.stringify({ config, results }, null, 2) + '\n';
  if (out) {
    writeFileSync(out + '/pairs.jsonl', rows.map((row) => JSON.stringify(row) + '\n').join(''));
    writeFileSync(out + '/summary.json', report);
  }
  console.log(report);
}
