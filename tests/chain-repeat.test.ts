import { describe, it, expect } from 'vitest';
import type { Council } from '../packages/simulation-core/src/v3/chain/review.js';
import type { Board, DirectivePlan } from '../packages/simulation-core/src/v3/chain/types.js';
import { repeated } from '../tools/command-chain/repeat/experiment.js';

function option(id: DirectivePlan['id'], focus: number): DirectivePlan {
  return { id, focus, transfers: [], goal: id, score: 0 };
}
function exercise(mode: Parameters<typeof repeated>[1]) {
  const state = [0.2, 0.7, -0.4];
  const brain: Council = {
    fingerprint: 'fixed',
    pick(...args) {
      return { index: args[4].length - 1, logits: args[4].map((_, i) => i), memory: state };
    },
  };
  const { policy, log } = repeated(brain, mode);
  function step(tick: number, focus: number, arrivals: number[] = [], remove = false) {
    const m = [
      option('protect', (focus + 1) % 3),
      option('continue', -1),
      option('protect', focus),
      option('press', focus),
    ];
    if (remove) m.splice(2, 1);
    const b = {
      v: { tick, vision: 'fair-reports', dispatches: arrivals.map((arrives) => ({ arrives })) },
    } as unknown as Board;
    const before = structuredClone([b, m]);
    const vote = policy.pick(b, -1, 'continue', [], m, state.slice());
    expect([b, m]).toEqual(before);
    expect(vote.memory).toBe(state);
    expect(vote.logits).toEqual(m.map((_, i) => i));
    return m[vote.index].id;
  }
  return { step, log };
}

describe('Spacing repeated advances by the same General', () => {
  it('compares the last discretionary front, counts new delivered reports and protects that front', () => {
    const { step, log } = exercise('cover');
    expect(step(20, 1)).toBe('press');
    expect(step(120, 0)).toBe('press');
    expect(step(720, 0, [120, 220, 720, 721])).toBe('protect');
    expect(log.first).toMatchObject({
      earlier: { id: 'press', tick: 120, focus: 0 },
      focus: 0,
      tick: 720,
      gap: 600,
      arrivals: 2,
      normal: 3,
      cover: 2,
      wait: 1,
    });
    expect(log.changes).toEqual([{ tick: 720, proposed: 3, issued: 2 }]);
    expect(step(820, 0)).toBe('press');
    expect(step(920, 0)).toBe('press');
    expect(log.changes).toHaveLength(1);
    expect(log.repeats).toBe(2);
  });
  it('remembers what was actually issued after a substitution and restores the next press', () => {
    const order = (arm: Parameters<typeof repeated>[1]) => {
      const { step } = exercise(arm);
      return [20, 120, 220, 320, 420].map((t) => step(t, 1));
    };
    expect(order('space')).toEqual(['press', 'continue', 'press', 'continue', 'press']);
    expect(order('wait')).toEqual(['press', 'continue', 'press', 'press', 'press']);
    expect(order('natural')).toEqual(Array(5).fill('press'));
    expect(order('null')).toEqual(order('natural'));
  });
  it('refuses an incomplete menu even when a different front has a legal Protect option', () => {
    const { step } = exercise('cover');
    step(20, 1);
    expect(() => step(120, 1, [], true)).toThrow();
  });
});
