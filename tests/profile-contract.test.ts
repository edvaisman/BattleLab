import { describe, expect, it } from 'vitest';
import {
  PROFILE_MODES,
  PROFILE_RULES,
  profileGame,
  createMission,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { listing } from '../tools/profiles/listing.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { setGenerals } from '../apps/web/src/profileSetup.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { tacticsFor } from '../packages/simulation-core/src/v3/chain/commander.js';
import { arrivalWindow, chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';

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
    expect(validateScenario({ ...s, mission: { ...m, commandRules: 'profiles-v99' } }).ok).toBe(false);
    expect(validateScenario({ ...s, mission: { ...m, commandRules: 'profiles-v1' } }).ok).toBe(true);
  });
});

describe('Profile rules and legal observation boundaries', () => {
  it.each([250, 1000])(
    'keeps the original Banner replay and fixes swapped listings with %i riders',
    async (n) => {
      const g = profileGame('v3_banner_' + n)!;
      expect(g.mission!.commandRules).toBe(PROFILE_RULES);
      expect(listing(g, 250).first).toEqual({});
      const older = structuredClone(g);
      older.mission!.commandRules = 'profiles-v1';
      const link = presetLink('https://example.org/', older)!;
      const restored = (await readLaunch(new URL(link)))!;
      expect(serializeScenario(restored)).toBe(serializeScenario(older));
      setGenerals(restored.mission!, ...restored.mission!.generals!);
      expect(restored.mission!.commandRules).toBe('profiles-v1');
      expect(listing(restored, 2).first.motion?.tick).toBe(0);
    },
    30000,
  );

  it.each([0, 1] as const)(
    'uses only own readiness, current dispatches and received contacts for seat %i',
    (side) => {
      const game = profileGame('v3_contested_ridge')!;
      const w = new BattleSimulation(game, false);
      while (w.tick < 140) w.step();
      const s = w.mission!.current,
        other = side === 0 ? 1 : 0;
      const own = w.formations.find((x) => x.armyId === side)!.index,
        enemy = w.formations.find((x) => x.armyId !== side)!.index;
      const inspect = () => {
        const board = chainBoard(w, s, fairGeneralView(w, side), s.generalDecision!.sides[side].chain);
        const units = board.units.filter((x) => x.sector === 0 && !x.heldBack);
        return {
          board,
          plans: directivesFor(board),
          local: tacticsFor(board, 0, 'protect', units, new Set()),
        };
      };
      const prior = inspect();
      w.formations[enemy].centroidX += 22;
      w.formations[enemy].aliveCount--;
      w.scenario.mission!.generals![other] = 'economical-v1';
      const contact = { army: side, source: own, post: 0, tick: 21, received: w.tick, x: 18, z: 1 };
      s.pendingReports[side] = { ...contact, received: w.tick + 1 };
      s.command!.dispatches.push({
        source: own,
        post: 0,
        observed: 139,
        arrives: 159,
        cause: 'pressure',
        strength: 1,
        losses: 0,
        eventTick: 138,
        x: 0,
        z: 0,
      });
      s.command!.dispatches.push({ ...s.command!.dispatches.at(-1)!, source: enemy, arrives: 140 });
      expect(inspect()).toEqual(prior);
      for (const bad of [
        { ...contact, tick: 20 },
        { ...contact, source: enemy },
        { ...contact, army: other } as const,
        { ...contact, received: 141 },
      ]) {
        s.reports[side] = bad;
        expect(inspect()).toEqual(prior);
      }
      s.reports[side] = contact;
      const visible = inspect().board;
      expect(visible.contact).toMatchObject({ source: own, observed: 21, received: 140 });
      expect(visible.v.groups.filter((x) => x.relation === 'other')).toMatchObject([
        { x: 18, z: 1, role: 'unknown' },
      ]);
      const d = s.command!.dispatches[0];
      d.arrives = w.tick;
      expect(inspect().board.v.dispatches).toEqual([d]);
      s.groups[own].lock = 'hold';
      expect(inspect().board.v.dispatches).toEqual([]);
      s.groups[own].lock = null;
      s.groups[own].field!.order.tick = 140;
      expect(inspect().board.v.dispatches).toEqual([]);
    },
    30000,
  );

  it('does not count a reinforcement after the uninterrupted hold would finish', () => {
    const w = new BattleSimulation(profileGame('v3_banner_250')!, false);
    const b = chainBoard(w, w.mission!.current, fairGeneralView(w, 1));
    expect(b.fieldRevision).toBe('profiles-v5');
    b.v.leader = 'other';
    b.v.heldTicks = 585;
    expect(arrivalWindow(b)).toBe(15);
    b.v.leader = 'neither';
    b.v.heldTicks = 0;
    b.v.remaining = 700;
    expect(arrivalWindow(b)).toBe(700);
    b.v.side = 0;
    expect(arrivalWindow(b)).toBe(100);
    b.v.remaining = 540;
    expect(arrivalWindow(b)).toBe(0);
  });
});
