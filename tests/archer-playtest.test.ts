import { describe, expect, it, vi } from 'vitest';
import {
  ARCHER_HOLD_RULES,
  ARCHER_ONCE_RULES,
  ARCHER_REPEAT_RULES,
  FIELD_RULES,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { recoverySlot } from '../apps/web/src/storageKey.js';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';
import { protectCrossings } from '../packages/simulation-core/src/v3/fieldSuite.js';
import {
  isEmptyQuiverClearEnabled,
  enableEmptyQuiverClear,
} from '../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { counters, finish, observe, schedule, startConfig } from '../tools/profiles/archer-battles.js';

vi.hoisted(() => vi.stubEnv('VITE_BATTLELAB_TRIAL', 'archers'));
const url = 'https://example.test/archer-game.html';
describe('Archer comparison on the player game path', () => {
  it('preserves ordinary play and round-trips all four rules across both trial seed sets', async () => {
    expect(recoverySlot(12)).toBe('archer-trial/current-v3-r12');
    expect(recoverySlot(12, 'field')).toBe('field/current-v3-r12');
    for (const start of schedule().filter((_, i) => i < 80 || i >= 240)) {
      const game = startConfig(start);
      expect(game.mission!.commandRules).toBe(FIELD_RULES);
      for (const rule of [FIELD_RULES, ARCHER_HOLD_RULES, ARCHER_REPEAT_RULES, ARCHER_ONCE_RULES] as const) {
        game.mission!.commandRules = rule;
        const fresh = (await readLaunch(
          new URL(
            url +
              '?field=' +
              rule +
              '&contest=points&mission=' +
              start.map +
              '&seed=' +
              start.seed +
              '&generals=' +
              start.generals.join('.') +
              '&view=map',
          ),
        ))!;
        expect(validateScenario(fresh).ok).toBe(true);
        expect(serializeScenario(fresh)).toEqual(serializeScenario(game));
        expect(new URL(presetLink(url, fresh)!).searchParams.get('field')).toBe(rule);
      }
    }
  }, 30000);
  it('resumes the protected game just before the disputed order and reproduces its finish without an offline switch', async () => {
    const game = (await readLaunch(
      new URL(
        url +
          '?field=profiles-archers-v1&contest=points&mission=v3_contested_ridge&seed=18100000&generals=disciplined-v1.balanced-v1&view=map&group=side0_4',
      ),
    ))!;
    const w = new BattleSimulation(game, false);
    expect(isEmptyQuiverClearEnabled(w)).toBe(true);
    expect(protectCrossings(w)).toBe(true);
    expect(() => enableEmptyQuiverClear(w, { mode: 'outside' })).toThrow(/Fixed/);
    const data = counters(w);
    while (w.tick < 5919) {
      w.step();
      observe(data);
    }
    const saved = structuredClone(checkpoint(w));
    expect(validCheckpoint(saved)).toBe(true);
    const fresh = new BattleSimulation(saved.scenario, false);
    fresh.resumeMission(saved.snapshot);
    expect(fresh.getStateDigest()).toBe(w.getStateDigest());
    data.w = fresh;
    data.bows = data.bows.map((f) => fresh.formations[f.index]);
    expect(finish(data)).toMatchObject({
      tick: 8400,
      winner: 1,
      reason: 'control-time',
      alive: [581, 519],
      archers: [185, 243],
      control: [1254, 2084],
    });
  }, 180000);
});
