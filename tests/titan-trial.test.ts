import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadCommand } from '../packages/simulation-core/src/v3/chain/controller.js';
import type { Bundle } from '../packages/simulation-core/src/v3/chain/network.js';
import { checkLayers, frozen, titan } from '../tools/titan-trial/model.js';
import { setup } from '../tools/titan-trial/match.js';

describe('Titan research pair', () => {
  it('rejects the wider arrays in the deployed reader and refuses incomplete experimental weights', () => {
    const raw = frozen('titan') as Bundle;
    expect(checkLayers(raw.general, 96) + checkLayers(raw.commander, 64)).toBe(232646);
    expect(loadCommand(raw)).toBeUndefined();
    expect(() => titan(raw)).not.toThrow();
    const corrupt = structuredClone(raw);
    corrupt.commander.actor.pop();
    expect(() => titan(corrupt)).toThrow(/actor/);
    raw.general.recurrent[10] = NaN;
    expect(() => titan(raw)).toThrow(/recurrent/);
  });
  it('keeps all recurrent states private and deterministically ranks the live legal menu', () => {
    const actor = titan();
    let general = 0,
      commander = 0;
    const job = {
      id: 'v3_contested_ridge',
      seat: 0,
      team: 'titan',
      seed: 19000000,
      opponent: 'neural-v2',
    } as const;
    const w = new BattleSimulation(setup(job), false, undefined, undefined, {
      fingerprint: actor.fingerprint,
      pick(...args) {
        const [board, slot, , , options, old] = args;
        expect(board.v.vision).toBe('fair-reports');
        const pick = actor.pick(...args);
        expect(actor.pick(...args)).toEqual(pick);
        expect(pick.logits.length).toBe(options.length);
        expect(pick.memory).toHaveLength(slot < 0 ? 96 : 64);
        expect(pick.index).toBe(pick.logits.indexOf(Math.max(...pick.logits)));
        expect(() => actor.pick(board, slot, args[2], args[3], options, old?.slice(1) ?? [0])).toThrow();
        if (slot < 0) general++;
        else commander++;
        return pick;
      },
    });
    while (w.tick < 120) w.step();
    expect(general).toBeGreaterThan(1);
    expect(commander).toBeGreaterThan(1);
    const states = w
      .mission!.current.generalDecision!.sides.flatMap((m) => [
        m.chain!.memory,
        ...m.chain!.commanders.map((k) => k.memory),
      ])
      .filter(Boolean);
    expect(new Set(states).size).toBe(states.length);
  });
});
