import { expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createGeneralDecisionState } from '../packages/simulation-core/src/v3/armyGeneral.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { MAX_DISPATCH_AGE } from '../packages/simulation-core/src/v3/fieldState.js';

const advance = (w: BattleSimulation, until: number) => {
  while (w.tick < until && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(until);
};

function court(dispatchEnabled = true) {
  const game = createMission('court');
  game.mission!.engine = 'command-v1';
  game.mission!.generals = ['fair', 'fair'];
  const w = new BattleSimulation(game, false),
    s = w.mission!.current;
  s.generalDecision = createGeneralDecisionState(game.mission);
  s.generalDecision.dispatchEnabled = dispatchEnabled;
  advance(w, 20);
  return w;
}
function ask(w: BattleSimulation) {
  const s = w.mission!.current,
    g = s.groups[1];
  const report = {
    source: 1,
    observed: 20,
    arrives: 40,
    post: 0,
    x: g.goalX,
    z: g.goalZ,
    cause: 'pressure' as const,
    strength: 6,
    losses: 0,
    eventTick: 19,
  };
  s.command!.dispatches.push(report);
  return report;
}

it('a delayed request changes a real assignment and position, including across checkpoint restore', () => {
  const w = court(),
    control = court(false);
  const s = w.mission!.current;
  const request = ask(w);
  ask(control);
  expect(fairGeneralView(w, 0).dispatches).toEqual([]);
  advance(w, 40);
  const detached = fairGeneralView(w, 0);
  expect(detached.dispatches).toEqual([request]);
  detached.dispatches[0].x += 300;
  expect(fairGeneralView(w, 0).dispatches).toEqual([request]);
  expect(fairGeneralView(w, 1).dispatches).toEqual([]);
  const saved = w.captureSnapshot();
  advance(w, 119);
  expect(s.groups[3].released).toBe(false);
  expect(s.generalDecision!.sides[0].replanCount).toBe(0);
  w.step();
  expect(s.groups[3].release).toEqual({ source: 1, cause: 'relief', observed: 20, received: 40, tick: 120 });
  expect(s.generalDecision!.sides[0]).toMatchObject({
    planId: 'respond',
    replanCount: 1,
    reviewCount: 2,
    recipients: [{ groupIndex: 3, accepted: true }],
  });
  expect(s.command!.dispatches).not.toContainEqual(request);
  advance(w, 600);
  const replay = new BattleSimulation(w.scenario, false);
  replay.restoreSnapshot(saved);
  advance(replay, 600);
  expect(replay.getStateDigest()).toBe(w.getStateDigest());
  expect(replay.mission!.current.generalDecision).toEqual(s.generalDecision);
  advance(control, 600);
  expect(control.mission!.current.generalDecision!.sides[0].replanCount).toBe(0);
  expect(control.mission!.current.groups[3].released).toBe(false);
  const a = w.formations[3],
    b = control.formations[3];
  expect(Math.hypot(a.centroidX - b.centroidX, a.centroidZ - b.centroidZ)).toBeGreaterThan(12);
});

it('filters obsolete reports and protects player assignments while a request travels', () => {
  const w = court(),
    s = w.mission!.current;
  const r = ask(w);
  advance(w, 40);
  r.observed = w.tick - MAX_DISPATCH_AGE - 1;
  expect(fairGeneralView(w, 0).dispatches).toEqual([]);
  r.observed = 20;
  expect(w.mission!.queue(w, 1, 'hold')).toBe(true);
  advance(w, 120);
  expect(s.groups[1].lock).toBe('hold');
  expect(fairGeneralView(w, 0).dispatches).toEqual([]);
  expect(s.groups[3].released).toBe(false);
  expect(s.generalDecision!.sides[0].replanCount).toBe(0);
});

it('uses the actual contest and later reports on an ordinary single-objective run', () => {
  const w = court(),
    s = w.mission!.current;
  // The clock on a defending hold is not counting down to an early win.
  expect(s.groups[3].released).toBe(false);
  const changed = new Set<string>();
  let reported = false;
  while (w.tick < 1500 && w.winnerArmyId < 0) {
    w.step();
    const mem = s.generalDecision!.sides[0];
    if (mem.lastChangeTick !== w.tick) continue;
    const recipients = mem.recipients.filter((r) => r.accepted);
    expect(recipients.length).toBeGreaterThan(0);
    for (const r of recipients) expect(s.groups[r.groupIndex].assignedAt).toBe(w.tick);
    changed.add(mem.planId);
    if (mem.planId === 'respond') {
      const latest = s.command!.latest[0]!;
      expect(latest.arrives).toBeLessThanOrEqual(w.tick);
      expect(w.tick - latest.observed).toBeLessThanOrEqual(MAX_DISPATCH_AGE);
      reported = true;
    }
  }
  expect(changed).toEqual(new Set(['reserve-surge', 'respond']));
  expect(reported).toBe(true);
  expect(s.groups[3].released).toBe(true);
});
