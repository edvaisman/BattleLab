/**
 * PR #110 CLI runner — Roster-order sensitivity on Market District & Salt Plain
 * (seeds 15500000..15500005, both seats, normal & reversed team blocks, current vs two-list),
 * plus literal duplicate, Valley Seals 15000003 Neural-on-B positive control,
 * unchanged opening regression, and playMatch agreement.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-sensitivity/run.ts [--board v3_district|neon_salt_plain_standard|all] [--first-seed 15500000] [--count 6] [--skip-controls]
 */
import assert from 'node:assert/strict';
import {
  getSensitivityWeightsSha256,
  runSensitivityRow,
  SENSITIVITY_LAYOUTS,
  verifyOpeningUnchanged,
  verifyPlayMatchAgreement,
  type SensitivityRow,
} from './audit.js';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const boardArg = arg('--board', 'all');
const firstSeed = Number(arg('--first-seed', '15500000'));
const count = Number(arg('--count', '6'));
const skipControls = process.argv.includes('--skip-controls');
assert(
  boardArg === 'all' || SENSITIVITY_LAYOUTS.some((id) => id === boardArg),
  'Expected District or Salt Plain',
);
assert(
  Number.isSafeInteger(firstSeed) &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    firstSeed >= 15_500_000 &&
    firstSeed + count - 1 <= 15_500_005,
  'Seeds must stay in development split',
);

const layouts =
  boardArg === 'all' ? [...SENSITIVITY_LAYOUTS] : [boardArg as (typeof SENSITIVITY_LAYOUTS)[number]];

const weightsSha256 = getSensitivityWeightsSha256();
const controls: Record<string, unknown> = {};

if (!skipControls) {
  // 1. Literal duplicate control on Salt Plain 15500000
  const dup = runSensitivityRow('neon_salt_plain_standard', firstSeed, 0, 'current', true);
  assert.equal(dup.identical, true);
  assert.equal(dup.digests[0], dup.digests[1]);

  // 2. Positive reversing example: Valley Seals 15000003 with Neural on B (seat 1)
  const vsCurrent = runSensitivityRow('neon_valley_seals', 15_000_003, 1, 'current', false);
  const vsTwoList = runSensitivityRow('neon_valley_seals', 15_000_003, 1, 'two-list', false);
  assert.equal(
    vsCurrent.winnerChanged,
    true,
    'Expected winner reversal on Valley Seals 15000003 Neural on B',
  );
  assert.equal(vsTwoList.winnerChanged, false, 'Expected two-list to eliminate Valley Seals reversal');
  assert.equal(vsTwoList.identical, true);

  // 3. Compact opening regression on both layouts
  const openings = SENSITIVITY_LAYOUTS.map((id) => {
    const chk = verifyOpeningUnchanged(id, firstSeed, 0);
    assert.equal(chk.openingMatched, true);
    return chk;
  });

  // 4. playMatch agreement on both layouts
  const playMatchChecks = SENSITIVITY_LAYOUTS.map((id) => {
    const chk = verifyPlayMatchAgreement(id, firstSeed, 0);
    assert.equal(chk.matchesPlayMatch, true);
    return chk;
  });

  controls.duplicateControl = { identical: dup.identical, digests: dup.digests, orders: dup.orders };
  controls.valleySealsPositiveControl = { current: vsCurrent, twoList: vsTwoList };
  controls.openingRegressions = openings;
  controls.playMatchChecks = playMatchChecks;
}

const rows: SensitivityRow[] = [];
for (const id of layouts) {
  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    for (const neuralSide of [0, 1] as const) {
      for (const mode of ['current', 'two-list'] as const) {
        rows.push(runSensitivityRow(id, seed, neuralSide, mode, false));
      }
    }
  }
}

console.log(
  JSON.stringify(
    {
      weightsSha256,
      boardArg,
      firstSeed,
      count,
      controls,
      rows,
    },
    null,
    2,
  ),
);
