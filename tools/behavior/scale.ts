import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { recipe } from './arena.js';
import { version, nativeSession } from './native.js';
import { counts, nativeParade, paradeSeed, evaluate, runBrowserParade } from './parade.js';
import { compressPoints, scaleDesign, scaleReport, type MotionRow } from './scale-report.js';
import { studyHash } from './source.js';

const { values } = parseArgs({
  options: {
    engine: { type: 'string' },
    dir: { type: 'string', default: 'test-results/translation' },
    pilot: { type: 'boolean' },
    'fixed-pose': { type: 'boolean' },
    count: { type: 'string' },
  },
});
if (!values.engine) throw Error('Pass --engine <Recoil folder>');
const chosen = values.count ? [Number(values.count)] : counts;
if (!chosen.every((n) => counts.includes(n)) || (values.count && !values.pilot))
  throw Error('Use --pilot for a subset');
const repeats = values.pilot ? 1 : 3;
const jobs = scaleDesign(chosen, repeats);
const meta = {
  series: values.pilot ? 'translation/pilot' : 'translation/v1',
  fixedPose: !!values['fixed-pose'],
  node: process.version,
  cpu: cpus()[0].model,
  hash: studyHash(),
  recoil: version,
  seed: paradeSeed,
  seconds: 12,
  cap: 100,
  repeats,
};
mkdirSync(values.dir, { recursive: true });
const file = join(values.dir, meta.fixedPose ? 'fixed.ndjson' : 'scale.ndjson');
appendFileSync(file, JSON.stringify(meta) + '\n', { flag: 'wx' });
const native = nativeSession(values.engine, { fixedPose: meta.fixedPose });
const rows: MotionRow[] = [];
try {
  for (const job of jobs) {
    const { count, engine } = job;
    let row: MotionRow;
    try {
      const raw = engine === 'recoil' ? native.run(recipe(paradeSeed), 1, count) : null;
      if (raw)
        writeFileSync(
          join(values.dir, (meta.fixedPose ? 'fixed-' : 'native-') + count + '-' + job.repeat + '.log'),
          raw.log,
        );
      const result = raw ? nativeParade(raw.log, count) : runBrowserParade(count);
      const motion = evaluate(count, result);
      const endpoints = compressPoints(count, result.final);
      row = { ...job, ok: true, result: motion, endpoints, atlas: raw?.atlas ?? false };
      console.log(
        job,
        'Arrived',
        motion.withinOne,
        motion.withinThree,
        'P95',
        motion.p95,
        'ms',
        motion.ms,
        motion.final.slice(0, 12),
      );
    } catch (e) {
      // A failed launch remains an explicit result for that engine and size.
      // Keep local file paths and diagnostic output out of shareable summaries.
      const error =
        e instanceof Error
          ? e.message.split('\n')[0].replace(/[^ ]*\/[^ ]*/g, '[path]')
          : 'Unexpected failure';
      row = { ...job, ok: false, error };
      console.error(job, e);
      process.exitCode = 1;
    }
    rows.push(row);
    appendFileSync(file, JSON.stringify(row) + '\n');
  }
  console.log(JSON.stringify(scaleReport(rows, chosen, repeats)));
} finally {
  native.close();
}
