import { describe, it, expect } from 'vitest';
import { PROFILE_RULES, RALLY_FIELD, usesLocalRelief, usesLocalDefence } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { replayRally } from '../tools/profiles/rally-order.js';
import { fieldSetup } from '../tools/command-chain/field.js';
import { missionLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { compareRoles, transferCases } from '../tools/profiles/field-roles.js';

describe('Simultaneous recovery', () => {
  it('retains the old interruption and shows when it first changes motion and orders', () => {
    expect(PROFILE_RULES).toBe('profiles-v4');
    const { check, steps } = replayRally(PROFILE_RULES);
    expect(steps[0].frames[0]).toEqual(steps[1].frames[0]);
    expect(steps.map((s) => s.frames[1].side0.interrupts)).toEqual([0, 1]);
    expect(check.first.motion).toEqual({ tick: 1225, unit: 'side0_4' });
    expect(check.first.order).toEqual({ tick: 2020, unit: 'side0_2' });
    expect(check.result.map((r) => [r.tick, r.winner, r.digest])).toEqual([
      [4492, 1, 'fd7ce666a6cd8bec'],
      [4795, 1, 'f52f348aafbea999'],
    ]);
  }, 60000);
  it('makes the just-reformed group visible to both recovery checks on the next tick', () => {
    const { check, steps } = replayRally(RALLY_FIELD);
    const [before, during, after] = steps[0].frames;
    expect(before.distance).toBeCloseTo(12.41, 2);
    expect(before.side0).toMatchObject({ people: 5, phase: 'recovering', calm: 39, interrupts: 0 });
    expect(before.side1).toMatchObject({ people: 6, phase: 'recovering', calm: 139, interrupts: 0 });
    expect(before.side0.pressureUntil).toBeLessThan(before.tick);
    expect(during.side1).toMatchObject({ phase: 'reforming', routing: false });
    expect(during.side0).toMatchObject({ phase: 'recovering', calm: 40, interrupts: 0 });
    expect(after.side0).toMatchObject({ phase: 'retreating', calm: 0, interrupts: 1 });
    expect(steps[0].frames).toEqual(steps[1].frames);
    expect(check.first).toEqual({});
    expect(check.result.map((r) => [r.tick, r.winner])).toEqual([
      [4492, 1],
      [4492, 1],
    ]);
    const run = compareRoles('peer', 31000000, 1, 'commanders', undefined, RALLY_FIELD);
    expect(run.base.result).toEqual(check.result);
  }, 60000);
  it('round-trips an explicit field, resumes near the interruption and keeps moving relief', async () => {
    expect(usesLocalRelief(RALLY_FIELD)).toBe(true);
    expect(usesLocalDefence(RALLY_FIELD)).toBe(false);
    const game = fieldSetup('peer', 31000000, 'command-rules');
    game.mission!.commandRules = RALLY_FIELD;
    game.mission!.generals = ['fair', 'neural-v2'];
    const link = new URL(await missionLink('https://battlelab.invalid/matchups.html', game));
    expect(link.searchParams.get('field')).toBe(RALLY_FIELD);
    const decoded = await readLaunch(link);
    expect(decoded?.mission?.commandRules).toBe(RALLY_FIELD);
    const a = new BattleSimulation(game, false),
      b = new BattleSimulation(decoded!, false);
    while (a.tick < 1223) a.step();
    b.resumeMission(structuredClone(a.captureSnapshot()));
    for (let i = 0; i < 200; i++) {
      a.step();
      b.step();
    }
    expect(a.getStateDigest()).toBe(b.getStateDigest());
  }, 60000);
  it('leaves a game with no proposed transfer unchanged under both interventions', () => {
    const sample = transferCases(32000000, 0, 'pair', RALLY_FIELD);
    expect(sample.normal.base.transfers).toBe(0);
    expect(sample.first).toEqual(sample.normal);
    expect(sample.all).toEqual(sample.normal);
  }, 60000);
});
