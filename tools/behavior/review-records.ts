import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readLines } from './examples.js';
import { measurePassage, type PassageResult } from './measure-passage.js';
import {
  decodeMotion,
  readMotion,
  trackName,
  validateMotion,
  passageReport,
  verifyRefresh,
} from './passage-evidence.js';
import { passageNative } from './passage.js';
import {
  auditPositions,
  scanCoarse,
  parseCrossings,
  crossingReport,
  unpackCrossings,
  type CrossingRow,
} from './crossings.js';
import { measureSpacing, spacingReport, type Spacing } from './spacing.js';
import { scaleReport, type MotionRow } from './scale-report.js';
import { nativeParade, evaluate, digest } from './parade.js';
import { label, observationDesign, type Occupancy } from './occupancy.js';
import { verifyTrack } from './viewer/build.js';

const { values } = parseArgs({ options: { root: { type: 'string', default: 'test-results/records' } } });
const root = values.root;
const passage = join(root, 'passage');
function read<T>(name: string) {
  return readLines<T>(join(root, 'benchmarks/behavior', name + '.ndjson')).slice(1);
}
function logs(file: string) {
  return gunzipSync(readFileSync(join(passage, file)), { maxOutputLength: 32 * 1024 * 1024 }).toString(
    'utf8',
  );
}
function match(a: unknown, b: unknown, name: string) {
  if (digest(a) !== digest(b)) throw Error('Record does not match summary ' + name);
}

const occupancy = read<Occupancy>('occupancy');
for (const job of observationDesign().slice(0, 7)) {
  const id = label(job),
    row = occupancy.find((r) => label(r) === id);
  if (!row) throw Error('Missing public observer track ' + id);
  const stem = join(root, 'tracks', id.replaceAll('/', '-'));
  verifyTrack(JSON.parse(readFileSync(stem + '.json', 'utf8')), readFileSync(stem + '.bin.gz'), row);
}
console.log('Verified seven public 10k tracks');

const main = read<PassageResult>('passage');
const front = read<PassageResult>('front');
for (const [mode, rows, dir] of [
  ['paired', main, passage],
  ['front', front, join(passage, 'front')],
  ['refresh', read<PassageResult>('refresh'), join(passage, 'refresh')],
] as const) {
  passageReport(rows, mode);
  for (const r of rows) {
    if (!r.ok) continue;
    const tag = trackName(r);
    validateMotion(r, readMotion(dir, r));
    if (r.engine === 'recoil') {
      const log = logs((mode === 'refresh' ? 'refresh/' : '') + tag + '.native.gz');
      const m = measurePassage(r.count, r.face, passageNative(r.count, r.face, log));
      match(m, r.motion, tag);
      if (mode === 'refresh')
        match(
          verifyRefresh(log, r.count, readMotion(dir, r), readMotion(passage, r), m.timeline[100][2]),
          r.refresh,
          'order refresh',
        );
    }
  }
  console.log('Verified movement records', rows.filter((r) => r.ok).length, 'of', rows.length);
}
const spacing = read<Spacing>('spacing');
spacingReport(spacing, main, front);
match(spacing, [...measureSpacing(passage, main), ...measureSpacing(passage, front, true)], 'crowd spacing');
console.log('Verified spacing from positions', spacing.length);

const crossings = read<CrossingRow>('crossings');
crossingReport(crossings, main);
for (const r of crossings) {
  const ref = main.find(
    (row) => row.count === r.count && row.engine === r.engine && row.face === 'timed' && row.repeat === 1,
  );
  if (!ref?.ok) throw Error('Missing timed reference');
  const monitor = auditPositions(r.count / 2, 1);
  const raw = readMotion(passage, ref);
  const scanned = scanCoarse(r.count, decodeMotion(r.count, raw, ref.motion.idle), monitor);
  match(measurePassage(r.count, 'timed', scanned), ref.motion, 'timed path');
  match(monitor.result(), unpackCrossings(r.coarse, 1, r.count), 'one-second crossings');
  if (r.engine === 'recoil') {
    const log = logs('recoil-' + r.count + '.crossings.gz');
    match(parseCrossings(log, r.count), unpackCrossings(r.high, 30, r.count), 'native crossings');
    const native = measurePassage(r.count, 'timed', passageNative(r.count, 'timed', log));
    match(native, ref.motion, 'native high-rate repeat');
  }
}
console.log('Verified native crossing logs and sampled trajectories', crossings.length);

const base = new Map<string, string>();
for (const series of ['scale', 'fixed']) {
  const rows = read<MotionRow>(series);
  scaleReport(rows);
  let same = 0;
  for (const row of rows) {
    if (!row.ok) continue;
    const id = [row.engine, row.count, row.repeat].join('-');
    if (series === 'scale') base.set(id, row.result.final);
    else if (base.get(id) === row.result.final) same++;
    if (row.engine === 'recoil') {
      const file = (series === 'scale' ? 'native-' : 'fixed-') + row.count + '-' + row.repeat + '.log';
      const raw = readFileSync(join(root, 'translation', file), 'utf8');
      match(evaluate(row.count, nativeParade(raw, row.count)), row.result, file);
    }
  }
  console.log('Verified native clocks and endpoints', series);
  if (series === 'fixed')
    console.log('Identical final position arrays with and without pose updates', same, 'of', rows.length);
}
