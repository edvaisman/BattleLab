import { expect, it, describe } from 'vitest';
import { effects } from '../tools/command-chain/effects.js';
import { scripted } from '../packages/simulation-core/src/v3/chain/review.js';

describe('Separating command acceptance from physical execution', () => {
  it('traces one commander decision through a 40 versus 40 game', () => {
    const result = effects('neon_north_market_peer_40v40', 16600000, 0, scripted);
    expect(result.eligible).toBe(true);
    expect(result.start?.directive).toBe('deploy');
    const e = result.events!;
    expect(e.motion.tick).toBe(20);
    expect(e.combat.tick).toBeGreaterThan(e.motion.tick);
    expect(e.report.tick).toBeGreaterThan(e.combat.tick);
    expect(e.roster.tick).toBeGreaterThan(e.report.tick);
    expect(e.followUp.tick).toBeGreaterThan(e.roster.tick);
    expect(e.army.tick).toBe(e.followUp.tick);
    expect(result.chosen.winner).toBe(result.other!.winner);
  });
  it('records that the same gate route can mask different instructions until reassignment', () => {
    const result = effects('v3_court', 16600000, 0, scripted);
    expect(result.interventionTick).toBe(120);
    const path = result.routeSamples!;
    const [a, b] = path[0];
    expect(a.unit).toBe('side0_4');
    expect(a.phase).toBe('gate');
    expect(a.leg).not.toEqual(b.leg);
    expect(a.anchor).toEqual(b.anchor);
    expect(path.some(([x, y]) => x.phase === 'crossing' && x.reason === y.reason)).toBe(true);
    expect(path.some(([x, y]) => x.assigned === 820 && y.assigned === 820)).toBe(true);
    expect(result.events!.motion).toBeUndefined();
    expect(result.events!.combat).toBeUndefined();
    expect(result.chosen.damage).toBe(result.other!.damage);
    expect(result.chosen.digest).not.toBe(result.other!.digest);
  }, 60000);
});
