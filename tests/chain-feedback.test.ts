import { describe, it, expect } from 'vitest';
import { TeamCredit } from '../tools/command-chain/feedback.js';

describe('Time and ownership of team rewards', () => {
  it('closes the previous decision before the next sample and skips past points for a new command', () => {
    const t = new TeamCredit(0, 'decision'),
      other = new TeamCredit(1, 'decision');
    const [a, b, c, d, e] = Array.from({ length: 5 }, () => ({ reward: 0 }));
    t.score(19, 0.01, -1);
    t.choose(-1, a, 0.01);
    other.choose(-1, d, 0.01);
    t.score(20, 0.05, -1);
    t.score(100, 0.08, -1);
    // At 120 the actor can already be 0.14 ahead from the previous action.
    t.choose(-1, b, 0.14);
    other.choose(-1, e, 0.14);
    expect(a.reward).toBeCloseTo(0.13);
    expect(d.reward).toBeCloseTo(-0.13);
    t.choose(0, c, 0.14);
    t.score(120, 0.18, -1);
    // Tick 220 has no discretionary action, hence no new transition.
    t.score(220, 0.2, -1);
    t.score(238, 0.27, 1);
    other.score(238, 0.27, 1);
    expect(b.reward).toBeCloseTo(0.13 - 1);
    expect(b.reward).toBe(c.reward);
    expect(b.reward).toBe(-e.reward);
    expect(a.reward + b.reward).toBeCloseTo(0.27 - 0.01 - 1);
    expect(() => t.score(239, 0, 1)).toThrow();
    expect(() => t.choose(0, { reward: 0 }, 0)).toThrow();
  });
  it('preserves the 20-tick convention of the first runs and exposes the shifted part', () => {
    const [a, b, c, d] = Array.from({ length: 4 }, () => ({ reward: 0 }));
    const old = new TeamCredit(0, 'interval'),
      live = new TeamCredit(0, 'decision');
    old.choose(1, a, 0);
    live.choose(1, c, 0);
    for (const t of [old, live]) t.score(100, 0.4, -1);
    old.choose(1, b, 0.6);
    live.choose(1, d, 0.6);
    for (const t of [old, live]) t.score(120, 0.65, 2);
    expect(a.reward).toBe(0.4);
    expect(b.reward).toBeCloseTo(0.25);
    expect(c.reward).toBe(0.6);
    expect(d.reward).toBeCloseTo(0.05);
    expect(a.reward + b.reward).toBe(c.reward + d.reward);
  });
  it('applies the terminal sign even when the only choice is on the final tick', () => {
    for (const side of [0, 1] as const)
      for (const winner of [0, 1, 2]) {
        const empty = new TeamCredit(side, 'decision');
        expect(() => empty.score(19, 0, winner)).not.toThrow();
        const final = new TeamCredit(side, 'decision'),
          row = { reward: 0 };
        final.choose(0, row, 0);
        final.score(120, 0, winner);
        expect(row.reward).toBe(winner === 2 ? 0 : winner === side ? 1 : -1);
      }
  });
});
