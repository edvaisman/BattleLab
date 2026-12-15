import { cpus } from 'node:os';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { design, key, runRelease, seedSet } from './release.js';
import { studyHash } from './source.js';

const { values } = parseArgs({
  options: {
    dir: { type: 'string', default: 'test-results/balance' },
    shard: { type: 'string', default: '0/1' },
    seeds: { type: 'string', default: '64' },
    filter: { type: 'string', default: '' },
    series: { type: 'string', default: 'fortress/v1/confirm' },
  },
});
if (!/^\d+\/\d+$/.test(values.shard)) throw Error('Use zero-based shard i/n');
const [index, count] = values.shard.split('/').map(Number);
if (index >= count || count > 10000) throw Error('Invalid shard');
const cases = design(seedSet(Number(values.seeds), values.series))
  .filter((c) => key(c).includes(values.filter))
  .filter((_, i) => i % count === index);
if (!cases.length) throw Error('No matching cases');
mkdirSync(values.dir, { recursive: true });
const file = join(values.dir, 'runs-' + index + '-of-' + count + '.ndjson');
const meta = {
  kind: 'v21',
  hash: studyHash(),
  node: process.version,
  cpu: cpus()[0].model,
  series: values.series,
  shard: values.shard,
};
const done = new Set<string>();
if (existsSync(file)) {
  const [header, ...rows] = readFileSync(file, 'utf8').trimEnd().split('\n');
  if (header !== JSON.stringify(meta))
    throw Error('Resume requires identical code and environment. Use a fresh output directory.');
  for (const line of rows) done.add(key(JSON.parse(line)));
} else appendFileSync(file, JSON.stringify(meta) + '\n', { flag: 'wx' });
for (const [i, job] of cases.entries()) {
  if (done.has(key(job))) continue;
  const result = runRelease(job);
  appendFileSync(file, JSON.stringify(result) + '\n');
  console.log(i + 1, cases.length, key(job), result.winner, result.ticks / 20, result.hud, result.ms);
}
