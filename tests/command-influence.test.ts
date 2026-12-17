import { it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { withProbes } from '../tools/command-chain/influence.js';
import { fieldSetup } from '../tools/command-chain/field.js';
import type { Council } from '../packages/simulation-core/src/v3/chain/review.js';
import { initial } from '../packages/simulation-core/src/v3/chain/network.js';

it('detects a known drill preference while leaving the actor and entire game unchanged', () => {
  const s = fieldSetup('neon_salt_plain_standard', 17470000, 'command-rules');
  for (const f of s.formations) f.drill = 'pairs';
  const actor: Council = {
    fingerprint: 'probe',
    pick(_b, slot, _duty, units, options, previous) {
      const alt = units.some((u) => u.drill === 'bold');
      const logits = options.map((_, i) => (i === Number(alt) ? 1 : 0));
      const memory = (previous ?? initial(slot)).slice();
      memory[0] += units.filter((u) => u.mounted).length;
      return { logits, memory, index: Number(alt) };
    },
  };
  const { observer, results } = withProbes(actor);
  const run = (model: Council) => {
    const w = new BattleSimulation(structuredClone(s), false, undefined, undefined, model);
    while (w.tick < 421) w.step();
    return w.getStateDigest();
  };
  expect(run(observer)).toEqual(run(actor));
  for (const role of [results.general, results.commander]) {
    expect(role.id.decisions).toBeGreaterThan(0);
    expect(role.id.picks).toBe(0);
    expect(role.id.memory).toBe(0);
    expect(role.drill.picks).toBe(role.id.decisions);
    expect(role.drill.maxChange).toBe(2);
    expect(role.mounted.memory).toBe(role.id.decisions);
    expect(role.mounted.preference).toBe(0);
    expect(role.mounted.picks).toBe(0);
  }
});
