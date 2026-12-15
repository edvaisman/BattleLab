import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Execution } from './court.js';
import { courtReport, courtRows, releaseReport, releaseRows } from './analysis.js';
import { courtDesign } from './court-design.js';
import { studyHash } from './source.js';
import type { ReleaseResult } from './release.js';
import { version } from './native.js';
import { series, type Occupancy } from './occupancy.js';
import { orderReport, symmetricSeries, type OrderResult } from './symmetry.js';
import { checkReruns, occupancyReport } from './observation-report.js';
import { scaleReport, type MotionRow } from './scale-report.js';
import { paradeSeed } from './parade.js';
import { passagePlan, passageReport } from './passage-evidence.js';
import { passageDesign, type PassageResult } from './measure-passage.js';
import { strengthReport, strengthSeries, type StrengthRow } from './strength.js';
import { crossingReport, type CrossingRow } from './crossings.js';
import { measureSpacing, spacingReport, type Spacing } from './spacing.js';
import { inspectStarts } from './viewer/starts.js';

const { values } = parseArgs({
  options: {
    release: { type: 'string' },
    observer: { type: 'string' },
    scale: { type: 'string' },
    passage: { type: 'string' },
    strength: { type: 'string' },
    court: { type: 'string' },
    out: { type: 'string', default: 'test-results/reports' },
    verify: { type: 'boolean' },
  },
});
const root = values.out;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

function read<T>(file: string) {
  const [top, ...body] = readFileSync(file, 'utf8').trimEnd().split('\n');
  return { meta: JSON.parse(top), rows: body.map((x) => JSON.parse(x) as T) };
}

function write(prefix: string, meta: unknown, rows: unknown[], data: unknown) {
  const raw = [meta, ...rows].map((x) => JSON.stringify(x)).join('\n') + '\n';
  const summary = JSON.stringify({ meta, sha256: hash(raw), data }, null, 2) + '\n';
  for (const [name, value] of [
    [prefix + '.ndjson', raw],
    [prefix + '.json', summary],
  ]) {
    const target = join(root, name);
    if (values.verify) {
      if (readFileSync(target, 'utf8') !== value) throw Error('Different content ' + target);
    } else {
      mkdirSync(root, { recursive: true });
      writeFileSync(target, value);
    }
  }
  console.log(values.verify ? 'Verified' : 'Wrote', prefix, rows.length, hash(raw));
}

if (values.release || values.verify) {
  const files = values.verify
    ? [join(root, 'release.ndjson')]
    : readdirSync(values.release!)
        .filter((f) => /^runs-\d+-of-\d+\.ndjson$/.test(f))
        .map((f) => join(values.release!, f));
  if (!files.length) throw Error('No release data');
  const runs = files.map((f) => read<ReleaseResult>(f));
  const meta = { ...runs[0].meta };
  delete meta.shard;
  if (
    meta.hash !== studyHash() ||
    meta.series !== 'fortress/v1/confirm' ||
    meta.kind !== 'v21' ||
    runs.some(({ meta: v }) => Object.keys(meta).some((k) => meta[k] !== v[k]))
  )
    throw Error('Wrong source or environment mix');
  const rows = releaseRows(runs.flatMap((r) => r.rows));
  const starts = inspectStarts(rows);
  console.log(
    'Verified V2.1 starts',
    starts.reduce((n, profile) => n + profile.trials.length, 0),
  );
  write('release', meta, rows, releaseReport(rows));
}
if (values.court || values.verify) {
  const { meta, rows } = read<Execution>(join(values.verify ? root : values.court!, 'court.ndjson'));
  if (meta.recoil !== version || meta.protocol !== hash(JSON.stringify(courtDesign(32))))
    throw Error('Wrong native design');
  const ordered = courtRows(rows);
  write('court', meta, ordered, courtReport(ordered));
}
if (values.observer || values.verify) {
  const dir = values.verify ? root : values.observer!;
  const observed = read<Occupancy>(join(dir, 'occupancy.ndjson'));
  const order = read<OrderResult>(join(dir, 'order.ndjson'));
  if (
    observed.meta.series !== series ||
    order.meta.series !== symmetricSeries ||
    observed.meta.hash !== studyHash() ||
    order.meta.hash !== studyHash()
  )
    throw Error('Unexpected observer configuration');
  write('occupancy', observed.meta, observed.rows, occupancyReport(observed.rows));
  write('order', order.meta, order.rows, orderReport(order.rows));
  if (values.verify || values.release) {
    const release = read<ReleaseResult>(join(root, 'release.ndjson'));
    console.log('Identical repeats', checkReruns(observed.rows, release.rows));
  }
}
if (values.scale || values.verify) {
  for (const fixture of ['scale', 'fixed']) {
    const { meta, rows } = read<MotionRow>(join(values.verify ? root : values.scale!, fixture + '.ndjson'));
    if (
      meta.fixedPose !== (fixture === 'fixed') ||
      meta.series !== 'translation/v1' ||
      meta.hash !== studyHash() ||
      meta.recoil !== version ||
      meta.seed !== paradeSeed ||
      meta.repeats !== 3 ||
      meta.seconds !== 12 ||
      meta.cap !== 100
    )
      throw Error('Wrong scale protocol');
    write(fixture, meta, rows, scaleReport(rows));
  }
}
if (values.passage || values.verify) {
  const { meta, rows } = read<PassageResult>(join(values.verify ? root : values.passage!, 'passage.ndjson'));
  if (
    meta.series !== 'passage/v1' ||
    meta.hash !== studyHash() ||
    meta.recoil !== version ||
    meta.seed !== paradeSeed ||
    meta.protocol !== hash(JSON.stringify(passageDesign()))
  )
    throw Error('Wrong passage protocol');
  write('passage', meta, rows, passageReport(rows));
  const front = read<PassageResult>(
    join(values.verify ? root : join(values.passage!, 'front'), 'front.ndjson'),
  );
  const subset = passagePlan('front');
  if (
    front.meta.series !== 'passage/v1/front' ||
    front.meta.hash !== studyHash() ||
    front.meta.seed !== paradeSeed ||
    front.meta.protocol !== hash(JSON.stringify(subset)) ||
    front.meta.recoil !== null
  )
    throw Error('Wrong front approach protocol');
  write('front', front.meta, front.rows, passageReport(front.rows, 'front'));
  const refresh = read<PassageResult>(
    join(values.verify ? root : join(values.passage!, 'refresh'), 'refresh.ndjson'),
  );
  if (
    refresh.meta.series !== 'passage/v1/refresh' ||
    refresh.meta.hash !== studyHash() ||
    refresh.meta.seed !== paradeSeed ||
    refresh.meta.protocol !== hash(JSON.stringify(passagePlan('refresh'))) ||
    refresh.meta.recoil !== version
  )
    throw Error('Wrong refresh protocol');
  for (const r of refresh.rows) {
    const ref = rows.find(
      (t) => t.count === r.count && t.engine === r.engine && t.face === r.face && t.repeat === r.repeat,
    );
    if (
      r.ok &&
      (!ref?.ok ||
        JSON.stringify(ref.motion.timeline.slice(0, 101)) !== JSON.stringify(r.motion.timeline.slice(0, 101)))
    )
      throw Error('Diverged before the refresh');
  }
  write('refresh', refresh.meta, refresh.rows, passageReport(refresh.rows, 'refresh'));
  const samples = values.verify
    ? read<Spacing>(join(root, 'spacing.ndjson')).rows
    : [...measureSpacing(values.passage!, rows), ...measureSpacing(values.passage!, front.rows, true)];
  write(
    'spacing',
    { series: 'passage/v1/spacing', hash: studyHash(), step: 1, after: 12 },
    samples,
    spacingReport(samples, rows, front.rows),
  );
  const audit = read<CrossingRow>(join(values.verify ? root : values.passage!, 'crossings.ndjson'));
  if (
    audit.meta.series !== 'passage/v1/frames' ||
    audit.meta.hash !== studyHash() ||
    audit.meta.recoil !== version
  )
    throw Error('Wrong per-frame observation protocol');
  write('crossings', audit.meta, audit.rows, crossingReport(audit.rows, rows));
}
if (values.strength || values.verify) {
  const { meta, rows } = read<StrengthRow>(join(values.verify ? root : values.strength!, 'strength.ndjson'));
  if (meta.hash !== studyHash() || meta.series !== strengthSeries) throw Error('Wrong strength protocol');
  write('strength', meta, rows, strengthReport(rows));
}
if (
  !(
    values.release ||
    values.court ||
    values.observer ||
    values.scale ||
    values.passage ||
    values.strength ||
    values.verify
  )
)
  throw Error('Choose --release, --court, --observer, --scale, --passage, --strength or --verify');
