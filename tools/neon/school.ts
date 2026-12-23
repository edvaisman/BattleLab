/** Neon Build II #14. Keep the published synthetic interruption separate
 * from the player order experiment. Neither path changes the live game. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { FIELD_RULES, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';

const dir = 'benchmarks/v3/neon/';
const raw = gunzipSync(readFileSync(dir + 'school-14.json.gz'));
assert.equal(
  createHash('sha256').update(raw).digest('hex'),
  '1c00339d502e39854eef2ce3b32c01c60b22e563c256e6c6b03803e229a34572',
);
const school = council(JSON.parse(raw.toString()));
const original = policyFor('neural-v2');
assert.equal(school.fingerprint, '4427ee3d8d2c8162');
assert.equal(original.fingerprint, '9b78151d1ad89335');
const roles = { scripted, school, original };
const assignments = [
  ['scripted', 'scripted'],
  ['scripted', 'school'],
  ['school', 'scripted'],
  ['school', 'school'],
  ['original', 'original'],
  ['original', 'school'],
  ['school', 'original'],
] as const;
const labels = ['baseline', 'fixed_gen_trained_cmd', 'trained_gen_fixed_cmd', 'trained_gen_trained_cmd'];
const maps = ['neon_four_bells_standard', 'v3_court', 'neon_lantern_relay', 'neon_salt_plain_standard'];
const seed0 = 68910000;

function run(scenario: string, seed: number, seat: ArmyId, index: number, hold: boolean, interruptTick = 0) {
  const setup = loadGame(scenario)!;
  const m = setup.mission!;
  assert.equal(m.orders.length, 0);
  setup.seed = seed;
  m.generals = ['command-rules', 'command-rules'];
  const reference = interruptTick > 0;
  if (!reference) m.commandRules = FIELD_RULES;
  const [hq, field] = assignments[index];
  const arm = labels[index];
  let interrupted = false,
    generalChoices = 0,
    commanderChoices = 0;
  const hybrid: Council = {
    fingerprint: reference
      ? 'v4-s2-l10-' + arm
      : 'school-v1/' + roles[hq].fingerprint + '/' + roles[field].fingerprint,
    pick(board, slot, duty, members, menu, previous) {
      assert.equal(board.v.vision, 'fair-reports');
      if (board.v.side !== seat) return scripted.pick(board, slot, duty, members, menu, previous);
      if (slot < 0) generalChoices++;
      else commanderChoices++;
      const change = reference && !interrupted && board.v.tick >= interruptTick;
      const choice = roles[slot < 0 ? hq : field].pick(
        board,
        slot,
        duty,
        members,
        menu,
        change ? undefined : previous,
      );
      assert(menu[choice.index] && menu.length > 1);
      if (!change) return choice;
      interrupted = true;
      return { ...choice, index: (choice.index + 1) % menu.length };
    },
  };
  const w = new BattleSimulation(setup, false, undefined, undefined, hybrid);
  const state = () => w.mission!.current;
  const memory = () => state().generalDecision!.sides[seat];
  const target = w.formations.find((f) => f.armyId === seat)!;
  const unit = target.index;
  const effect = { x: 0, z: 0, firstMove: 0, atObjective: 0, heldObjective: 0, lost: 0 };
  let present = 0,
    leading = 0,
    lastPost = -1;
  let accepted = false,
    released = false,
    locked = 0,
    activeAt = 0,
    orderedAt = 0,
    prefix = '';
  while (w.winnerArmyId < 0 && w.tick < m.seconds * 20) {
    if (!reference && w.tick === 219) {
      prefix = digestState(w.captureSnapshot());
      if (hold) accepted = w.mission!.queue(w, unit, 'hold');
    }
    if (w.tick === 379 && accepted) released = w.mission!.queue(w, unit, 'release');
    w.step();
    if (reference) continue;
    const g = state().groups[unit];
    if (accepted && w.tick >= 220 && w.tick < 380) {
      if (g.lock === 'hold') locked++;
      if (w.tick % 100 === 20) {
        assert(!memory().chain!.commanders.some((c) => c.members.includes(unit)));
        assert(!memory().recipients.some((q) => q.groupIndex === unit && q.accepted));
      }
    }
    if (released && w.tick === 380) assert.equal(g.lock, null);
    if (w.tick === 380) {
      effect.x = target.centroidX;
      effect.z = target.centroidZ;
    }
    if (w.tick >= 381 && !effect.lost) {
      if (!target.aliveCount || target.isRouting) effect.lost = w.tick;
      else {
        if (!effect.firstMove && Math.hypot(target.centroidX - effect.x, target.centroidZ - effect.z) >= 5)
          effect.firstMove = w.tick;
        const score = state().score;
        if (lastPost !== g.post) {
          present = 0;
          leading = 0;
          lastPost = g.post;
        }
        const zone = score.zones[g.post];
        const here =
          zone &&
          !g.lock &&
          (!g.rally || g.rally.phase === 'none') &&
          g.field!.inside >= Math.min(zoneQuorum(score), Math.ceil(target.initialCount / 5));
        present = here ? present + 1 : 0;
        leading = here && zone.leader === seat ? leading + 1 : 0;
        if (present === 20 && !effect.atObjective) effect.atObjective = w.tick;
        if (leading === 20 && !effect.heldObjective) effect.heldObjective = w.tick;
      }
    }
    if (w.tick % 100 === 20 && w.tick >= 420) {
      if (!activeAt && memory().chain!.commanders.some((c) => c.members.includes(unit))) activeAt = w.tick;
      if (!orderedAt && memory().recipients.some((q) => q.groupIndex === unit && q.accepted))
        orderedAt = w.tick;
    }
  }
  const winner = w.winnerArmyId,
    ticks = w.tick,
    reason = state().score.reason,
    digest = w.getStateDigest();
  assert(winner >= 0 && reason);
  const common = { scenario, seed, winner, ticks, generalChoices, commanderChoices, reason, digest };
  if (reference) return { arm, ...common, interruptTick, interruptionsTriggered: +interrupted };
  const summaries = w.getArmySummaries();
  return {
    ...common,
    seat,
    hq,
    field,
    hold,
    prefix,
    group: target.id,
    accepted,
    released,
    locked,
    activeAt,
    orderedAt,
    effect: { ...effect, zones: state().score.zones.length, alive: target.aliveCount },
    casualties: summaries.map((x) => x.casualties),
    remaining: state().score.present.slice(),
  };
}

if (process.argv[2] === 'reference') {
  const refs = readFileSync(dir + 'school-14-reference.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((row) => JSON.parse(row));
  assert.equal(refs.length, 24);
  for (const [i, r] of refs.entries()) {
    assert(r.seed === 89850000 + (i % 6) && r.arm === labels[Math.floor(i / 6)]);
    const out = run(r.scenario, r.seed, 0, Math.floor(i / 6), false, r.interruptTick);
    assert.deepEqual(out, r);
    console.log(JSON.stringify(out));
  }
} else {
  const offset = Number(process.argv[2] ?? 0),
    stride = Number(process.argv[3] ?? 1);
  assert(Number.isSafeInteger(offset) && Number.isSafeInteger(stride) && offset >= 0 && stride > offset);
  for (let i = offset; i < 112; i += stride) {
    const start = Math.floor(i / 14),
      seat = (Math.floor(i / 7) % 2) as ArmyId,
      index = i % 7;
    const pair = [false, true].map((hold) =>
      run(maps[start % 4], seed0 + start, seat, index, hold),
    ) as ReturnType<typeof run>[];
    assert(pair.every((r) => 'prefix' in r && r.prefix.length === 16));
    const [base, stop] = pair;
    assert('prefix' in base && 'prefix' in stop && base.prefix === stop.prefix);
    if (!stop.accepted) assert.equal(base.digest, stop.digest);
    console.log(JSON.stringify({ i, pair }));
  }
}
