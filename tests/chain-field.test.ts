import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { demonstrate, fieldSetup } from '../tools/command-chain/field.js';

describe('One missing dispatch in the two-level command path', () => {
  it('keeps the ordinary replay untouched and locates a change in actual work', () => {
    const scenario = fieldSetup('challenge', 17450000, 'command-rules');
    const copy = structuredClone(scenario);
    const row = demonstrate(scenario, 480);
    const w = new BattleSimulation(copy, false);
    while (w.tick < 480) w.step();
    expect(row.ordinary.digest).toBe(w.getStateDigest());
    expect(scenario).toEqual(copy);
    expect(row.armies[1]).toMatchObject({ initial: 40, stock: 960 });
    expect(row.armies[1].spent).toBeLessThanOrEqual(960);
    const { reported, earlierImpact, setback, tick, orders, alternative, actual } = row.effect!;
    expect(earlierImpact!.flight!.tick).toBeLessThan(earlierImpact!.tick);
    expect(setback!.tick).toBe(reported.eventTick);
    expect(setback!.damageTaken).toBeGreaterThan(0);
    expect(reported.eventTick).toBeLessThanOrEqual(reported.observed);
    expect(reported.observed).toBeLessThan(reported.arrives);
    expect(reported.arrives).toBeLessThanOrEqual(tick);
    expect(orders.length).toBeGreaterThan(0);
    expect(actual.directive).not.toBe(alternative.directive);
    expect(row.events.motion!.tick).toBeGreaterThanOrEqual(tick);
    expect(row.events.combat!.tick).toBeGreaterThanOrEqual(tick);
    expect(row.events.motion!.real).not.toEqual(row.events.motion!.missing);
  });
  it('does not manufacture a response when no report has arrived', () => {
    const s = fieldSetup('peer', 17450000, 'command-rules');
    const row = demonstrate(s, 21);
    expect(row.tests).toBe(0);
    expect(row.effect).toBeUndefined();
    expect(row.missing).toBeNull();
    expect(row.events).toEqual({});
  });
});
