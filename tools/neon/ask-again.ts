/** Diagnostic only. A player sees a refusal, waits one review and may
 * ask again. Use no future information, policy hooks or altered menus.
 * The live game never repeats an order on the player's behalf. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, profileGame, type ArmyId } from '@battlelab/scenario-schema';
import { fieldGames } from '../../apps/web/src/livemap/fieldGames.js';

const spec = fieldGames.link;
type Row = {
  key: string;
  seed: number;
  seat: ArmyId;
  group: string;
  prefix: string;
  receipt: { slot: number; status: string };
  outcomes: { points: number[]; winner: number; tick: number; remaining: number[] }[];
};
function run(r: Row) {
  const game = profileGame(spec.id, r.seed)!;
  game.mission!.generals = r.seat ? [spec.teams[1], spec.teams[0]] : [...spec.teams];
  game.mission!.commandRules = FIELD_RULES;
  const w = new BattleSimulation(game, false);
  const unit = w.formations.findIndex((f) => f.id === r.group && f.armyId === r.seat);
  assert(unit >= 0);
  const m = w.mission!;
  while (w.tick < spec.review - 1) w.step();
  assert.equal(digestState(w.captureSnapshot()), r.prefix);
  let stop = 'expired',
    review = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    // A one-review request must never follow the unit to another officer.
    const staff = m.current.generalDecision!.sides[r.seat].chain!;
    if (!staff.commanders[r.receipt.slot].members.includes(unit)) {
      stop = 'reassigned';
      break;
    }
    const due = spec.review + 100 * attempt;
    if (!m.queue(w, unit, spec.request)) {
      stop = 'notEligible';
      break;
    }
    while (w.winnerArmyId < 0 && w.tick < due) w.step();
    if (w.tick !== due) {
      stop = 'finished';
      break;
    }
    const response = m.current.fieldOrders![attempt];
    assert(response.tick === due && response.unit === unit && response.request === spec.request);
    if (!attempt) assert.deepEqual(response, r.receipt);
    if (response.status === 'accepted') {
      stop = 'accepted';
      review = due;
      break;
    }
    if (response.status !== 'refused') {
      stop = response.status;
      break;
    }
  }
  while (w.winnerArmyId < 0 && w.tick < m.spec.seconds * 20) w.step();
  const s = m.current.score;
  assert(w.winnerArmyId >= 0 && s.reason);
  const outcome = {
    tick: w.tick,
    winner: w.winnerArmyId,
    points: controlPoints(s.controlTicks!),
    remaining: s.present.slice(),
  };
  if (!review)
    for (const key of ['tick', 'winner', 'remaining', 'points'] as const)
      assert.deepEqual(outcome[key], r.outcomes[0][key]);
  return {
    seed: r.seed,
    seat: r.seat,
    group: r.group,
    stop,
    review,
    orders: m.spec.orders,
    receipts: m.current.fieldOrders,
    ...outcome,
    reason: s.reason,
    digest: w.getStateDigest(),
  };
}
const rows = gunzipSync(readFileSync('benchmarks/v3/neon/repeated-calls.jsonl.gz'))
  .toString()
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s) as Row)
  .filter((r) => r.key === 'link');
assert.equal(rows.length, 16);
for (const row of rows) console.log(JSON.stringify(run(row)));
