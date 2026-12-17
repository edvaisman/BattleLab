import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { commandEffect, type Shift } from './retask.js';
import { readRows } from './results.js';

const { values } = parseArgs({ options: { root: { type: 'string' }, selected: { type: 'string' } } });
const { root, selected } = values;
assert(root && selected && /^[a-f0-9]{64}$/.test(selected));
const first = 32000000;
const studies = [];
let games = 0;
for (const id of ['v3_district', 'peer']) {
  const district = id === 'v3_district',
    opening = district ? 'release' : 'free';
  const n = district ? 100 : 40;
  let reference: string[] | undefined;
  for (const mode of ['rules', 'selected']) {
    const filename = join(root, id + '-' + mode + '.jsonl');
    const sets = readRows(existsSync(filename) ? filename : filename + '.gz');
    const rows = sets.get(id + '/' + opening) as Shift[];
    assert(sets.size === 1 && rows?.length === n && rows[0].seed === first);
    assert(rows[0].weights === (mode === 'selected' ? selected : null) && rows[0].opponent === 'fair');
    if (district) {
      const keys = rows.map((r) => r.games[0].common!);
      if (reference) assert.deepEqual(keys, reference);
      reference = keys;
    }
    games += rows.length * 6;
    studies.push({ id, mode, ...commandEffect(rows) });
  }
}
assert.equal(games, 1680);
console.log(JSON.stringify({ games, first, selected, studies }, null, 2));
