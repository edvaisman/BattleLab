/** Build a public battlefield briefing, validate all pairs of recordings and
 * stage only the assets needed by the private command challenge.
 * Use after field-lessons/stage.mjs. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decode } from '../field.mjs';
import { fields, keys } from './fields.mjs';
const source = process.argv[2];
assert(source);
const root = 'apps/web/dist',
  dest = join(root, 'orders-v1');
mkdirSync(dest, { recursive: true });
const file = (name) => readFileSync(new URL(name, import.meta.url));
const parse = (data) => JSON.parse(gunzipSync(data));
const cases = JSON.parse(file('cases.json'));
const groupByType = {
  block: 'Spears',
  warden: 'Heavy cavalry',
  relay: 'Archers',
  outrider: 'Mounted archers',
};
function build(key) {
  const spec = fields[key];
  const brief = JSON.parse(readFileSync(join(source, key + '-brief.json')));
  const raw = (n) => readFileSync(join(spec.local ? dest : source, n + '.bin'));
  const packed = raw(key),
    record = parse(packed);
  const { map } = record,
    seat = spec.seat,
    t = spec.tick;
  assert(brief.tick === t && brief.side === seat && Boolean(brief.slot >= 0) === Boolean(spec.local));
  assert.equal(brief.target, 2400);
  assert.equal(brief.zones.length, 1);
  assert.equal(map.groups.length, 20);
  assert.equal(brief.friendly.length, 10);
  const groupIds = new Set();
  for (const g of brief.friendly) {
    assert.equal(map.groups[g.index].side, seat);
    assert(!groupIds.has(g.index) && groupByType[g.role]);
    groupIds.add(g.index);
    g.name = map.groups[g.index].name.replace(/^\S+ /, '');
    g.kind = groupByType[g.role];
  }
  assert(brief.command.every((i) => groupIds.has(i)));
  if (brief.report) {
    const r = brief.report;
    assert(groupIds.has(r.source) && r.observed <= r.received && r.received <= t && t - r.observed < 120);
  }
  for (const [id, , , slot] of spec.options) {
    const goal = spec.lab ? 'press' : id;
    assert(
      brief.menu.some(([d, i]) => d === goal && i === slot),
      'Not in the offered menu',
    );
  }
  if (!spec.lab) assert(record.live.startsWith('./?') && record.liveDigest.length === 16);
  if (spec.lab) {
    assert.equal(record.live, null);
    assert.equal(record.branches.left.digest, 'ddaa6bcba0e6c3bb');
    assert.equal(record.branches.center.digest, '0b3d71dc17cf4d60');
  } else if (!spec.local) {
    const original = cases.find((r) => r.key === key);
    assert.equal(record.branches.protect.digest, original.protect);
    assert.equal(record.branches.press.digest, original.advance);
  }
  // Explicit public terrain allowlist. The map for the first decision
  // has neither the opposing roster nor scores from the future.
  const { width, depth, samples, heights, cover } = map;
  const info = { brief, terrain: { width, depth, samples, heights, cover } };
  const encoded = gzipSync(Buffer.from(JSON.stringify(info)), { level: 9 });
  assert.deepEqual(parse(encoded), info);
  const worlds = spec.options.map(([order]) => {
    const bytes = raw(key + '-' + order);
    const ep = decode(parse(bytes), map);
    const final = spec.local ? record.branches.find((b) => b.label === order) : record.branches[order];
    assert([0, 1, 2].includes(final.winner) && final.reason);
    const last = ep.frames.at(-1);
    assert.equal(last.tick, final.ticks);
    assert.deepEqual(last.points, final.points);
    assert.deepEqual(last.losses, final.losses);
    let clock = t - 120;
    for (const frame of ep.frames) {
      assert(frame.tick > clock && frame.tick - clock <= 20);
      clock = frame.tick;
      assert.equal(frame.groups.length, map.groups.length);
      const count = [0, 0];
      for (const [index, g] of map.groups.entries()) {
        let n = 0;
        for (let j = g.start; j < g.start + g.n; j++) if (frame.people[2 * j] !== 32767) n++;
        assert.equal(n, frame.groups[index][2]);
        count[g.side] += n;
      }
      for (const s of [0, 1]) assert.equal(count[s] + frame.withdrawn[s] + frame.losses[s], 1500);
    }
    const review = ep.reviews.find((m) => m.tick === t).orders[seat];
    if (spec.local) assert.equal(review.commanders[brief.slot].tactic, order);
    else {
      assert.equal(review.directive, spec.lab ? 'press' : order);
      assert.equal(review.focus, spec.options.find((a) => a[0] === order)[3]);
    }
    assert(review.work.length > 0);
    if (!spec.local) writeFileSync(join(dest, key + '-' + order + '.bin'), bytes);
    return ep;
  });
  const [a, b] = worlds;
  assert.deepEqual(
    a.frames.filter((f) => f.tick < t),
    b.frames.filter((f) => f.tick < t),
  );
  assert.deepEqual(
    a.reviews.filter((f) => f.tick < t),
    b.reviews.filter((f) => f.tick < t),
  );
  const x = a.reviews.find((m) => m.tick === t),
    y = b.reviews.find((m) => m.tick === t);
  assert.deepEqual(x.orders[1 - seat], y.orders[1 - seat]);
  assert.deepEqual(x.orders[seat].members, y.orders[seat].members);
  assert.notDeepEqual(x.orders[seat].work, y.orders[seat].work);
  if (!spec.local) writeFileSync(join(dest, key + '.bin'), packed);
  writeFileSync(join(dest, key + '-intent.bin'), encoded);
  console.log('Verified', key, t, a.frames.at(-1).tick, b.frames.at(-1).tick);
}
for (const key of keys) build(key);
for (const name of ['fields', 'chart', 'debrief', 'challenge']) {
  const code = file(name + '.mjs')
    .toString('utf8')
    .replaceAll(".mjs'", ".js'");
  for (const [, dependency] of code.matchAll(/from '\.\/([^']+)'/g)) {
    assert(dependency.endsWith('.js') && readFileSync(join(dest, dependency)).byteLength > 0);
  }
  writeFileSync(join(dest, name + '.js'), code);
}
writeFileSync(join(dest, 'challenge.css'), file('challenge.css'));
writeFileSync(
  join(root, 'challenge.html'),
  file('challenge.html').toString('utf8').replace('orders-v1/challenge.mjs', 'orders-v1/challenge.js'),
);
