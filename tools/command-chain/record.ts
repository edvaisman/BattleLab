import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { journal } from './journal.js';
import { fieldSetup } from './field.js';
const { values } = parseArgs({
  options: {
    game: { type: 'string' },
    seed: { type: 'string', default: '17450000' },
    rules: { type: 'boolean' },
    out: { type: 'string' },
    stride: { type: 'string', default: '20' },
  },
});
assert(values.game && values.out && Number.isSafeInteger(Number(values.seed)));
const doc = journal(
  fieldSetup(values.game, Number(values.seed), values.rules ? 'command-rules' : 'neural-v2'),
  Number(values.stride),
);
writeFileSync(values.out, JSON.stringify(doc) + '\n', { flag: 'wx' });
const swaps = doc.reviews.flatMap((r) => r.sides.flatMap((a) => a.transfer.filter((t) => t.from >= 0)));
console.log(
  values.game,
  doc.seed,
  doc.tick,
  doc.winner,
  doc.digest,
  doc.reviews.length,
  'reviews',
  swaps.length,
  'transfers',
);
