import { describe, it, expect } from 'vitest';
import { byProtocol, updateNumber } from '../tools/command-chain/selection.js';
import { bestFor, chooseFinal } from '../tools/command-chain/finalists.js';

const trial = (name: string, score = 0.6, matched = 0.5, margin = 37) => ({
  name,
  score,
  weights: name === 'rules' ? null : 'e'.repeat(64),
  boards: [{ score: matched, margin }],
});

describe('Frozen development protocol', () => {
  it('resolves an exact tie by matched score, margin, earlier update and run name in order', () => {
    const rows = [
      trial('mixed-100'),
      trial('mixed-40'),
      trial('guided-20'),
      trial('league-60', 0.6, 0.5, 38),
      trial('preference'),
      trial('repeat-20', 0.6, 0.6, -100),
      trial('example-60', 0.7, 0.2, -120),
    ];
    expect(rows.sort(byProtocol).map((x) => x.name)).toEqual([
      'example-60',
      'repeat-20',
      'league-60',
      'guided-20',
      'preference',
      'mixed-40',
      'mixed-100',
    ]);
    expect(updateNumber('preference')).toBe(20);
    expect(updateNumber('120')).toBe(120);
  });
  it('requires all scheduled checkpoints and ignores exploratory modifications and controls', () => {
    const rows = [
      trial('mixed-0', 1),
      trial('mixed-20-skip', 0.95),
      trial('rules', 0.9),
      trial('mixed-100', 0.8),
      trial('mixed-20'),
      trial('mixed-40'),
      trial('mixed-60'),
      trial('mixed-80'),
      trial('mixed-120'),
    ];
    expect(bestFor('mixed', rows).name).toBe('mixed-100');
    expect(() => bestFor('mixed', rows.slice(0, -1))).toThrow(/every checkpoint/);
    expect(() => bestFor('mixed', [...rows, trial('mixed-20')])).toThrow(/every checkpoint/);
  });
  it('cannot silently select the stronger teacher or substitute another checkpoint at confirmation', () => {
    const finalists = ['guided-20', 'mixed-100', 'league-40', 'repeat-60', 'preference'].map((n) => trial(n));
    const ranked = [trial('rules', 1), trial('teacher', 0.95), trial('untrained', 0.9), ...finalists];
    expect(chooseFinal(ranked, finalists)).toEqual(finalists[0]);
    expect(() => chooseFinal(ranked.slice(1), finalists)).toThrow(/every control/);
    expect(() =>
      chooseFinal(
        ranked.map((t) => (t.name === 'league-40' ? { ...t, weights: 'c'.repeat(64) } : t)),
        finalists,
      ),
    ).toThrow(/changed/);
  });
});
