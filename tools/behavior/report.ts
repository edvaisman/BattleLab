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

const { values } = parseArgs({
  options: {
    release: { type: 'string' },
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
  write('release', meta, rows, releaseReport(rows));
}
if (values.court || values.verify) {
  const { meta, rows } = read<Execution>(join(values.verify ? root : values.court!, 'court.ndjson'));
  if (meta.recoil !== version || meta.protocol !== hash(JSON.stringify(courtDesign(32))))
    throw Error('Wrong native design');
  const ordered = courtRows(rows);
  write('court', meta, ordered, courtReport(ordered));
}
if (!(values.release || values.court || values.verify)) throw Error('Choose --release, --court or --verify');
