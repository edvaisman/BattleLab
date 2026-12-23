import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { first } from '../../../../apps/web/src/desk/rules.js';
import { study } from './pair.js';

const folder = process.argv[2];
assert(folder);
mkdirSync(folder, { recursive: true });
for (const ridge of [true, false]) {
  const row = ridge
    ? study(
        {
          setup: { ...first, seed: 19000002, rival: 'daring-v1' },
          exact: { tick: 1720, slot: 0 },
          control: true,
        },
        true,
      )
    : study(
        {
          setup: {
            ...first,
            seed: 19010002,
            side: 1,
            start: 720,
            rival: 'balanced-v1',
            field: 'v4_wooded_valley',
          },
          opening: { tick: 820, focus: 0 },
          exact: { tick: 1920, slot: 0 },
          control: false,
        },
        true,
      );
  assert(row.eligible);
  const { choice: c, near, spread, effect: e } = row;
  assert.equal(c.current, 'near');
  assert.equal(c.memory, c.spread);
  const compare = [e.motion?.tick, e.people?.tick, e.control?.tick, e.rival?.tick];
  assert.deepEqual(compare, ridge ? [1725, 1749, 2745, 2120] : [undefined, undefined, undefined, undefined]);
  const results = [near, spread].map((x) => [x.ending.tick, x.ending.own, x.ending.other, x.ending.losses]);
  assert.deepEqual(
    results,
    ridge
      ? [
          [7202, 2400, 2117, 912],
          [7534, 1238, 2400, 1010],
        ]
      : [
          [7206, 2313, 2400, 973],
          [7206, 2313, 2400, 973],
        ],
  );
  const path = join(folder, ridge ? 'ridge.json' : 'valley.json');
  const text = JSON.stringify(row, null, 2) + '\n';
  if (existsSync(path)) assert.equal(readFileSync(path, 'utf8'), text);
  else writeFileSync(path, text, { flag: 'wx' });
  console.log(path, c.tick, c.unit, c.partner, results, compare);
}
