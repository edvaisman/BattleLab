import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { buildPage, type Findings, type Decision } from './build.js';

const { values } = parseArgs({
  options: {
    evidence: { type: 'string', default: 'benchmarks/behavior' },
    tracks: { type: 'string', default: 'test-results/occupancy' },
    pictures: { type: 'string' },
    queue: { type: 'string' },
    out: { type: 'string', default: 'test-results/fortress.html' },
  },
});
const dir = values.evidence;
function load<K extends keyof Findings>(key: K): Findings[K] {
  const summary = JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8'));
  const raw = readFileSync(join(dir, key + '.ndjson'));
  if (summary.sha256 !== createHash('sha256').update(raw).digest('hex'))
    throw Error('Verify the evidence for ' + key);
  return summary.data;
}
const decision: Decision = JSON.parse(readFileSync(join(dir, 'decision.json'), 'utf8'));
const html = buildPage(
  {
    release: load('release'),
    court: load('court'),
    occupancy: load('occupancy'),
    order: load('order'),
    scale: load('scale'),
    fixed: load('fixed'),
    passage: load('passage'),
    front: load('front'),
    refresh: load('refresh'),
    strength: load('strength'),
    crossings: load('crossings'),
    spacing: load('spacing'),
  },
  decision,
  dir,
  values.tracks,
  values.pictures,
  values.queue,
);
writeFileSync(values.out, html);
console.log('Offline study', values.out, Buffer.byteLength(html), 'bytes');
