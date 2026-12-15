import { mkdirSync, appendFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { recipe } from './arena.js';
import { version, nativeSession } from './native.js';
import { digest, paradeSeed } from './parade.js';
import { passageBrowser, passageNative } from './passage.js';
import { measurePassage, passageDesign, type PassageResult } from './measure-passage.js';
import {
  passageBytes,
  trackName,
  readMotion,
  validateMotion,
  recordPassage,
  passageReport,
} from './passage-evidence.js';
import { readLines } from './examples.js';
import { studyHash } from './source.js';

const { values } = parseArgs({
  options: {
    engine: { type: 'string' },
    dir: { type: 'string', default: 'test-results/passage' },
    verify: { type: 'boolean' },
  },
});
const plan = passageDesign();
const meta = {
  series: 'passage/v1',
  node: process.version,
  cpu: cpus()[0].model,
  hash: studyHash(),
  recoil: version,
  seed: paradeSeed,
  protocol: digest(plan),
};
mkdirSync(values.dir, { recursive: true });
const file = join(values.dir, 'passage.ndjson');
let rows: PassageResult[] = [];
if (existsSync(file)) {
  const [header, ...completed] = readLines<PassageResult>(file);
  if (digest(header) !== digest(meta) || completed.some((r, i) => trackName(r) !== trackName(plan[i])))
    throw Error('Restart requires identical exercise sequence and environment');
  rows = completed;
} else if (!values.verify && values.engine) appendFileSync(file, JSON.stringify(meta) + '\n', { flag: 'wx' });
if (values.verify) {
  for (const row of rows) if (row.ok) validateMotion(row, readMotion(values.dir, row));
} else {
  if (!values.engine) throw Error('Use --engine or --verify');
  const native = nativeSession(values.engine, { wide: true });
  try {
    for (const job of plan.slice(rows.length)) {
      const { count, face, engine } = job;
      const tag = trackName(job);
      console.log('Starting', rows.length + 1, plan.length, tag);
      let row: PassageResult;
      try {
        const bytes = Buffer.alloc(passageBytes(count));
        const raw =
          engine === 'recoil'
            ? native.run(recipe(paradeSeed, face === 'timed' ? 'intact' : face), 1, count)
            : null;
        if (raw) writeFileSync(join(values.dir, tag + '.native.gz'), gzipSync(raw.log));
        const samples = raw ? passageNative(count, face, raw.log) : passageBrowser(count, face);
        const motion = measurePassage(count, face, recordPassage(samples, bytes));
        writeFileSync(join(values.dir, tag + '.bin.gz'), gzipSync(bytes));
        row = { ...job, ok: true, motion, atlas: raw?.atlas ?? false };
        validateMotion(row, readMotion(values.dir, row));
        console.log(
          tag,
          motion.entered,
          motion.three,
          motion.ten,
          motion.violations,
          motion.hash.slice(0, 12),
        );
      } catch (e) {
        console.error(tag, e);
        const error =
          e instanceof Error ? e.message.split('\n')[0].replace(/[^ ]*\/[^ ]*/g, '[path]') : 'Unknown error';
        row = { ...job, ok: false, error };
      }
      appendFileSync(file, JSON.stringify(row) + '\n');
      rows.push(row);
    }
  } finally {
    native.close();
  }
}
const summary = passageReport(rows);
console.log(
  'Checked',
  rows.length,
  'complete',
  rows.filter((r) => r.ok).length,
  'identical pairs',
  summary.filter((s) => s.same).length,
);
if (summary.some((s) => !s.same)) process.exitCode = 1;
