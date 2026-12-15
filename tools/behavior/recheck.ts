import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { courtRows } from './analysis.js';
import { courtDesign, describe } from './court-design.js';
import { readLines, checkedFrames, examples, exampleFrames } from './examples.js';
import type { Execution } from './court.js';
const { values } = parseArgs({
  options: {
    dir: { type: 'string' },
    out: { type: 'string', default: 'benchmarks/behavior' },
    sample: { type: 'boolean' },
  },
});
if (values.dir) {
  const [, ...rows] = readLines<Execution>(join(values.dir, 'court.ndjson'));
  const selected = values.sample ? examples : courtDesign(32);
  if (!values.sample) courtRows(rows);
  let frames = 0;
  const packets = [];
  for (const job of selected) {
    const id = describe(job),
      file = join(values.dir, 'frames', id);
    const trace = job.engine === 'recoil' ? readFileSync(file + '.native.gz').toString('base64') : undefined;
    const rebuilt = checkedFrames(job, rows, trace);
    const saved = gunzipSync(readFileSync(file + '.json.gz'), { maxOutputLength: 5 * 1024 * 1024 });
    if (JSON.stringify(rebuilt) !== saved.toString('utf8')) throw Error('Original sample mismatch ' + id);
    frames += rebuilt.length;
    if (trace && examples.some((j) => describe(j) === id)) packets.push({ id, trace });
  }
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, 'examples.ndjson'), packets.map((x) => JSON.stringify(x)).join('\n') + '\n');
  console.log('Full observations matched', selected.length, 'trials', frames, 'frames');
} else {
  const matches = exampleFrames(values.out);
  console.log('Verified example replays', Object.keys(matches).length, 'trials');
}
