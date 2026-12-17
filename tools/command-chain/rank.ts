import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { collect, rank } from './selection.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    reference: { type: 'string', default: '0' },
    first: { type: 'string', default: '16500000' },
    scale: { type: 'string', default: '1' },
    json: { type: 'boolean' },
  },
});
assert(positionals.length, 'Give trial aliases and JSONL files, e.g. 0=initial.jsonl 20=trial20.jsonl');
const rows = rank(collect(positionals), values.reference, Number(values.first), Number(values.scale));
if (values.json) console.log(JSON.stringify(rows, null, 2));
else
  for (const r of rows)
    console.log(
      r.name,
      r.score.toFixed(4),
      r.boards.map((b) => [b.wins, b.draws, b.losses].join('-')).join('  '),
    );
