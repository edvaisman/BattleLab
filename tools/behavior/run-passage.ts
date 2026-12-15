import { mkdirSync, appendFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { recipe } from './arena.js';
import { version, nativeSession } from './native.js';
import { digest, paradeSeed } from './parade.js';
import { passageBrowser, passageNative } from './passage.js';
import { measurePassage, type PassageResult } from './measure-passage.js';
import {
  passageBytes,
  trackName,
  readMotion,
  validateMotion,
  recordPassage,
  passageReport,
  passagePlan,
  verifyRefresh,
} from './passage-evidence.js';
import { readLines } from './examples.js';
import { studyHash } from './source.js';

const { values } = parseArgs({
  options: {
    engine: { type: 'string' },
    front: { type: 'boolean' },
    refresh: { type: 'boolean' },
    dir: { type: 'string', default: 'test-results/passage' },
    verify: { type: 'boolean' },
  },
});
if (values.front && values.refresh) throw Error('Choose one diagnostic at a time');
const check = values.front ? 'front' : values.refresh ? 'refresh' : 'paired';
const plan = passagePlan(check);
const root = check === 'paired' ? values.dir : join(values.dir, check);
const meta = {
  series: check === 'paired' ? 'passage/v1' : 'passage/v1/' + check,
  node: process.version,
  cpu: cpus()[0].model,
  hash: studyHash(),
  recoil: values.front ? null : version,
  seed: paradeSeed,
  protocol: digest(plan),
};
mkdirSync(root, { recursive: true });
const file = join(root, (check === 'paired' ? 'passage' : check) + '.ndjson');
let rows: PassageResult[] = [];
if (existsSync(file)) {
  const [header, ...completed] = readLines<PassageResult>(file);
  if (digest(header) !== digest(meta) || completed.some((r, i) => trackName(r) !== trackName(plan[i])))
    throw Error('Restart requires identical exercise sequence and environment');
  rows = completed;
} else if (!values.verify && (values.engine || values.front))
  appendFileSync(file, JSON.stringify(meta) + '\n', { flag: 'wx' });
if (values.verify) {
  for (const row of rows) if (row.ok) validateMotion(row, readMotion(root, row));
} else {
  if (!values.engine && !values.front) throw Error('Use --engine, --front or --verify');
  const native = values.front ? null : nativeSession(values.engine!, { wide: true, refresh: values.refresh });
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
            ? native!.run(recipe(paradeSeed, face === 'timed' ? 'intact' : face), 1, count)
            : null;
        if (raw) writeFileSync(join(root, tag + '.native.gz'), gzipSync(raw.log));
        const samples = raw
          ? passageNative(count, face, raw.log)
          : passageBrowser(count, face, undefined, values.front ? 'front' : 'corridor');
        const motion = measurePassage(count, face, recordPassage(samples, bytes));
        writeFileSync(join(root, tag + '.bin.gz'), gzipSync(bytes));
        const refresh = values.refresh
          ? verifyRefresh(raw!.log, count, bytes, readMotion(values.dir, job), motion.timeline[100][2])
          : undefined;
        row = { ...job, ok: true, motion, atlas: raw?.atlas ?? false, refresh };
        validateMotion(row, readMotion(root, row));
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
    native?.close();
  }
}
const summary = passageReport(rows, check);
console.log(
  'Checked',
  rows.length,
  'complete',
  rows.filter((r) => r.ok).length,
  'identical pairs',
  summary.filter((s) => s.same).length,
);
if (summary.some((s) => !s.same)) process.exitCode = 1;
