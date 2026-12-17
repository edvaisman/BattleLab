import { describe, expect, it } from 'vitest';
import {
  PROFILE_MODES,
  createMission,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';

describe('Profile field revision', () => {
  it('keeps the two choices separate in portable games and gives each staff only its own profile', () => {
    const s = createMission('relay', { opponent: 'peer' });
    const m = s.mission!;
    m.engine = 'command-v1';
    m.commandRules = 'profiles-v1';
    for (const [n, mode] of PROFILE_MODES.entries()) {
      m.generals = [mode, PROFILE_MODES[(n + 1) % PROFILE_MODES.length]];
      const copy = parseScenarioJson(serializeScenario(s)).value!;
      expect(copy.mission!.generals).toEqual(m.generals);
      expect(copy.mission!.commandRules).toBe('profiles-v1');
      const w = new BattleSimulation(copy, false);
      while (w.tick < 20) w.step();
      const state = w.mission!.current;
      for (const side of [0, 1] as const) {
        const view = fairGeneralView(w, side);
        expect(chainBoard(w, state, view).profile).toBe(m.generals[side]);
        expect(state.generalDecision!.sides[side].chain!.commanders.length).toBeGreaterThan(0);
        expect(view.vision).toBe('fair-reports');
      }
      const resumed = new BattleSimulation(copy, false);
      resumed.resumeMission(w.captureSnapshot());
      w.step();
      resumed.step();
      expect(w.getStateDigest()).toBe(resumed.getStateDigest());
    }
  });
  it('rejects ambiguous revisions and keeps older command setups unversioned', () => {
    const s = createMission('ridge');
    const m = s.mission!;
    m.engine = 'command-v1';
    m.generals = ['command-rules', 'fair'];
    expect(parseScenarioJson(serializeScenario(s)).value!.mission!.commandRules).toBeUndefined();
    m.generals[1] = 'daring-v1';
    expect(validateScenario(s).ok).toBe(false);
    expect(validateScenario({ ...s, mission: { ...m, commandRules: 'profiles-v2' } }).ok).toBe(false);
    expect(validateScenario({ ...s, mission: { ...m, commandRules: 'profiles-v1' } }).ok).toBe(true);
  });
});
