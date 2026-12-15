import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { readLines } from './examples.js';
import { nativeSession, version } from './native.js';
import { studyHash } from './source.js';
import { recipe } from './arena.js';
import { paradeSeed } from './parade.js';
import { measurePassage, type PassageResult } from './measure-passage.js';
import { passageBrowser, passageNative } from './passage.js';
import {
  crossingPlan,
  auditPositions,
  parseCrossings,
  scanCoarse,
  packCrossings,
  crossingReport,
  type CrossingRow,
} from './crossings.js';

const { values } = parseArgs({
  options: {
    engine: { type: 'string' },
    dir: { type: 'string', default: 'test-results/passage' },
    only: { type: 'string' },
    verify: { type: 'boolean' },
  },
});
const root = values.dir;
mkdirSync(root, { recursive: true });
const [, ...passages] = readLines<PassageResult>(join(root, 'passage.ndjson'));
const meta = { series: 'passage/v1/frames', hash: studyHash(), recoil: version, node: process.version };
const file = join(root, 'crossings.ndjson');
if (!existsSync(file) && !values.verify) appendFileSync(file, JSON.stringify(meta) + '\n', { flag: 'wx' });
const [header, ...rows] = readLines<CrossingRow>(file);
if (JSON.stringify(header) !== JSON.stringify(meta)) throw Error('Different assessment build');
const getId = (r: Pick<CrossingRow, 'engine' | 'count'>) => r.engine + '-' + r.count;
const plan = crossingPlan();
if (values.only && !plan.some((p) => p.engine === values.only)) throw Error('Choose recoil or battlelab');
if (!values.verify) {
  const pending = plan.filter(
    (p) => (!values.only || values.only === p.engine) && !rows.some((r) => getId(r) === getId(p)),
  );
  if (pending.some((r) => r.engine === 'recoil') && !values.engine) throw Error('Pass --engine <path>');
  const session = pending.some((r) => r.engine === 'recoil')
    ? nativeSession(values.engine!, { wide: true, monitor: true })
    : undefined;
  try {
    for (const job of pending) {
      const { count, engine } = job;
      const original = passages.find(
        (r) => r.count === count && r.engine === engine && r.face === 'timed' && r.repeat === 1,
      );
      if (!original?.ok) throw Error('Missing original evidence ' + getId(job));
      console.log('Starting high-rate repeat', getId(job));
      const ts = auditPositions(count / 2, 20);
      const coarse = auditPositions(count / 2, 1);
      const raw = engine === 'recoil' ? session!.run(recipe(paradeSeed, 'intact'), 1, count) : null;
      if (raw) writeFileSync(join(root, getId(job) + '.crossings.gz'), gzipSync(raw.log));
      const samples = raw
        ? passageNative(count, 'timed', raw.log)
        : passageBrowser(count, 'timed', ts.sample);
      const motion = measurePassage(count, 'timed', scanCoarse(count, samples, coarse));
      const exact = raw ? parseCrossings(raw.log, count) : ts.result();
      if (motion.hash !== original.motion.hash)
        throw Error('High-rate observation changed positions for ' + getId(job));
      const row: CrossingRow = {
        count,
        engine,
        hash: motion.hash,
        high: packCrossings(exact),
        coarse: packCrossings(coarse.result()),
      };
      rows.push(row);
      appendFileSync(file, JSON.stringify(row) + '\n');
      console.log('Matched', getId(job), exact.length, 'crossings');
    }
  } finally {
    session?.close();
  }
}
if (!values.only || values.verify)
  console.table(crossingReport(rows, passages).map(({ hash, ...r }) => ({ ...r, digest: hash.slice(0, 8) })));
