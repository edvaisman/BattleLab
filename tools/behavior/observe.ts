import { appendFileSync, readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { studyHash } from './source.js';
import { label, observationDesign, observeOccupancy, series } from './occupancy.js';

const { values } = parseArgs({
  options: { dir: { type: 'string', default: 'test-results/occupancy' }, tracks: { type: 'boolean' } },
});
const jobs = observationDesign();
const root = values.dir;
mkdirSync(root, { recursive: true });
const path = join(root, values.tracks ? 'tracks.ndjson' : 'occupancy.ndjson');
const header = JSON.stringify({ series, hash: studyHash(), node: process.version });
const done = new Set<string>();
if (existsSync(path)) {
  const [meta, ...lines] = readFileSync(path, 'utf8').trimEnd().split('\n');
  if (header !== meta) throw Error('Resume requires the same build');
  for (const row of lines) done.add(label(JSON.parse(row)));
} else appendFileSync(path, header + '\n', { flag: 'wx' });
for (const [i, job] of jobs.entries()) {
  const id = label(job);
  if (done.has(id) || (values.tracks && i >= 7)) continue;
  const { summary, recorder } = observeOccupancy(job);
  if (recorder) {
    const name = join(root, id.replaceAll('/', '-'));
    writeFileSync(name + '.json', JSON.stringify(recorder.info) + '\n');
    writeFileSync(name + '.bin.gz', gzipSync(Buffer.concat(recorder.frames), { level: 9 }));
  }
  appendFileSync(path, JSON.stringify(summary) + '\n');
  console.log(
    i + 1,
    jobs.length,
    id,
    summary.ticks / 20,
    summary.winner,
    summary.maxOutside,
    summary.end,
    summary.digest,
  );
}
