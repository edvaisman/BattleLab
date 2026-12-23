import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { choose, compile } from '../tools/command-chain/forecast/value.js';
import { trial } from '../tools/command-chain/forecast/trial.js';
import { reference, type Fixture } from '../tools/command-chain/field-menu.js';
import { matchField } from '../tools/command-chain/field-race.js';
const pin = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

it('keeps the original on ties and subthreshold recommendations', () => {
  expect(choose([0.3, 0.3], 1, 0).index).toBe(1);
  expect(choose([0.049, 0], 1).index).toBe(1);
  expect(choose([0.05, 0], 1).index).toBe(0);
  expect(choose([0.6, 0.8, 0.6], 0).index).toBe(1);
  expect(() => choose([0.5, Number.NaN], 1)).toThrow();
  expect(() => choose([0.5, 0.8], -1)).toThrow();
});
it('rejects malformed model data even when the checksum matches', () => {
  const raw = Buffer.alloc(64);
  expect(() => compile(56, raw, pin(raw))).toThrow();
  expect(() => compile(56, raw, '0000')).toThrow();
  const bytes = Buffer.alloc(43627 * 4);
  const asModel = compile(56, bytes, pin(bytes));
  const x = {
    context: Array(32).fill(1),
    plans: [Array(56).fill(2), Array(56).fill(3)],
    groups: [Array(40).fill(0.5)],
  };
  const prior = Array(24).fill(0.2);
  expect(asModel(x, prior).map((v) => v.utility)).toEqual([0.5, 0.5]);
  expect(() => asModel({ ...x, groups: [] }, prior)).toThrow();
  expect(() => asModel(x, [])).toThrow();
  bytes.writeFloatLE(Number.NaN, 0);
  expect(() => compile(56, bytes, pin(bytes))).toThrow();
});
it('reproduces the ordinary commander through the genuine menu under zero advantage', () => {
  const job: Fixture = { id: 'neon_salt_plain_standard', seed: 19984020, rival: 'neural-v2', seat: 1 };
  const base = matchField(job, reference, 'released');
  const equal = trial(job, 'learn', (obs, prior) => {
    expect(obs.plans.length).toBeGreaterThan(1);
    expect(prior.length).toBe(24);
    return obs.plans.map(() => ({ chance: 0.5, control: 0, strength: 0, utility: 0.5 }));
  });
  expect(equal.forecast.calls).toBeGreaterThan(0);
  expect(equal.forecast.interventions).toEqual([]);
  expect(equal.orders).toEqual(base.orders);
  expect(equal.tactics).toEqual(base.tactics);
  expect(equal.base).toEqual(base.base);
}, 60000);
it('never asks the estimator to alter a scripted or released control', () => {
  const job: Fixture = { id: 'neon_four_bells_standard', seed: 19984021, rival: 'command-rules', seat: 0 };
  for (const player of ['released', 'rules'] as const) {
    const control = trial(job, player, () => {
      throw Error('Control called forecast');
    });
    expect(control.forecast.calls).toBe(0);
    expect(control.base.reason).toBeTruthy();
  }
}, 60000);
