/** Add the checked recordings to a candidate build. Never ship raw checkpoints or training logs. */
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { battles, moments } from './notes.mjs';
import { decode } from './field.mjs';

const source = process.argv[2];
assert(source, 'Supply the folder made by record.ts');
const target = 'apps/web/dist';
const dest = join(target, 'orders-v1');
const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const put = (n, data) => writeFileSync(join(dest, n), data);
const unique = (xs) => new Set(xs).size === xs.length;
const examples = JSON.parse(file('examples.json'));
const names = Object.keys(battles);
assert.equal(examples.length, names.length);
mkdirSync(dest, { recursive: true });
function take(key) {
  const content = readFileSync(join(source, key + '.bin'));
  const result = JSON.parse(gunzipSync(content));
  put(key + '.bin', content);
  return result;
}
for (const [i, key] of names.entries()) {
  const { map, live, liveDigest, ...row } = take(key);
  assert.deepEqual(row, examples[i]);
  assert.match(live, /^\.\/\?/);
  assert.match(liveDigest, /^[0-9a-f]{16}$/);
  const { decision: d } = row;
  const entries = row.branches.map((b) => {
    const episode = decode(take(key + '-' + b.label), map);
    assert.equal(episode.frames[0].tick, d.tick - 100);
    const last = episode.frames.at(-1);
    assert.equal(last.tick, b.ticks);
    assert.deepEqual(last.points, b.points);
    assert.deepEqual(last.losses, b.losses);
    assert.equal(episode.reviews[0].tick, 20);
    let previous = 0;
    for (const frame of episode.frames) {
      assert(frame.tick > previous && (previous === 0 || frame.tick <= previous + 20));
      previous = frame.tick;
      assert.equal(frame.groups.length, map.groups.length);
      for (const side of [0, 1]) {
        const initial = map.groups.reduce((n, g) => n + (g.side === side ? g.n : 0), 0);
        const active = map.groups.reduce((n, g, i) => n + (g.side === side ? frame.groups[i][2] : 0), 0);
        assert.equal(active + frame.losses[side] + frame.withdrawn[side], initial);
      }
      for (const [index, g] of map.groups.entries()) {
        let alive = 0;
        for (let k = g.start; k < g.start + g.n; k++) if (frame.people[2 * k] !== 32767) alive++;
        assert.equal(alive, frame.groups[index][2], key + ' group ' + g.id + ' at ' + frame.tick);
      }
    }
    return episode;
  });
  const original = entries[d.selected];
  const opening = original.frames.filter((f) => f.tick < d.tick);
  for (const [j, b] of row.branches.entries()) {
    if (j === d.selected) continue;
    const alternative = entries[j];
    assert.deepEqual(
      alternative.frames.filter((f) => f.tick < d.tick),
      opening,
    );
    const notes = moments(key, { ...row, map }, original, alternative, b);
    assert(unique(notes.map((m) => m.tick)) && notes.length === 6);
    for (const m of notes) {
      assert(!/NaN|undefined/.test(m.copy));
      for (const p of [original, alternative]) {
        assert(
          m.tick > p.frames.at(-1).tick || p.frames.some((f) => f.tick === m.tick),
          'Missing key frame at ' + m.tick,
        );
      }
    }
  }
  console.log(key, row.seed, entries.length, 'complete recordings, linked game', liveDigest);
}
for (const name of ['field', 'notes', 'review']) {
  put(name + '.js', file(name + '.mjs').replaceAll(".mjs'", ".js'"));
}
put('review.css', file('review.css'));
const html = file('orders.html').replace('orders-v1/review.mjs', 'orders-v1/review.js');
writeFileSync(join(target, 'orders.html'), html);
