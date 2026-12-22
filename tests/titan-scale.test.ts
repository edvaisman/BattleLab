import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { directory, infer, loadScale, type Size } from '../tools/titan-trial/scale/pair.js';
import { loadCommand } from '../packages/simulation-core/src/v3/chain/controller.js';

it('loads all parts of the million parameter pair and preserves the two memory widths', () => {
  const m = loadScale('large');
  expect(m.params).toBe(1070918);
  expect(loadCommand(m)).toBeUndefined();
  const rows = gunzipSync(readFileSync(directory + 'val.jsonl.gz'))
    .toString('utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const g = rows.find((r) => r.slot === -1),
    f = rows.find((r) => r.slot === 0);
  const u = infer(m, g.obs, -1),
    v = infer(m, f.obs, 0);
  expect(u.memory.length).toBe(224);
  expect(v.memory.length).toBe(128);
  expect(() => infer(m, f.obs, 0, u.memory)).toThrow();
  expect(infer(m, g.obs, -1, u.memory).memory).not.toEqual(u.memory);
  expect(infer(m, g.obs, -1)).toEqual(u);
}, 40000);
it('refuses unverified sizes and missing equal-time checkpoints', () => {
  for (const k of ['largeTime', '__proto__', 'constructor', '../large'])
    expect(() => loadScale(k as Size)).toThrow();
});
