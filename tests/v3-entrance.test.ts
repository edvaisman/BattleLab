import { it, expect } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { stripMinimum } from '../packages/simulation-core/src/v3/mission.js';

it('requires a real quorum at deployment and defaults to the same aperture in a paired comparison', () => {
  const sc = createMission('grand'),
    w = new BattleSimulation(sc, false);
  const s = w.mission!.current,
    t = w.terrain;
  expect(s.stripNeeded).toBe(29);
  expect(stripMinimum(1, 60)).toBe(1);
  expect(stripMinimum(32, 60)).toBe(2);
  w.kinematicsA[0] = 0;
  w.kinematicsA[1] = t.fortLineZ + 9;
  w.step();
  expect(s.gateCount).toBe(1);
  expect(s.gateTicks).toBe(0);
  const c = createMission('court');
  c.mission!.opening = 'single';
  expect(validateScenario(c).ok).toBe(true);
  const v = new BattleSimulation(c, false);
  for (let n = 0; n < 1150; n++) v.step();
  expect(v.mission!.current.stripNeeded).toBe(0);
  expect(v.mission!.current.stripGroup).toBe(-1);
  expect(v.terrain.fortifications.filter((b) => b.breached).map((b) => b.id)).toEqual([4]);
  expect(v.mission!.current.score.arrived[0]).toBeGreaterThan(0);
});
it('assigns a real group to a second opening, respects cancellation and releases them after completion', () => {
  const c = createMission('court');
  c.mission!.opening = 'open';
  const w = new BattleSimulation(c);
  w.step();
  const m = w.mission!,
    s = m.current,
    original = s.stripGroup;
  expect(original).toBeGreaterThanOrEqual(0);
  expect(m.queue(w, original, 'hold')).toBe(true);
  w.step();
  expect(s.stripGroup).toBeGreaterThanOrEqual(0);
  expect(s.stripGroup).not.toBe(original);
  expect(s.groups[original].intent).toBe('hold');
  const v = new BattleSimulation(c);
  let first = 0,
    ticks = 0;
  const live = v.mission!.current;
  while (v.tick < 1350 && v.winnerArmyId === -1 && !v.terrain.fortifications[5].breached) {
    v.step();
    if (live.gateTicks > 0) {
      if (!first) first = v.tick;
      if (live.gateCount >= live.stripNeeded) ticks++;
    }
  }
  expect(first).toBeGreaterThan(0);
  expect(ticks).toBe(519);
  expect(v.terrain.fortifications[5].breached).toBe(true);
  expect(live.stripGroup).toBe(-1);
  expect(live.stripNeeded).toBe(0);
  expect(live.gateCount).toBe(0);
  const digest = v.getStateDigest(),
    end = v.tick;
  v.seek(first + 35);
  v.seek(end);
  expect(v.getStateDigest()).toBe(digest);
});
