import { describe, expect, it } from 'vitest';
import { PROFILE_RULES, profileGame, type ProfileRules } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { refreshLinks } from '../packages/simulation-core/src/v3/chain/coordination.js';
import { planTactic } from '../packages/simulation-core/src/v3/tactics.js';
import { mockObservation } from './profile-observation.js';

// Exercise the two sides of a real field order separately. The full matched
// Ridge games, including the unchanged old cases, use tools/neon-chain-relief.
function pair(rule: ProfileRules = PROFILE_RULES) {
  const board = profileGame('v3_contested_ridge', 18100002)!;
  board.mission!.commandRules = rule;
  const w = new BattleSimulation(board, false);
  const s = w.mission!.current,
    m = w.mission!.spec;
  const [old, relief] = w.formations.filter(
    (f) => f.armyId === 0 && s.groups[f.index].profile.role === 'block',
  );
  const g = s.groups[old.index],
    r = s.groups[relief.index],
    v = g.field!,
    p = r.field!;
  const issuer = { slot: 0, duty: 'protect', tactic: 'rotate' } as const;
  g.released = r.released = true;
  g.intent = r.intent = 'join';
  v.order = {
    task: 'rally',
    partner: relief.index,
    issuer,
    tick: 0,
    x: 0,
    z: 15,
    reason: 'Rotate',
    method: 'rest',
  };
  p.order = { task: 'relieve', partner: old.index, issuer, tick: 0, x: 0, z: 4, reason: 'Relieve the front' };
  r.goalX = 0;
  r.goalZ = 4;
  old.centroidX = old.centroidZ = 0;
  old.avgStamina = 0.26;
  relief.centroidX = 36;
  relief.centroidZ = 2;
  relief.cohesion = 0.9;
  relief.avgStamina = 0.8;
  v.inside = 40;
  p.inside = 20;
  const react = (incoming: boolean, pressured = false) => {
    const f = incoming ? relief : old;
    return planTactic(w, s, m, f, mockObservation(w, f.index, { pressured }));
  };
  return { w, s, g, r, v, p, old, relief, react };
}

describe('Gemini relief approach, readiness and local recovery', () => {
  it('walks to the incumbent and keeps the old field independent even in the same process', () => {
    const before = pair('profiles-v3'),
      after = pair();
    for (const x of [after, before, after]) {
      const leg = x.react(true);
      if (x === before) expect(leg.reason).not.toMatch(/^Move to relieve/);
      else {
        expect(leg.order).toBe('join');
        expect(leg.reason).toMatch(/^Move to relieve/);
        expect(Math.hypot(leg.leg.x - x.old.centroidX, leg.leg.z - x.old.centroidZ)).toBeLessThan(8);
      }
    }
  });
  it('covers a distant formation for as long as it cannot reach the line', () => {
    const { v, relief, react } = pair();
    relief.centroidX = 66;
    expect(react(false).order).toBe('hold');
    expect(v.handedOver).toBe(false);
  });
  it('rests near the handover after the replacement arrives ready', () => {
    const { relief, p, v, old, react } = pair();
    relief.centroidX = 6;
    p.inside = 0;
    react(false);
    expect(v.handedOver).toBe(false);
    p.inside = 20;
    relief.avgStamina = 0.2;
    react(false);
    expect(v.handedOver).toBe(false);
    relief.avgStamina = 0.8;
    const rest = react(false);
    expect(v.handedOver).toBe(true);
    expect(rest.order).toBe('recover');
    expect([rest.leg.x, rest.leg.z]).toEqual([old.centroidX, old.centroidZ]);
    expect(react(true).reason).not.toMatch(/^Move to relieve/);
  });
  it('honors a player takeover before the replacement arrives', () => {
    const { w, s, v, r, react } = pair();
    r.lock = 'hold';
    refreshLinks(w, s);
    expect(r.lock).toBe('hold');
    expect(v.order).toMatchObject({ task: 'secure', partner: -1 });
    react(false);
    expect(v.handedOver).toBe(false);
  });
  it('does not pursue a broken link or abandon a pinned close fight', () => {
    const { p, v, react } = pair();
    p.front = { x: 35, z: 3, distance: 2, span: 9, count: 8, firing: true };
    p.stress = 0.3;
    expect(react(true, true).reason).not.toMatch(/^Move to relieve/);
    p.stress = 0;
    v.order.partner = -1;
    expect(react(true).reason).not.toMatch(/^Move to relieve/);
  });
  it('moves back toward its supporting position when the front is still under pressure', () => {
    const { relief, v, react } = pair();
    relief.centroidX = 4;
    const step = react(false, true);
    expect(v.handedOver).toBe(true);
    expect(step.order).toBe('join');
    expect(step.leg.z).toBe(v.order.z);
  });
});
