import { describe, expect, it } from 'vitest';
import {
  checkContinuation,
  checkFullContinuity,
  getWeightsFingerprint,
} from '../tools/neon-neural-continuity/check.js';

describe('neon neural continuity & recovery (#101)', () => {
  it('checks the next GRU update and detects an omitted hidden state', () => {
    expect(() => checkContinuation('neon_salt_plain_standard', 20_000_000)).toThrow(/development/);
    expect(() => checkContinuation('neon_salt_plain_standard', 14_999_999)).toThrow(/development/);

    const weights = getWeightsFingerprint();
    expect(weights.sha256).toMatch(/^[0-9a-f]{64}$/);

    const run = checkContinuation('neon_salt_plain_standard', 15_000_000);
    expect(run.weightsHash).toBe(weights.sha256);
    expect(run.live.tick).toBeGreaterThan(run.cut);
    expect(run.restored).toEqual(run.live);
    expect(run.erased.memory).not.toBe(run.live.memory);
  });

  it('proves continuity across lock, checkpoint, hand-back, rewind and portable replay on Salt Plain', () => {
    const res = checkFullContinuity('neon_salt_plain_standard', 15_000_000);
    expect(res.timeline.targetTick).toBeGreaterThan(res.timeline.handBackTick);
    expect(res.parity.allMatched).toBe(true);
    expect(res.parity.fairOpponentPreserved).toBe(true);
    expect(res.parity.live.side0.mode).toBe('neural-v1');
    expect(res.parity.live.side0.neuralFallback).toBe(false);
    expect(res.parity.live.side1.mode).toBe('fair');
    expect(res.parity.live.tape.map((o) => o.order)).toEqual(['hold', 'release']);
    expect(res.erasedMemoryControl.firstMemoryChange).not.toBeNull();
  });

  it('checks the first Market District review after lock, recovery, hand-back, rewind and replay', () => {
    // The full scan to the first accepted replan runs in the standalone CLI.
    const res = checkFullContinuity('v3_district', 15_000_000, 'review');
    expect(res.parity.live.tick).toBe(res.timeline.targetTick);
    expect(res.timeline.targetTick).toBe(120);
    expect(res.timeline.targetKind).toBe('first-review');
    expect(res.timeline.targetTick).toBeGreaterThan(res.timeline.handBackTick);
    expect(res.parity.allMatched).toBe(true);
    expect(res.parity.fairOpponentPreserved).toBe(true);
    expect(res.parity.live.side0.mode).toBe('neural-v1');
    expect(res.parity.live.side0.neuralFallback).toBe(false);
    expect(res.parity.live.side1.mode).toBe('fair');
    expect(res.parity.live.tape.map((o) => o.order)).toEqual(['hold', 'release']);
    expect(res.erasedMemoryControl.firstMemoryChange).not.toBeNull();
  });
});
