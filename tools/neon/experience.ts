/** Test Gen 2 on new mirrored starts without changing training seeds or
 * touching a player's army. The trained side always faces the frozen pair. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, type ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import baseWeights from '../../packages/simulation-core/src/v3/chain/weights.json';
import { council, initial, width } from '../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { unpackBundleInt8 } from '../v4-s3-t10/bundle.js';
const deployed = 'tools/v4-s3-t10/artifacts/';
const experiment = 'benchmarks/v3/neon/exploration/';
function network(file: string, sha: string, path = deployed) {
  const bytes = readFileSync(path + file + '-int8.json');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha);
  return council(unpackBundleInt8(JSON.parse(bytes.toString())));
}
const original = council(baseWeights);
assert.equal(original.fingerprint, '9b78151d1ad89335');
const warm = network('gen0-imitation', 'e308df5e47e6b27b3b4c14f652dccfc9e00214ffdd99d726331aa43da3e7202b');
const learned = network('gen2', 'd70eb366ced1286ae3f8f5c71db95f19830bc640111111add0eda9e9ebe25c12');
const later = network('gen3', '4b32ba944d7b2fe70ac1efb6cf99f691438ac707c313aaf9708325ba53a08e10');
const revised2 = network(
  'gen2',
  'e7f8e029bf17f5ddda05672c997a584b87c23e188715e6e4c7fbea65b6f40e88',
  experiment,
);
const revised3 = network(
  'gen3',
  '43a73b73746d41aa272c40b8100734ed9812cc4fb285d0db9b67e50dfb4be133',
  experiment,
);
const audit = process.argv.includes('--matched');
const variants = audit
  ? ([
      ['original3', later, later, 0],
      ['aligned2', revised2, revised2, 0],
      ['aligned3', revised3, revised3, 0],
      ['alignedHQ', revised3, original, 0],
      ['alignedField', original, revised3, 0],
      ['alignedReset', revised3, revised3, 3],
    ] as const)
  : ([
      ['old', original, original, 0],
      ['imitation', warm, warm, 0],
      ['both', learned, learned, 0],
      ['general', learned, original, 0],
      ['field', original, learned, 0],
      ['forgetGeneral', learned, learned, 1],
      ['forgetField', learned, learned, 2],
      ['forgetBoth', learned, learned, 3],
    ] as const);
const maps = [
  'neon_four_bells_standard',
  'neon_salt_plain_standard',
  'neon_long_orchard_wooded',
  'neon_lantern_relay',
];
// 0..13 are fresh. 14..25 revisit Neon's twelve already published test
// worlds, now trying the candidate in the other seat on each seed as well.
function setup(i: number) {
  if (i < 14) return { map: i < 12 ? maps[i % 4] : 'v4_supply_lines', seed: 68920000 + i };
  const j = i - 14,
    m = Math.floor(j / 4);
  return { map: maps[m], seed: 102850000 + m * 1000 + Math.floor((j % 4) / 2) * 10 + (j % 2) };
}
function play(start: number, seat: ArmyId, index: number) {
  const [team, hq, field, reset] = variants[index];
  const { map, seed } = setup(start);
  const game = loadGame(map)!;
  game.mission!.commandRules = FIELD_RULES;
  game.mission!.generals = ['balanced-v1', 'balanced-v1'];
  assert(!game.mission!.orders.length);
  game.seed = seed;
  const choices = [0, 0],
    resets = [0, 0];
  const dispatch: Council = {
    fingerprint: 'new39/' + hq.fingerprint + '/' + field.fingerprint + '/' + reset,
    pick(...args) {
      const [b, slot, duty, members, menu, prev] = args;
      assert(b.v.vision === 'fair-reports' && b.profile === 'balanced-v1' && menu.length > 1);
      if (b.v.side !== seat) return original.pick(...args);
      const n = slot < 0 ? 0 : 1;
      if (prev) assert.equal(prev.length, width(slot));
      choices[n]++;
      const wipe = (reset & (1 << n)) !== 0;
      if (wipe && prev) resets[n]++;
      const r = (slot < 0 ? hq : field).pick(b, slot, duty, members, menu, wipe ? initial(slot) : prev);
      assert(r.memory?.length === width(slot) && menu[r.index]);
      return wipe ? { ...r, memory: initial(slot) } : r;
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, dispatch);
  let accepted = 0,
    delivered = 0,
    prefix = '',
    first = '';
  const decisions: unknown[] = [];
  while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
    w.step();
    if (w.tick === 19) prefix = digestState(w.captureSnapshot());
    if (w.tick % 100 !== 20) continue;
    const s = w.mission!.current;
    const side = s.generalDecision!.sides[seat],
      chain = side.chain!;
    assert(
      side.vision === 'fair-reports' && !side.neuralFallback && chain.fingerprint === dispatch.fingerprint,
    );
    const orders = side.recipients
      .filter((v) => v.accepted)
      .map((v) => {
        const g = s.groups[v.groupIndex],
          f = g.field!.order;
        return [v.groupId, v.task, v.post, f.method, f.partner, f.x, f.z];
      });
    accepted += orders.length;
    delivered += side.recipients.length;
    const actions = [
      chain.directive,
      chain.focus,
      chain.transfers,
      chain.commanders.map((c) => c.tactic),
      orders,
    ];
    decisions.push([w.tick, ...actions]);
    if (w.tick === 20) first = digestState(actions);
  }
  const score = w.mission!.current.score;
  assert(w.winnerArmyId >= 0 && score.reason && first && prefix);
  return {
    team,
    map,
    seed,
    seat,
    reset,
    fingerprint: dispatch.fingerprint,
    prefix,
    first,
    decisions: digestState(decisions),
    choices,
    resets,
    accepted,
    delivered,
    winner: w.winnerArmyId,
    tick: w.tick,
    reason: score.reason,
    present: score.present.slice(),
    digest: w.getStateDigest(),
  };
}
const [from = 0, to = 26] = process.argv
  .slice(2)
  .filter((x) => x !== '--matched')
  .map(Number);
assert(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < to && to <= 26);
for (let start = from; start < to; start++)
  for (const side of [0, 1] as const) {
    const rows = variants.map((_, i) => play(start, side, i));
    assert(rows.every((r) => r.prefix === rows[0].prefix));
    for (const x of rows.slice(5)) assert.equal(x.first, rows[2].first);
    for (const r of rows) console.log(JSON.stringify(r));
  }
