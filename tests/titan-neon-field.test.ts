import { describe, it, expect } from 'vitest';
import { firstChoice } from '../tools/titan-trial/neon-field/large.js';
import { History, difference } from '../tools/titan-trial/neon-field/history.js';
import { instruction } from '../tools/titan-trial/neon-field/response.js';
import { small } from '../tools/titan-trial/neon-field/small.js';

describe('Team 3 paired orders', () => {
  it('compares only active transfers with the best offered non-transfer and keeps ties stable', () => {
    const input = (from: number, tick = 120, slot = -1) =>
      [
        { v: { tick, side: 1 }, units: [{ people: 34, initial: 40 }] },
        slot,
        'continue',
        [],
        [
          { id: 'continue', focus: -1, transfers: [] },
          { id: 'deploy', focus: 1, transfers: [{ unit: 4, from: -1, to: 1 }] },
          { id: 'reinforce', focus: 0, transfers: [{ unit: 6, from, to: 0 }] },
          { id: 'reinforce', focus: 2, transfers: [{ unit: 5, from, to: 2 }] },
        ],
        [0.2],
      ] as unknown as Parameters<typeof firstChoice>[0];
    const vote = { index: 1, logits: [0, 3, 2, 2], memory: [0.1] };
    expect(firstChoice(input(-2), vote)).toBeUndefined();
    expect(firstChoice(input(-1), vote)).toBeUndefined();
    expect(firstChoice(input(1, 20), vote)).toBeUndefined();
    expect(firstChoice(input(1, 120, 0), vote)).toBeUndefined();
    expect(firstChoice(input(1), vote)).toMatchObject({
      ownAlive: 34,
      ownInitial: 40,
      normalIsTransfer: false,
      transferIndex: 2,
      noTransferIndex: 1,
      menuTransferCount: 2,
      transferFocus: 0,
    });
    expect(() => firstChoice(input(1), { ...vote, index: 0 })).toThrow();
  });
  it('limits a substitution to the correct leader, army and time', () => {
    const job = {
      start: { map: 'v3_contested_ridge', seed: 19000000, seat: 0, rival: 'daring-v1' },
      transfer: true,
      first: 920,
      reply: 1420,
      counter: 1520,
      special: true,
    } as const;
    for (const test of ['stock', 'rival', 'ours', 'both', 'spread'] as const) {
      const calls = [];
      for (const tick of [920, 1420, 1520, 1620])
        for (const side of [0, 1])
          for (const slot of [-1, 0, 1, 2]) {
            const v = instruction(job, test, side, tick, slot);
            if (v) calls.push([tick, side, slot, v]);
          }
      const early = [1420, 1, -1, 'continue'],
        late = [1520, 0, -1, 'continue'];
      expect(calls).toEqual(
        { stock: [], rival: [early], ours: [late], both: [early, late], spread: [[1520, 0, 1, 'spread']] }[
          test
        ],
      );
    }
    expect(instruction({ ...job, transfer: false }, 'spread', 0, 1520, 1)).toBeUndefined();
    expect(instruction({ ...job, counter: null }, 'both', 0, 1520, -1)).toBeUndefined();
  });
  it('distinguishes selection, accepted targets and physical effects only through the shared ending', () => {
    const a = new History(),
      b = new History();
    const work = { tick: 20, unit: 3, post: 0, task: 'secure', method: 'brace', partner: -1, x: 10, z: 4 };
    a.work[0].push(work);
    b.work[0].push({ ...work, x: 10.001 });
    a.work[1].push({ ...work, tick: 120, unit: 11 });
    for (let i = 1; i <= 128; i++) {
      const p = { positions: 'a', people: '3/4', control: '1/2' };
      a.frames.push(p);
      if (i < 120) b.frames.push({ ...p, positions: i >= 25 ? 'b' : 'a', control: i >= 33 ? '1/3' : '1/2' });
    }
    expect(difference(a, b, 0)).toEqual({ own: 20, reply: null, move: 25, troops: null, points: 33 });
    expect(difference(a, b, 1)).toMatchObject({ own: null, reply: 20 });
  });
  it('replays the submitted North Market control and a single local substitution', () => {
    const r = small({ map: 'neon_north_market_peer_40v40', seed: 19020000, seat: 0 });
    expect(r.submitted.learned.finalDigest).toBe('a0f0a9b6aa5a7816');
    expect(r.first.choice).toMatchObject({
      slot: 0,
      tick: 20,
      learnedTactic: 'combine',
      scriptedTactic: 'continue',
    });
    expect(r.first.once).toEqual({ own: 20, reply: 220, move: 25, troops: 184, points: 218 });
    expect(r.stock.body).toBe(r.original.body);
  }, 120000);
});
