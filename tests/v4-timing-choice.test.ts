import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { directStop, directStep, directResult } from '../apps/web/src/livemap/directStep.js';
import { fieldScenario, timingGames } from '../apps/web/src/livemap/fieldGames.js';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';

describe.each(['reserve', 'depot'] as const)('Two decisions in %s', (key) => {
  it('waits only for a real player order and respects a handback between decisions', () => {
    const plan = timingGames[key],
      adapter = new MatchContinuityAdapter();
    const world = () => new BattleSimulation(fieldScenario(key), false);
    const w = world();
    adapter.setUiState({ controlledSide: 0 });
    expect(directStop(w, key)).toBe(plan.tick);
    expect(directStep(w, key).actions.every((a) => !a.available)).toBe(true);
    while (w.tick < plan.tick) w.step();
    const save = w.captureSnapshot();
    expect(directStop(w, key)).toBeUndefined();
    expect(directStep(w, key).actions.map((a) => a.order)).toEqual([plan.first.order, plan.direct.order]);
    const other = world();
    other.resumeMission(structuredClone(save));
    expect(adapter.issueOrder(other, plan.group, plan.direct.order).ok).toBe(true);
    expect(directStop(other, key)).toBeUndefined();
    expect(directResult(other, key).title).toBe(plan.direct.label);
    expect(adapter.issueOrder(w, plan.group, plan.first.order).ok).toBe(true);
    expect(directStop(w, key)).toBe(plan.next);
    expect(directStep(w, key).actions.every((a) => !a.available)).toBe(true);
    w.step();
    expect(w.mission!.spec.orders).toHaveLength(1);
    expect(directStop(w, key)).toBe(plan.next);
    expect(adapter.issueOrder(w, plan.group, 'release').ok).toBe(true);
    expect(directStop(w, key)).toBeUndefined();
    expect(directResult(w, key).title).toBe('Other orders');
  }, 90000);
});
