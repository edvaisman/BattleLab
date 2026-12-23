/** Inspect the actual legal tactics, including reviews with no choice where
 * Council.pick is skipped. All hypothetical menus are discarded. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, profileGame } from '@battlelab/scenario-schema';
import { fieldGames } from '../../apps/web/src/livemap/fieldGames.js';
import { free } from '../../packages/simulation-core/src/v3/chain/board.js';
import * as field from '../../packages/simulation-core/src/v3/chain/commander.js';

type Case = {
  key: string;
  seed: number;
  seat: 0 | 1;
  prefix: string;
  group: string;
  receipt: { status: string; normal: string };
};
const read = (raw: string): Case[] =>
  raw
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .filter((r) => r.key === 'link');
const source = 'benchmarks/v3/neon/';
const original = field.tacticsFor;
function play(r: Case) {
  const spec = fieldGames.link;
  const game = profileGame(spec.id, r.seed)!;
  game.mission!.commandRules = FIELD_RULES;
  game.mission!.generals = r.seat ? [spec.teams[1], spec.teams[0]] : [...spec.teams];
  const w = new BattleSimulation(game, false);
  const unit = w.formations.findIndex((f) => f.id === r.group);
  assert(unit >= 0 && w.formations[unit].armyId === r.seat);
  // HQ also previews menus under possible directives. Retain the last
  // call for this slot and tick, after the General selects the real task.
  const reviews = new Map<number, { t: number; ids: string[]; [key: string]: unknown }>();
  const spy = vi.spyOn(field, 'tacticsFor').mockImplementation((board, slot, duty, members, incoming) => {
    const real = original(board, slot, duty, members, incoming);
    const t = board.v.tick;
    if (board.v.side !== r.seat || t < 720 || !members.some((m) => m.index === unit)) return real;
    assert.equal(board.v.vision, 'fair-reports');
    const ids = real.map((p) => p.id);
    if (t !== 1120) {
      reviews.set(t, { t, duty, slot, ids });
      return real;
    }
    const latest = members.map((u) => ({
      id: u.id,
      age: t - u.lastAssigned,
      free: free(u),
      role: u.role,
      incoming: incoming.has(u.index),
      tired: u.energy <= 0.22 || u.stress >= 0.42,
      stock: u.stock,
      method: u.method,
      protected: u.protected,
      committed: u.committed,
      available: u.available,
    }));
    const test = (clear: boolean, change: boolean) => {
      // Rerun the same menu builder with one input varied. Do not dispatch anything.
      const candidates = clear
        ? members.map((m) => ({ ...m, lastAssigned: Math.min(t - 400, m.lastAssigned) }))
        : members;
      return original(board, slot, change ? 'reinforce' : duty, candidates, incoming).map((p) => p.id);
    };
    reviews.set(t, {
      t,
      slot,
      duty,
      ids,
      latest,
      aged: test(true, false),
      reinforce: test(false, true),
      both: test(true, true),
      orders: real.map((q) => q.orders.map((o) => [o.groupIndex, o.method, o.partner, o.x, o.z])),
    });
    return real;
  });
  try {
    while (w.tick < 1119) w.step();
    assert.equal(digestState(w.captureSnapshot()), r.prefix);
    assert(w.mission!.queue(w, unit, 'ask-combine'));
    while (w.tick < 1520 && w.winnerArmyId < 0) w.step();
    const receipt = w.mission!.current.fieldOrders![0];
    assert.deepEqual(receipt, r.receipt);
    assert(reviews.get(1120)?.ids.includes(receipt.normal!));
    console.log(
      'REVIEW',
      JSON.stringify({ seed: r.seed, seat: r.seat, receipt, reviews: [...reviews.values()] }),
    );
  } finally {
    spy.mockRestore();
  }
}
it('recovers the same field request and inspects the menu without changing it', () => {
  const rows = [
    ...read(gunzipSync(readFileSync(source + 'call-traces.jsonl.gz')).toString()),
    ...read(gunzipSync(readFileSync(source + 'repeated-calls.jsonl.gz')).toString()),
  ];
  assert.equal(rows.length, 17);
  for (const r of rows) play(r);
});
