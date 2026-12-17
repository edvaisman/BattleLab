import { describe, it, expect } from 'vitest';
import { contrasts, effects, verifySymmetry } from '../tools/command-chain/factorial.js';
import { duel, type Player } from '../tools/command-chain/duel.js';
import type { Row } from '../tools/command-chain/bench.js';
import { scripted } from '../packages/simulation-core/src/v3/chain/review.js';

const stub = '1'.repeat(64);
function play(candidate: Player): Row {
  const offline = candidate !== 'command-rules' && candidate !== 'fair';
  return {
    version: 1,
    v1: '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    weights: offline ? stub : null,
    ...duel(
      { id: 'neon_long_orchard_clearing', seed: 17499001, candidate, opponent: 'fair', opening: 'release' },
      offline ? scripted : undefined,
    ),
  };
}

describe('Crossing both command levels in matched worlds', () => {
  it('assigns overlapping gains to the interaction', () => {
    const one = { rules: 0, general: 1, commanders: 1, both: 1 };
    const r = effects([one, one]);
    expect(r.general.effect).toBe(0.5);
    expect(r.commander.effect).toBe(0.5);
    expect(r.interaction).toEqual({ effect: -1, interval95: [-1, -1] });
    const offset = effects([one, { rules: 1, general: 0, commanders: 0, both: 0 }]);
    expect(offset.interaction).toEqual({ effect: 0, interval95: [-1, 1] });
  });
  it('verifies the Fair seat swap down to the last tick and commands', () => {
    const fair = play('fair');
    verifySymmetry([fair]);
    fair.games[0].digest = 'other';
    expect(() => verifySymmetry([fair])).toThrow(/world changed/);
  });
  it('returns a zero effect for identical decisions and rejects changed weights and openings', () => {
    const rules = play('command-rules'),
      general = play('general'),
      commanders = play('commanders'),
      both = play('both');
    const compare = () => contrasts([rules], [general], [commanders], [both]);
    const report = compare();
    expect(report.changed).toEqual([]);
    expect(report.interaction.effect).toEqual(0);
    expect(report.conditional.commandersWithLearnedArmy.changed).toEqual(0);
    both.weights = 'different';
    expect(compare).toThrow();
    both.weights = stub;
    for (const g of both.games) g.common = 'other';
    expect(compare).toThrow(/Shared opening/);
  });
});
