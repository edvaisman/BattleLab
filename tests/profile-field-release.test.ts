import { describe, expect, it, vi } from 'vitest';
import {
  FIELD_RULES,
  PROFILE_RULES,
  RALLY_FIELD,
  profileBoards,
  profileGame,
  serializeScenario,
  usesLocalDefence,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { getFieldSuiteStatus } from '../packages/simulation-core/src/v3/fieldSuite.js';
import { isCavalryCanterAllowed } from '../packages/simulation-core/src/v3/cavalryCycle.js';
import { FieldMovement } from '../tools/profiles/fieldMovement.js';
import { boards, firstBoard, loadGame, newGame, quickPicks } from '../apps/web/src/battleSetup.js';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { setGenerals } from '../apps/web/src/profileSetup.js';
import { fieldRelease, recoverySlot } from '../apps/web/src/storageKey.js';

vi.hoisted(() => vi.stubEnv('VITE_BATTLELAB_TRIAL', 'field'));

const origin = 'https://example.test/';
describe('Field release on the ordinary game path', () => {
  it('launches both new maps, all four old contests and the optional trained team on the same dated rules', async () => {
    expect(fieldRelease).toBe(true);
    expect(firstBoard).toBe('v4_wooded_valley');
    expect(quickPicks.slice(0, 2)).toEqual(['v4_wooded_valley', 'v4_open_steppe']);
    expect(recoverySlot(12)).toBe('field/current-v3-r12');
    for (const { id } of profileBoards) {
      const board = boards.find((b) => b.id === id)!;
      const game = newGame(board, ['default', 'default'], 'authored');
      expect(game).toEqual(loadGame(id));
      expect(game.mission!.commandRules).toBe(FIELD_RULES);
      setGenerals(game.mission!, 'neural-v2', 'maneuvering-v1');
      const link = new URL(presetLink(origin, game)!);
      expect(link.searchParams.get('field')).toBe(FIELD_RULES);
      const fresh = (await readLaunch(link))!;
      expect(serializeScenario(fresh)).toEqual(serializeScenario(game));
      const w = new BattleSimulation(fresh, false);
      expect(Object.values(getFieldSuiteStatus(w))).toEqual([true, true, true, true, true]);
      expect(isCavalryCanterAllowed(w)).toBe(!w.terrain.hasRiver && !w.terrain.enclosure);
      for (let i = 0; i < 21; i++) w.step();
      expect(w.mission!.current.groups.some((g) => !!g.field!.order.issuer)).toBe(true);
    }
  }, 60_000);

  it('leaves old links, named rules and unrelated defaults intact', async () => {
    expect(loadGame('v3_district')!.mission!.commandRules).toBeUndefined();
    for (const rules of [
      undefined,
      'profiles-v1',
      'profiles-v2',
      'profiles-v3',
      PROFILE_RULES,
      'profiles-v5',
      RALLY_FIELD,
      'profiles-motion-v1',
    ]) {
      const link = new URL('?mission=v3_contested_ridge', origin);
      if (rules) link.searchParams.set('field', rules);
      const legacy = (await readLaunch(link))!;
      expect(legacy.mission!.commandRules).toBe(rules ?? PROFILE_RULES);
      expect(Object.values(getFieldSuiteStatus(new BattleSimulation(legacy, false))).some(Boolean)).toBe(
        false,
      );
    }
    expect(usesLocalDefence(FIELD_RULES)).toBe(true);
    const invalid = loadGame(firstBoard)!;
    Object.assign(invalid.mission!, { commandRules: 'profiles-unknown' });
    expect(validateScenario(invalid).ok).toBe(false);
  });

  it('moves the same surviving people under shields and during rest, and resumes during withdrawal with no flags', () => {
    const game = profileGame('v3_contested_ridge', 18100000)!;
    game.mission!.generals = ['maneuvering-v1', 'balanced-v1'];
    game.mission!.commandRules = FIELD_RULES;
    const w = new BattleSimulation(game, false);
    const movement = new FieldMovement();
    let fresh: BattleSimulation | undefined;
    while (w.tick < 2600 && (w.tick < 1600 || !movement.totals.guardsMoved || !movement.totals.restsMoved)) {
      w.step();
      movement.sample(w);
      if (fresh) fresh.step();
      else if (w.mission!.current.groups.some((g) => g.intent === 'guard' && g.field?.leg?.standUntil)) {
        const saved = structuredClone(checkpoint(w));
        expect(validCheckpoint(saved)).toBe(true);
        fresh = new BattleSimulation(saved.scenario, false);
        fresh.resumeMission(saved.snapshot);
        expect(fresh.getStateDigest()).toBe(w.getStateDigest());
      }
    }
    expect(fresh).toBeDefined();
    expect(fresh!.getStateDigest()).toBe(w.getStateDigest());
    expect(movement.totals.guardsMoved).toBeGreaterThan(0);
    expect(movement.totals.restsMoved).toBeGreaterThan(0);
  }, 90_000);
});
