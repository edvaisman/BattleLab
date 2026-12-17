import { describe, expect, it } from 'vitest';
import {
  parseScenarioJson,
  profileGame,
  serializeScenario,
  type ProfileRules,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { refreshLinks } from '../packages/simulation-core/src/v3/chain/coordination.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';

describe('Recovery revision and saved earlier behavior', () => {
  it.each([
    ['profiles-v1', '2ee4e2e86dbb1ecf', 14],
    ['profiles-v2', '0554c9d647abd0f0', 0],
    ['profiles-v3', '439fc4dbb31e4b89', 0],
    ['profiles-v4', 'c59149f4d9ad5774', 0],
    ['profiles-v5', undefined, 0],
  ] as const)(
    'plays the authored 1,000-rider start through its original %s rules',
    async (rule, hash, expected) => {
      const s = profileGame('v3_banner_1000', 18130001)!;
      s.mission!.commandRules = rule;
      const link = presetLink('https://example.org/', s)!;
      const copy = (await readLaunch(new URL(link)))!;
      expect(serializeScenario(copy)).toBe(serializeScenario(s));
      const w = new BattleSimulation(parseScenarioJson(serializeScenario(copy)).value!, false);
      const g = w.mission!.current.groups;
      let stale = 0;
      while (w.winnerArmyId < 0 && w.tick < s.mission!.seconds * 20) {
        w.step();
        for (const f of w.formations) {
          const a = g[f.index].field!.order,
            partner = w.formations[a.partner];
          if (
            !f.isRouting &&
            f.aliveCount &&
            partner &&
            (!partner.aliveCount || partner.isRouting || !g[a.partner].released)
          )
            stale++;
        }
      }
      expect(w.winnerArmyId).toBeGreaterThanOrEqual(0);
      expect(stale).toBe(expected);
      if (hash) expect(w.getStateDigest()).toBe(hash);
    },
    45000,
  );

  function fixture(rule: ProfileRules = 'profiles-v5') {
    const s = profileGame('v3_banner_1000', 18130001)!;
    s.mission!.commandRules = rule;
    const w = new BattleSimulation(s, false);
    const state = w.mission!.current,
      u = state.groups[2],
      field = u.field!;
    field.order = { ...field.order, partner: 3, issuer: undefined };
    u.intent = 'join';
    field.leg = { intent: 'join', x: 50, z: 20, facing: 0, expires: 60 };
    return { w, state, u, field };
  }
  it.each(['dead', 'routing', 'unreleased', 'locked'] as const)(
    'releases an opening link to a %s partner before any council meets',
    (condition) => {
      const { w, state, field } = fixture();
      if (condition === 'dead') w.formations[3].aliveCount = 0;
      if (condition === 'routing') w.formations[3].isRouting = true;
      if (condition === 'unreleased') state.groups[3].released = false;
      if (condition === 'locked') state.groups[3].lock = 'hold';
      refreshLinks(w, state);
      expect(field.order.partner).toBe(-1);
      expect(field.leg).toBeNull();
      expect(state.queue.pending[2]).toBe(w.tick);
    },
  );
  it('preserves a usable pair and never restarts a locked formation to detach a lost partner', () => {
    const { w, state, u, field } = fixture();
    refreshLinks(w, state);
    expect(field.order.partner).toBe(3);
    u.lock = 'hold';
    w.formations[3].isRouting = true;
    const leg = structuredClone(field.leg),
      queue = structuredClone(state.queue);
    refreshLinks(w, state);
    expect(field.order.partner).toBe(-1);
    expect(state.queue).toEqual(queue);
    expect(u.lock).toBe('hold');
    expect(field.leg).toEqual(leg);
  });
});
