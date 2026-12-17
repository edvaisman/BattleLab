/** Exercise command ownership across complete games, including randomly
 * selected legal decisions. None of these decisions affects game RNG. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame, catalog } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { active, canTransfer } from '../../packages/simulation-core/src/v3/chain/board.js';

function exercise(id: string, seed: number, random: boolean, limit: number) {
  const setup = loadGame(id)!;
  const m = setup.mission!;
  m.generals = ['command-rules', 'command-rules'];
  setup.seed = seed;
  const rng = new SeededRng('check-' + seed);
  const issued = new Set<string>(),
    methods = new Set<string>();
  const policy: Council = {
    fingerprint: 'test-only',
    pick(b, slot, _duty, units, options) {
      for (const option of options) {
        if ('transfers' in option) {
          for (const t of option.transfers) {
            const g = b.units.find((u) => u.index === t.unit)!;
            assert(canTransfer(g));
            assert(t.to >= 0 && t.to < b.sectors);
            assert.equal(t.from, active(g) ? g.sector : -1);
          }
        } else
          for (const a of option.orders) {
            assert(units.some((g) => g.id === a.groupId) && slot >= 0);
          }
      }
      return { index: Math.floor(options.length * rng.next()), logits: options.map(() => 0) };
    },
  };
  const w = new BattleSimulation(setup, false, undefined, undefined, random ? policy : undefined);
  let changes = 0,
    transfers = 0,
    loans = 0,
    combined = 0,
    shrink = 0,
    restore = 0;
  const previous: number[][] = [[], []];
  while (w.tick < limit && w.winnerArmyId === -1) {
    w.step();
    if (w.tick % 100 !== 20) continue;
    const state = w.mission!.current;
    for (const seat of [0, 1] as const) {
      const mem = state.generalDecision!.sides[seat];
      const c = mem.chain!;
      const all = c.commanders.flatMap((x) => x.members).concat(c.reserves, c.unavailable);
      const own = w.formations.filter((f) => f.armyId === seat).map((f) => f.index);
      assert.deepEqual(
        all.sort((a, b) => a - b),
        own,
      );
      const shape = c.commanders.map((x) => x.members.length);
      if (previous[seat].length) {
        shrink += Number(shape.some((n, i) => n < previous[seat][i]));
        restore += Number(shape.some((n, i) => n > previous[seat][i]));
      }
      previous[seat] = shape;
      issued.add(c.directive);
      transfers += c.transfers.length;
      loans += c.transfers.filter((t) => t.from >= 0).length;
      if (c.transfers.length > 1) combined++;
      for (const r of mem.recipients) {
        assert(r.accepted);
        const group = state.groups[r.groupIndex];
        assert.equal(group.lock, null);
        assert.equal(r.groupId, w.formations[r.groupIndex].id);
        const { method } = group.field!.order;
        if (method) methods.add(method);
        changes++;
      }
    }
  }
  console.log(
    JSON.stringify({
      id,
      seed,
      random,
      tick: w.tick,
      winner: w.winnerArmyId,
      changes,
      transfers,
      loans,
      combined,
      shrink,
      restore,
      issued: [...issued],
      methods: [...methods],
    }),
  );
}
if (process.argv.includes('--catalog')) {
  for (const row of catalog) if (row.section !== 'Classic') exercise(row.id, 16100000, false, 121);
} else {
  const ids = process.argv.slice(2);
  const jobs = ids.length
    ? ids
    : [
        'neon_salt_plain_standard',
        'neon_four_bells_standard',
        'neon_league_games',
        'neon_lantern_relay',
        'v3_court',
        'neon_long_orchard_clearing',
        'neon_north_market_peer_40v40',
        'v3_bellstone',
        'v3_district',
      ];
  for (const id of jobs) for (let j = 0; j < 3; j++) exercise(id, 16100000 + j, j > 0, 24500);
}
