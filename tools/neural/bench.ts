import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { playPair, type PairResult, type Player } from './match.js';
import { summarize } from './summary.js';
import { parseModel } from '../../packages/simulation-core/src/v3/neural/network.js';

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
function player(value: string) {
  if (
    value === 'fair' ||
    value === 'full-board' ||
    value === 'release-only' ||
    value === 'release-then-fair' ||
    value === 'fair-after-release'
  )
    return { controller: value as Player, identity: value };
  const bundled = value === 'neural-v1' || value === 'zero-memory';
  const file = readFileSync(
    bundled ? new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url) : value,
  );
  const model = parseModel(JSON.parse(file.toString()));
  const controller: Player = bundled ? value : model;
  const mode = value === 'zero-memory' ? value : 'neural-v1';
  return {
    controller,
    identity: { mode, sha256: createHash('sha256').update(file).digest('hex') },
  };
}
const candidate = player(values.candidate),
  opponent = player(values.opponent);
const config = {
  first,
  pairs,
  ids,
  candidate: candidate.identity,
  opponent: opponent.identity,
};
type Job = { id: string; seed: number };
const play = (job: Job) => playPair(job.id, job.seed, candidate.controller, opponent.controller);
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
