import { difference, readRows, summarize } from './results.js';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    compare: { type: 'string' },
    json: { type: 'boolean' },
  },
});
assert.equal(positionals.length, 1, 'Pass a single results file and optional --compare baseline.jsonl');
const groups = readRows(positionals[0]);
const reference = values.compare ? readRows(values.compare) : undefined;
const results = Array.from(groups, ([key, rows]) => {
  const s = summarize(rows);
  if (!reference) return s;
  const control = reference.get(key);
  assert(control, 'Missing control for ' + key);
  return { ...s, difference: difference(rows, control) };
});
if (values.json) console.log(JSON.stringify(results, null, 2));
else
  for (const s of results)
    console.log(
      s.id,
      s.opening,
      s.wins,
      s.draws,
      s.losses,
      s.score.toFixed(3),
      s.interval95.map((v) => v.toFixed(3)).join('–'),
      s.margin?.toFixed(1) ?? '',
      'difference' in s ? s.difference : '',
    );
