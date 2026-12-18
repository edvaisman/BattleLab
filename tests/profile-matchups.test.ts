import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  PROFILE_MODES,
  PROFILE_RULES,
  parseScenarioJson,
  serializeScenario,
  type GeneralMode,
} from '@battlelab/scenario-schema';
import { listing } from '../tools/profiles/listing.js';
import { fieldSetup } from '../tools/command-chain/field.js';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { readLaunch, presetLink } from '../apps/web/src/missionLinks.js';
import { preferenceHint, setGenerals } from '../apps/web/src/profileSetup.js';
import { storageKey, recoverySlot } from '../apps/web/src/storageKey.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { policyFor } from '../packages/simulation-core/src/v3/chain/controller.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';

function setup(a: GeneralMode, b: GeneralMode, id = 'v3_contested_ridge') {
  const s = loadGame(id)!;
  setGenerals(s.mission!, a, b);
  return s;
}
function board(id: string, mode: GeneralMode, other: GeneralMode) {
  const w = new BattleSimulation(setup(mode, other, id), false);
  return chainBoard(w, w.mission!.current, fairGeneralView(w, 0));
}

describe('Optional trained team on the profile field', () => {
  it('does not add a sixth style or implicitly upgrade the older trial', () => {
    const plain = board('v3_district', 'neural-v2', 'fair');
    expect(plain.profile).toBeUndefined();
    expect(plain.fieldRevision).toBeUndefined();
    expect(loadGame('v3_district')!.mission!.generals).toEqual(['fair', 'fair']);
    expect(loadGame('v3_contested_ridge')!.mission!.generals).not.toContain('neural-v2');
    expect(PROFILE_MODES).toHaveLength(5);
    expect(preferenceHint('neural-v2')).toContain('experimental');
    expect(board('v3_district', 'neural-v2', 'economical-v1').fieldRevision).toBe(PROFILE_RULES);
  });

  it('gives the trained General exactly the neutral menu on the same field', () => {
    const live = board('v3_contested_ridge', 'neural-v2', 'daring-v1');
    const menu = board('v3_contested_ridge', 'balanced-v1', 'daring-v1');
    expect(live.v.vision).toBe('fair-reports');
    expect(live.profile).toBe('balanced-v1');
    expect(live.fieldRevision).toBe(PROFILE_RULES);
    expect(live).toEqual(menu);
    expect(directivesFor(live)).toEqual(directivesFor(menu));
    expect(policyFor('neural-v2')).not.toBe(policyFor('balanced-v1'));
  });

  it('preserves all ten seat choices through a setup, preset link and shared file', async () => {
    for (const rival of PROFILE_MODES)
      for (const swap of [true, false]) {
        const s = setup(swap ? rival : 'neural-v2', swap ? 'neural-v2' : rival);
        s.seed = 8952000;
        const normalized = parseScenarioJson(serializeScenario(s)).value!;
        const link = new URL(presetLink('https://example.org/matchups.html', normalized)!);
        expect(link.pathname).toBe('/matchups.html');
        expect(link.searchParams.get('field')).toBe(PROFILE_RULES);
        expect(link.searchParams.get('generals')).toBe(s.mission!.generals!.join('.'));
        expect(await readLaunch(link)).toEqual(normalized);
      }
  });

  it.each([0, 1] as const)(
    'obeys the player before a reserve release and after restoring side %i',
    (side) => {
      const s = setup(
        side === 0 ? 'neural-v2' : 'disciplined-v1',
        side === 1 ? 'neural-v2' : 'disciplined-v1',
      );
      const group = 'side' + side + '_9';
      s.mission!.orders = [{ tick: 20, order: 'hold', group }];
      const live = new BattleSimulation(s, false);
      const i = live.formations.findIndex((f) => f.id === group);
      expect(i).toBeGreaterThanOrEqual(0);
      while (live.tick < 20) live.step();
      const check = (w: BattleSimulation) => {
        const current = w.mission!.current;
        const mem = current.generalDecision!.sides[side];
        expect(mem.mode).toBe('neural-v2');
        expect(mem.neuralFallback).toBe(false);
        expect(mem.chain!.fingerprint).toBe(policyFor('neural-v2').fingerprint);
        expect(mem.chain!.unavailable).toContain(i);
        expect(mem.chain!.commanders.some((c) => c.members.includes(i))).toBe(false);
        expect(current.groups[i].lock).toBe('hold');
        expect(current.groups[i].field!.order.issuer).toBeUndefined();
      };
      check(live);
      const replay = new BattleSimulation(s, false);
      replay.resumeMission(structuredClone(live.captureSnapshot()));
      while (live.tick < 121) {
        live.step();
        replay.step();
      }
      check(replay);
      expect(replay.getStateDigest()).toBe(live.getStateDigest());
    },
    30000,
  );

  it('preserves an order-dependent legacy Relay while both v4 listings restore the same finish', async () => {
    const game = fieldSetup('peer', 31000000, 'command-rules');
    game.mission!.generals = ['fair', 'neural-v2'];
    const legacy = listing(game);
    expect(legacy.first.motion?.tick).toBe(0);
    expect(legacy.result.map((x) => [x.tick, x.winner])).toEqual([
      [1903, 0],
      [4452, 1],
    ]);
    game.mission!.commandRules = 'profiles-v4';
    const addr = new URL(presetLink('https://example.org/matchups.html', game)!);
    expect(addr.searchParams.get('field')).toBe('profiles-v4');
    const restored = (await readLaunch(addr))!;
    let checks = 0;
    const fixed = listing(restored, undefined, (a, b) => {
      checks++;
      for (const w of [a, b]) {
        const actor = w.mission!.current.generalDecision!.sides[1];
        expect(actor.vision).toBe('fair-reports');
        expect(actor.mode).toBe('neural-v2');
        expect(actor.neuralFallback).toBe(false);
      }
    });
    expect(checks).toBe(45);
    expect(fixed.first).toEqual({});
    expect(fixed.result.map((x) => [x.tick, x.winner])).toEqual([
      [4455, 1],
      [4455, 1],
    ]);
  }, 60000);

  it('keeps every trial and main save in a separate slot', () => {
    const sets = [undefined, 'command', 'matchups', 'field'] as const;
    const names = new Set<string>();
    for (const trial of sets) {
      for (let version = 4; version <= 12; version++) names.add(recoverySlot(version, trial));
      for (const key of [
        'battlelab:setup-shelf:v1',
        'battlelab:last-branch',
        'battlelab:continuity:portable',
        'battlelab.library.v1',
      ])
        names.add(storageKey(key, trial));
    }
    expect(names.size).toBe(4 * 13);
    expect(storageKey('sample')).toBe('sample');
    expect(recoverySlot(12, 'command')).toBe('command-trial/current-v3-r12');
    expect(recoverySlot(12, 'matchups')).toBe('matchups/current-v3-r12');
  });
});
