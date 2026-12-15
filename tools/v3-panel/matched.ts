import assert from 'node:assert/strict';
import { type Recording, GROUP_FIELDS } from '@battlelab/analytics';

// Read the inert payload only. A recording's script, CSS and markup are never executed or reused.
export function readTape(html: string): Recording {
  const parts = html.split('<script type="application/json" id="record">');
  assert.equal(parts.length, 2, 'Expected one BattleLab recording');
  const end = parts[1].indexOf('</script>');
  assert.ok(end > 0, 'Truncated recording');
  const tape: Recording = JSON.parse(parts[1].slice(0, end));
  assert.equal(tape.format, 'battlelab-observation-v1');
  assert.equal(tape.groupStride, GROUP_FIELDS);
  assert.equal(tape.start, 0);
  assert.equal(tape.rate, 20);
  assert.ok(tape.interval > 0 && tape.rate % tape.interval === 0, 'Need samples at whole seconds');
  assert.ok(Number.isSafeInteger(tape.end) && tape.end >= tape.rate);
  assert.equal(tape.frames.length, Math.ceil(tape.end / tape.interval) + 1);
  assert.ok(tape.groups.length && tape.groups.length <= 80);
  const length = tape.groups.reduce((n, g) => n + tape.groupStride + tape.crewStride * g.crews, 0);
  for (const [i, frame] of tape.frames.entries()) {
    assert.equal(frame.tick, Math.min(i * tape.interval, tape.end), 'Missing or repeated sample');
    assert.equal(frame.buffer.length, length);
    assert.ok(frame.buffer.every(Number.isSafeInteger));
    // JSON serialization replaces typed arrays with number arrays.
    frame.buffer = Int32Array.from(frame.buffer);
  }
  return tape;
}

const empty = () => ({ sum: 0, assembled: 0, definite: 0, possible: 0 });
const row = () => ({ n: 0, left: empty(), right: empty() });

function add(entry: ReturnType<typeof empty>, data: Int32Array, k: number) {
  const cohesion = data[k + 4],
    distance = data[k + 10];
  assert.ok(distance >= 0 && cohesion >= 0 && cohesion <= 1000);
  entry.sum += distance;
  // Distance was rounded to sixteenths, cohesion to thousandths. Equality at a threshold
  // is ambiguous. Bound the possible classifications instead of silently rounding in our favor.
  if (distance < 64 && cohesion >= 650) entry.assembled++;
  if (distance < 64 && cohesion > 650) entry.definite++;
  if (distance <= 64 && cohesion >= 650) entry.possible++;
}

function report(r: ReturnType<typeof row>) {
  function stats(value: ReturnType<typeof empty>) {
    const { sum, ...counts } = value;
    return { ...counts, meanError: r.n ? Number((sum / 16 / r.n).toFixed(4)) : null };
  }
  return { samples: r.n, left: stats(r.left), right: stats(r.right) };
}

// Compare one observation per group per shared game second, with equal weight for every
// eligible pair. Do not append the earlier game's final frame to the longer game.
export function matchTapes(left: Recording, right: Recording) {
  assert.equal(left.rate, right.rate);
  assert.equal(left.interval, right.interval);
  for (const key of [
    'seed',
    'roster',
    'armies',
    'groups',
    'width',
    'depth',
    'blocks',
    'walls',
    'river',
    'crossings',
    'zones',
    'kind',
    'duration',
    'sustain',
    'intents',
  ] as const) {
    assert.deepEqual(left[key], right[key], 'Different initial setup in ' + key);
  }
  assert.deepEqual(left.frames[0], right.frames[0], 'Different starting positions');
  const exit = left.intents.indexOf('Withdraw');
  assert.ok(exit >= 0);
  const seconds = Math.floor(Math.min(left.end, right.end) / left.rate);
  const total = row(),
    each = left.groups.map(row);
  for (let t = 1; t <= seconds; t++) {
    const i = (t * left.rate) / left.interval;
    const a = left.frames[i].buffer,
      b = right.frames[i].buffer;
    for (const [id, group] of each.entries()) {
      const k = id * GROUP_FIELDS;
      if (!a[k + 3] || !b[k + 3] || a[k + 7] === exit || b[k + 7] === exit) continue;
      for (const counter of [total, group]) {
        counter.n++;
        add(counter.left, a, k);
        add(counter.right, b, k);
      }
    }
  }
  assert.ok(total.n, 'No shared occupied group samples');
  return { seconds, ...report(total), byGroup: each.map(report) };
}
