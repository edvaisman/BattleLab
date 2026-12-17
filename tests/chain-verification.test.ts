import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { audit, snapshot } from '../tools/command-chain/verify.js';
import { checkSnapshot } from '../tools/neon-chain-roster/checker.js';
import { match } from '../tools/command-chain/duel.js';

describe('Independent formation and physical execution checks', () => {
  it('accounts for both armies through a player handoff on two review boundaries', () => {
    const row = audit('neon_salt_plain_standard', 16900000, ['command-rules', 'command-rules'], {
      manual: true,
      limit: 220,
    });
    expect(row.counts.reviews).toBe(3);
    expect(row.counts.locked).toBe(2);
    expect(row.counts.removed).toBeGreaterThanOrEqual(2);
    expect(row.counts.joined).toBeGreaterThanOrEqual(2);
  });
  it('separates the roster at dispatch from an automatic recall on the same tick', () => {
    const game = loadGame('neon_salt_plain_standard')!;
    game.seed = 16920000;
    game.mission!.generals = ['command-rules', 'command-rules'];
    const atReview = () => {
      if (w.tick === 1020) {
        const now = snapshot(w);
        expect(now.units[1]).toMatchObject({ id: 'sp_a2', heldBack: false });
        expect(checkSnapshot(now).ok).toBe(true);
      }
    };
    expect(() => new BattleSimulation(game, true, undefined, undefined, undefined, atReview)).toThrow(
      /Offline/,
    );
    const w: BattleSimulation = new BattleSimulation(game, false, undefined, undefined, undefined, atReview);
    while (w.tick < 1020) w.step();
    const u = w.mission!.current.groups[1];
    expect(u.released).toBe(false);
    expect(u.field!.order).toMatchObject({ task: 'reserve', tick: 1020 });
    expect(u.field!.order.issuer).toBeUndefined();
    expect(
      audit('neon_salt_plain_standard', game.seed, ['command-rules', 'command-rules'], { limit: 1020 }).counts
        .reviews,
    ).toBe(11);
  });
  it('detects ownership corruption on actual commander rosters', () => {
    const game = loadGame('v3_district')!;
    game.mission!.generals = ['command-rules', 'command-rules'];
    const w = new BattleSimulation(game, false);
    while (w.tick < 20) w.step();
    const record = snapshot(w);
    expect(checkSnapshot(record).violations).toEqual([]);
    const first = record.commanders[0].memberIds[0];
    record.commanders.find((c) => c.side === 1)!.memberIds.push(first);
    expect(checkSnapshot(record).violations.map((v) => v.code)).toEqual(
      expect.arrayContaining(['DUPLICATE_MEMBERSHIP', 'CROSS_SIDE_OWNERSHIP']),
    );
  });
  it('matches the ordinary evaluator, including both armies’ scoring arrivals, without altering play', () => {
    const id = 'neon_salt_plain_standard',
      seed = 16900001;
    const trial = audit(id, seed, ['command-rules', 'command-rules']);
    const game = match(
      { id, seed, opening: 'free', candidate: 'command-rules', opponent: 'command-rules' },
      0,
    );
    expect(trial.digest).toBe(game.digest);
    expect(trial.counts.changes).toBeGreaterThan(0);
    for (const [seat, m] of [game.candidate, game.opponent].entries()) {
      expect(trial.execution[seat]).toMatchObject({
        accepted: m.orders,
        objectiveNewOrders: m.routes,
        arrived: m.arrived,
        scoring: m.scoring,
      });
    }
  });
});
