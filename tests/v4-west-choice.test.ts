import { beforeAll, describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';
import { fieldScenario, readFieldGame } from '../apps/web/src/livemap/fieldGames.js';
import {
  westChoices,
  westResult,
  westStep,
  westTick,
  type WestChoice,
} from '../apps/web/src/livemap/west.js';

function fresh(previous?: BattleSimulation) {
  const setup = fieldScenario('west');
  if (previous) setup.mission!.orders = structuredClone(previous.mission!.spec.orders);
  return new BattleSimulation(parseScenarioJson(serializeScenario(setup)).value!, false);
}
function until(w: BattleSimulation, t: number) {
  while (w.tick < t && w.winnerArmyId < 0) w.step();
  expect(w.tick).toEqual(t);
}
let prefix: ReturnType<BattleSimulation['captureSnapshot']>;
beforeAll(() => {
  const w = fresh();
  expect(westStep(w).stop).toEqual(westTick);
  expect(westStep(w).canSend('west')).toBe(false);
  until(w, westTick);
  prefix = w.captureSnapshot();
});
function branch(...steps: WestChoice[]) {
  const w = fresh();
  w.resumeMission(structuredClone(prefix));
  const adapter = new MatchContinuityAdapter();
  adapter.setUiState({ controlledSide: 0 });
  expect(westStep(w).stop).toBeUndefined();
  for (const step of steps) {
    const { group, order } = westChoices[step];
    expect(westStep(w).canSend(step)).toBe(true);
    const response = adapter.issueOrder(w, group, order);
    expect(response.value).toEqual({ groupId: group, order, tick: 521 });
    expect(westStep(w).canSend(step)).toBe(false);
  }
  return w;
}
describe('Cavalry and infantry are independent decisions', () => {
  it('starts both links with no instructions, shows no future decisions and rejects unknown identifiers', () => {
    for (const id of ['west', 'relief'] as const) {
      const setup = fieldScenario(id);
      expect(readFieldGame(id)).toBe(id);
      expect(setup.mission!.orders).toHaveLength(0);
      expect(setup.mission!.generals).toEqual(['balanced-v1', 'daring-v1']);
    }
    expect(() => readFieldGame('constructor')).toThrow();
    const reloaded = fresh(branch('spears', 'west'));
    expect(westStep(reloaded).selected).toHaveLength(0);
    expect(westStep(reloaded).stop).toBe(520);
  });
  it('blocks contradictory cavalry commands and leaves unassigned formations with their commander', () => {
    const w = branch('west');
    expect(westStep(w).canSend('center')).toBe(false);
    expect(westStep(w).canSend('spears')).toBe(true);
    w.step();
    expect(westStep(w).canSend('spears')).toBe(false);
    expect(w.mission!.current.groups[7]).toMatchObject({ lock: 'join', since: 521, post: 0 });
    expect(w.mission!.current.groups[1].lock).toBeFalsy();
    const c = branch('center');
    c.step();
    expect(c.mission!.current.groups[7]).toMatchObject({ lock: 'join', since: 521, post: 1 });
    expect(westResult(branch()).title).toBe('Delegated both');
  });
  it('accepts either sequence and restores both actions after a save at the order boundary', () => {
    const w = branch('west', 'spears'),
      other = branch('spears', 'west');
    const snap = w.captureSnapshot(),
      loaded = fresh(w);
    loaded.resumeMission(structuredClone(snap));
    for (const b of [w, loaded, other]) {
      until(b, 620);
      expect(b.mission!.current.groups[7]).toMatchObject({ lock: 'join', post: 0 });
      expect(b.mission!.current.groups[1]).toMatchObject({ lock: 'join', post: 1 });
      expect(westResult(b).title).toBe('Cavalry west + Spears center');
      expect(b.mission!.current.delivered).toBe(2);
    }
    expect(w.getStateDigest()).toBe(loaded.getStateDigest());
    expect(other.kinematicsA).toEqual(w.kinematicsA);
    expect(other.mission!.current.score).toEqual(w.mission!.current.score);
  });
});
