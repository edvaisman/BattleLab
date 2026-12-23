import { matchField } from '../tools/command-chain/field-race.js';
import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  chooser,
  dispatch,
  menu,
  reference,
  setup,
  type Fixture,
} from '../tools/command-chain/field-menu.js';
import type { Council } from '../packages/simulation-core/src/v3/chain/review.js';

const salt: Fixture = { id: 'neon_salt_plain_standard', rival: 'fair', seat: 0, seed: 19991011 };
const north: Fixture = { id: 'neon_north_market_peer_40v40', rival: 'self', seat: 1, seed: 19990113 };
describe('Isolate one field decision', () => {
  it.each([salt, north])(
    'matches ordinary deployment on $id and reproduces the selected order from the save',
    (job) => {
      const row = menu(job, reference, 20);
      const w = new BattleSimulation(setup(job), false);
      while (w.winnerArmyId < 0 && w.tick < w.mission!.spec.seconds * 20) w.step();
      expect(w.winnerArmyId).toBeGreaterThanOrEqual(0);
      expect(row.base.digest).toBe(w.getStateDigest());
      const d = row.decision!;
      expect(d.tick).toBe(20);
      expect(row.branches.length).toBeGreaterThan(1);
      expect(row.branches[d.selected].digest).toBe(row.base.digest);
      expect(row.branches.map((b) => b.label)).toEqual(d.labels);
      expect(new Set(row.branches.map((b) => JSON.stringify(b.orders))).size).toBeGreaterThan(1);
      expect(new Set(row.branches.map((b) => b.motion)).size).toBeGreaterThan(1);
    },
    30000,
  );
  it('preserves a late ineligible start and a genuine no-motion result', () => {
    const missed = menu(north, reference, 50000);
    expect(missed.decision).toBeUndefined();
    expect(missed.branches).toEqual([]);
    expect(missed.base.winner).toBeGreaterThanOrEqual(0);
    const r = menu({ ...north, seat: 0 }, reference);
    expect(r.decision?.tick).toBe(820);
    expect(r.branches.map((b) => b.label)).toEqual(['near', 'spread']);
    expect(r.branches[0].orders).not.toEqual(r.branches[1].orders);
    expect(r.branches[0].motion).toEqual(r.branches[1].motion);
    expect(r.branches[0].utility).toEqual(r.branches[1].utility);
  }, 30000);
  it('keeps the General and opponent frozen and never dispatches a player-held unit', () => {
    const job = { ...north, rival: 'neural-v2' as const };
    const game = setup(job);
    const index = game.formations.findIndex((f) => f.armyId === job.seat);
    const group = game.formations[index].id;
    game.mission!.orders = [
      { tick: 20, group, order: 'hold' },
      { tick: 131, group, order: 'release' },
    ];
    let decisions = 0;
    const flip: Council = {
      fingerprint: 'test-flip',
      pick(...args) {
        expect(args[0].v.side).toBe(job.seat);
        expect(args[1]).toBeGreaterThanOrEqual(0);
        decisions++;
        const pick = reference.pick(...args);
        return { ...pick, index: (pick.index + 1) % pick.logits.length };
      },
    };
    const w = new BattleSimulation(game, false, undefined, undefined, chooser(job, flip, 'learn'));
    const step = (n: number) => {
      while (w.tick < n) w.step();
    };
    for (const t of [20, 120]) {
      step(t);
      expect(w.mission!.current.groups[index].lock).toBe('hold');
      expect(dispatch(w, job.seat).work.some((r) => r.j === index)).toBe(false);
      expect(w.mission!.current.generalDecision!.sides[job.seat].chain!.unavailable).toContain(index);
    }
    step(220);
    expect(w.mission!.current.groups[index].lock).toBeNull();
    expect(decisions).toBeGreaterThan(0);
  });
  it('uses the live field release for all three large games and the original for small matches', () => {
    for (const id of ['v3_contested_ridge', 'v3_mixed_crossing', 'v4_wooded_valley']) {
      const game = setup({ ...salt, id, rival: 'balanced-v1' });
      expect(game.mission!.commandRules).toBe('profiles-v8');
      expect(game.mission!.generals).toEqual(['neural-v2', 'balanced-v1']);
      expect(() => setup({ ...salt, id })).toThrow();
    }
    expect(setup(salt).mission!.commandRules).toBeUndefined();
  });
});

describe('Compare the field networks with the same General', () => {
  it('reproduces the first alternative in a separate full match', () => {
    const row = menu(salt, reference, 20);
    const d = row.decision!;
    const index = (d.selected + 1) % d.labels.length;
    const change: Council = {
      fingerprint: 'changed-head',
      pick(...args) {
        const p = reference.pick(...args);
        return args[1] === d.slot && args[0].v.tick === d.tick ? { ...p, index } : p;
      },
    };
    const base = matchField(salt, reference, 'released');
    const once = matchField(salt, change, 'once');
    const fitted = matchField(salt, change, 'learn');
    expect(base.base.digest).toBe(row.base.digest);
    expect(once.first).toBe(base.first);
    expect(once.change).toEqual(fitted.change);
    expect(once.base.digest).toBe(row.branches[index].digest);
    expect(fitted.orders).toBe(once.orders);
    expect(fitted.base.score).toBe(once.base.score);
  }, 30000);

  it('counts the same game from opposite seats once apiece', () => {
    const game = { ...north, rival: 'neural-v2' as const };
    const a = matchField({ ...game, seat: 0 }, reference, 'released');
    const b = matchField({ ...game, seat: 1 }, reference, 'released');
    expect(a.base.digest).toBe(b.base.digest);
    expect(a.base.score + b.base.score).toBe(1);
  }, 30000);
});
