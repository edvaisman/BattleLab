import { expect, it } from 'vitest';
import { advance, whichPhase, lateArms } from '../tools/titan-trial/maneuver/planner.js';

it('counts the single report once and separates public control from elapsed time', () => {
  for (const seen of [0, 1]) {
    expect(advance('submitted', 'opening', 920, 'other', seen)).toBe('pivot');
    expect(advance('clock', 'opening', 920, 'other', seen)).toBe('opening');
    expect(advance('submitted', 'opening', 920, 'neither', seen)).toBe('opening');
    expect(advance('submitted', 'opening', 1820, 'neither', seen)).toBe('exploit');
  }
  expect(() => advance('submitted', 'opening', 920, 'neither', 2)).toThrow();
});
it('allows only one specified stage change in early, pivot and late controls', () => {
  for (const t of [20, 820, 920, 1720])
    for (const a of ['clock', 'pivot', 'stay', 'noLate'] as const)
      expect(advance(a, 'opening', t, 'own', 0)).toBe('opening');
  expect(advance('pivot', 'opening', 1820, 'own', 1)).toBe('pivot');
  expect(advance('stay', 'opening', 1820, 'own', 1)).toBe('opening');
  expect(advance('stay', 'opening', 3620, 'own', 1)).toBe('late');
  expect(advance('clock', 'exploit', 3620, 'own', 1)).toBe('late');
  expect(advance('noLate', 'exploit', 3620, 'own', 1)).toBe('exploit');
});
it('splits the late decision by authority, post and timing without changing any earlier choice', () => {
  const late = (a: (typeof lateArms)[number], t: number) =>
    [-1, 0, 1, 2].filter((k) => whichPhase(a, 'late', t, k) === 'late');
  for (const a of lateArms) {
    expect(whichPhase(a, 'exploit', 3520, 1)).toBe('exploit');
    expect(whichPhase(a, 'opening', 20, -1)).toBe('opening');
  }
  expect(late('lateArmy', 3620)).toEqual([-1]);
  expect(late('lateField', 3620)).toEqual([0, 1, 2]);
  expect(late('once', 3620)).toEqual([-1, 0, 1, 2]);
  expect(late('once', 3720)).toEqual([]);
  expect(late('defer', 3620)).toEqual([]);
  expect(late('defer', 3720)).toEqual([-1, 0, 1, 2]);
  expect(late('lateRight', 3620)).toEqual([-1, 2]);
});
