/** Verify and summarize the complete frozen evaluation. See protocol.md.
 * No selection, parameter changes or attempts to read the training ledger. */
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { contrasts, verifySymmetry } from './factorial.js';
import { readRows, difference, summarize } from './results.js';
import type { Row } from './bench.js';

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    selected: { type: 'string' },
    untrained: { type: 'string' },
    teacher: { type: 'string' },
  },
});
assert(values.root);
const selected = values.selected,
  untrained = values.untrained,
  teacher = values.teacher;
for (const pin of [selected, untrained, teacher]) assert(pin && /^[0-9a-f]{64}$/.test(pin));
assert(new Set([selected, untrained, teacher]).size === 3);
const primary = { 'v3_district/release': 100 };
const field = {
  'mixed/free': 16,
  'challenge/free': 40,
  'peer/free': 40,
  'neon_north_market_peer_40v40/free': 40,
};
const ordinary = {
  'v3_district/free': 100,
  'neon_salt_plain_standard/free': 100,
  'neon_four_bells_standard/free': 100,
  'neon_four_bells_mirrored/free': 100,
  'neon_long_orchard_wooded/free': 100,
};
const schedules = { primary, field, transfer: ordinary };
const modes = {
  both: 'neural-v2',
  general: 'general',
  commanders: 'commanders',
  rules: 'command-rules',
  fair: 'fair',
  v1: 'neural-v1',
  untrained: 'both',
  teacher: 'both',
  memoryless: 'memoryless',
};
type Arm = keyof typeof modes;
const weights = {
  both: selected,
  general: selected,
  commanders: selected,
  rules: null,
  fair: null,
  v1: null,
  untrained,
  teacher,
  memoryless: selected,
};
let pairs = 0;
function read(plan: keyof typeof schedules, arm: Arm) {
  const path = join(values.root!, plan + '-' + arm + '.jsonl');
  const groups = readRows(existsSync(path) ? path : path + '.gz');
  const schedule = schedules[plan];
  assert.equal(groups.size, Object.keys(schedule).length);
  for (const [key, n] of Object.entries(schedule)) {
    const rows = groups.get(key);
    assert(rows && rows.length === n, 'Incomplete ' + path + ' ' + key);
    assert(
      rows.every((pair) => pair.games.every((g) => g.membership)),
      'Missing transfer measurements',
    );
    const [r] = rows;
    assert.equal(r.seed, plan === 'field' ? 31000000 : 30000000);
    const transfer = plan === 'transfer';
    assert.equal(r.candidate, transfer ? 'neural-v2' : modes[arm]);
    assert.equal(r.opponent, transfer ? modes[arm] : 'fair');
    assert.equal(r.weights, transfer ? selected : weights[arm]);
    if (!transfer && arm === 'fair') verifySymmetry(rows);
    pairs += rows.length;
  }
  return groups;
}
const mainKey = 'v3_district/release';
const trials = new Map<Arm, Row[]>();
for (const arm of Object.keys(modes) as Arm[]) trials.set(arm, read('primary', arm).get(mainKey)!);
const get = (arm: Arm) => trials.get(arm)!;
const tested = get('both');
const stats = summarize(tested);
const [low, high] = stats.interval95;
const primaryResult = {
  ...stats,
  effect: stats.score - 0.5,
  effectInterval95: [low - 0.5, high - 0.5],
  verdict: low > 0.5 ? 'improvement' : high < 0.5 ? 'below parity' : 'inconclusive',
  controls: Object.fromEntries(
    [...trials]
      .filter(([a]) => a !== 'both')
      .map(([arm, rows]) => [arm, { ...summarize(rows), candidateMinusControl: difference(tested, rows) }]),
  ),
  factorial: contrasts(get('rules'), get('general'), get('commanders'), tested),
};
const transfer = Object.fromEntries(
  (['fair', 'v1', 'rules'] as const).map((arm) => [
    arm,
    Array.from(read('transfer', arm).values(), summarize),
  ]),
);
const groups = (['rules', 'general', 'commanders', 'both'] as const).map((arm) => read('field', arm));
const mixed = Object.keys(field).map((key) => {
  const [r, g, c, b] = groups.map((a) => a.get(key)!);
  return { board: key, results: [r, g, c, b].map(summarize), factorial: contrasts(r, g, c, b) };
});
console.log(
  JSON.stringify(
    { selected, pairs, games: 2 * pairs, primary: primaryResult, transfer, field: mixed },
    null,
    2,
  ),
);
