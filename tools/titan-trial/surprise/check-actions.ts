import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { actions } from './actions.js';
const [src, dest] = process.argv.slice(2);
assert(src && dest && src !== dest);
mkdirSync(dest, { recursive: true });
const fields = ['v3_contested_ridge', 'v4_wooded_valley', 'v4_open_steppe', 'v3_mixed_crossing'];
const rivals = ['balanced-v1', 'daring-v1', 'disciplined-v1', 'neural-v2'] as const;
for (let i = 0; i < fields.length; i++)
  for (let off = 0; off < 8; off++)
    for (const seat of [0, 1] as const) {
      const seed = 53000000 + i * 1000 + off,
        file = seed + '-' + seat + '.json';
      const path = join(dest, file);
      const g = { seed, seat, mapId: fields[i], opponent: rivals[off % 4] };
      const r = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : actions(g);
      const original = JSON.parse(readFileSync(join(src, file), 'utf8'));
      assert.deepEqual(r.g, g);
      assert.deepEqual(original.g, g);
      assert.equal(r.prefix, original.prefix);
      assert.equal(r.normal, original.baseline.chosen);
      assert.equal(r.pressed, original.right.chosen);
      if (!existsSync(path)) {
        writeFileSync(path + '.part', JSON.stringify(r) + '\n');
        renameSync(path + '.part', path);
      }
      console.log(file, r.own?.tick ?? null, r.enemy?.tick ?? null, original.reply, r.touched.length);
    }
