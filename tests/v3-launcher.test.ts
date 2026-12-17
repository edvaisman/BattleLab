import { describe, expect, it } from 'vitest';
import { BattleSimulation, newScore, scoreTick } from '@battlelab/simulation-core';
import {
  RULES_REVISION,
  UNIT_CATALOG,
  createMission,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { blockAt, SurfaceType } from '@battlelab/terrain';
import { Recorder } from '@battlelab/analytics';
import { MissionView } from '../packages/renderer/src/MissionView.js';
import {
  boards,
  boardTemplate,
  catalog,
  changeSetupGoal,
  currentRulesCopy,
  loadGame,
  modeOptions,
  newGame,
  quickPicks,
  setupSides,
  sideCount,
  sideOptions,
} from '../apps/web/src/battleSetup.js';
import { comparisonFor, extraGame, extraGames } from '../apps/web/src/extraGames.js';
import { missionLink, pairedLink, presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';

const base = 'https://example.test/BattleLab/';
describe('Battle setup', () => {
  it('keeps the menu short and every archived game discoverable without downgrading its rules', async () => {
    expect(quickPicks.length).toBeLessThanOrEqual(5);
    expect(new Set(catalog.map((c) => c.id)).size).toBe(catalog.length);
    for (const item of catalog) {
      const s = loadGame(item.id)!;
      expect(s.id).toBe(item.id);
      expect(validateScenario(s).ok, item.id).toBe(true);
      if (item.section === 'Classic') expect(s.mission).toBeUndefined();
      else {
        expect(s.mission?.engine, item.id).toBe('command-v1');
        if (!s.mission?.commandRules) expect(s.mission?.generals, item.id).toEqual(['fair', 'fair']);
        else expect(s.mission.generals?.every(m => m.endsWith('-v1')), item.id).toBe(true);
        const restored = await readLaunch(new URL(await missionLink(base, s)));
        expect(serializeScenario(restored!), item.id).toEqual(serializeScenario(s));
      }
    }
    for (const id of extraGames.keys()) {
      const first = extraGame(id)!;
      const alt = comparisonFor(id);
      if (alt) expect(comparisonFor(alt.game.id)?.game.id).toBe(id);
      const link = presetLink(base, first)!;
      expect(new URL(link).searchParams.get('mission')).toBe(id);
      expect(serializeScenario((await readLaunch(new URL(link)))!)).toBe(serializeScenario(first));
      first.seed++;
      expect(presetLink(base, first)).toBeNull();
      expect(first.seed).not.toBe(extraGame(id)!.seed);
    }
  });

  it('retains controller choices across comparisons without rewriting old links or hiding edits', async () => {
    for (const id of extraGames.keys()) {
      const reference = extraGame(id)!;
      const game = loadGame(id)!;
      game.mission!.generals = ['full-board', 'fair'];
      const target = pairedLink(base, game);
      const inEditor = validateScenario(game).value!;
      expect(pairedLink(base, inEditor), id).toEqual(target);
      expect(presetLink(base, inEditor), id).toEqual(presetLink(base, game));
      const opposite = comparisonFor(id);
      if (!opposite) {
        expect(target).toBeUndefined();
        continue;
      }
      const paired = (await readLaunch(new URL(target!.href)))!;
      expect(paired.mission?.generals).toEqual(game.mission!.generals);
      expect(paired.id).toBe(opposite.game.id);
      const back = pairedLink(base, validateScenario(paired).value!)!;
      expect(serializeScenario((await readLaunch(new URL(back.href)))!)).toEqual(serializeScenario(game));
      expect((await readLaunch(new URL(base + '?mission=' + id)))!.mission?.generals).toEqual(
        reference.mission?.generals,
      );
      game.seed++;
      expect(pairedLink(base, game)).toBeUndefined();
      expect(extraGame(id)).toEqual(reference);
    }
    const url = new URL(base + '?mission=grand&engine=command');
    expect((await readLaunch(url))!.mission!.generals).toBeUndefined();
    for (const bad of ['fair', 'broken.fair', 'legacy.fair.legacy', '']) {
      url.searchParams.set('generals', bad);
      await expect(readLaunch(url)).rejects.toThrow(/general modes/);
    }
    await expect(readLaunch(new URL(base + '?mission=grand&generals=fair.fair'))).rejects.toThrow(
      /general modes/,
    );
  });

  it('copies a loaded setup into command rules only on request, including authored orders', () => {
    const input = createMission('grand');
    input.mission!.revision = 11;
    delete input.mission!.engine;
    input.mission!.orders = [{ tick: 5, group: input.formations[0].id, order: 'hold' }];
    const prior = structuredClone(input);
    const copy = currentRulesCopy(input);
    expect(input).toEqual(prior);
    expect(copy.name).not.toEqual(input.name);
    expect(copy.mission).toEqual({
      ...prior.mission,
      engine: 'command-v1',
      revision: 12,
      generals: ['fair', 'fair'],
    });
    expect({ ...copy, mission: prior.mission, name: prior.name }).toEqual(prior);
    copy.formations[0].count = 1;
    copy.mission!.orders.length = 0;
    expect(input).toEqual(prior);
    const old = loadGame('siege_10k')!;
    expect(currentRulesCopy(old).mission?.generals).toEqual(['fair', 'fair']);
    expect(old.mission).toBeUndefined();
  });

  it('builds every offered combination with the same validated command rules', () => {
    let total = 0;
    for (const board of boards) {
      const source = boardTemplate(board);
      for (const red of sideOptions(source, 0).keys())
        for (const blue of sideOptions(source, 1).keys()) {
          const sides: [string, string] = [red, blue];
          const roster = setupSides(board, sides);
          const modes = modeOptions(board, roster);
          expect(modes.has('escort')).toBe(roster.formations.some((f) => !f.armyId && !!f.platforms));
          for (const mode of modes.keys()) {
            const g = newGame(board, sides, mode);
            expect(g.mission?.kind).toBe(mode === 'authored' ? source.mission?.kind : mode);
            expect(g.mission?.engine).toBe('command-v1');
            expect(g.mission?.revision).toBe(RULES_REVISION);
            expect(g.mission?.generals).toEqual(source.mission?.generals ?? ['fair', 'fair']);
            expect(g.formations.reduce((n, f) => n + f.count, 0)).toBe(
              sideCount(roster, 0) + sideCount(roster, 1),
            );
            total++;
          }
        }
    }
    expect(total).toBeGreaterThan(2500);
  }, 20000);
  it('separates the largest custom rider footprints from one another, buildings and water', () => {
    for (const board of boards) {
      const s = newGame(board, ['riders', 'riders'], 'deathmatch');
      const w = new BattleSimulation(s, false);
      const { kinematicsA: a, kinematicsB: b, terrain: t } = w;
      let bad = 0;
      for (let i = 0; i < w.agentCount; i++) {
        const x = a[4 * i],
          z = a[4 * i + 1],
          r = b[4 * i + 2];
        if (
          blockAt(t.blocks, x, z, r) ||
          t.findFortificationHit(x, 0, z, r) ||
          t.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER
        )
          bad++;
        for (let j = 0; j < i; j++)
          if ((x - a[j * 4]) ** 2 + (z - a[4 * j + 1]) ** 2 < (r + b[4 * j + 2] - 0.001) ** 2) bad++;
      }
      expect(bad, board.name).toBe(0);
      w.step();
      expect(w.mission!.current.score.zones).toEqual([]);
    }
  });
  it('updates automatic names when the win condition changes and respects manual titles', () => {
    const s = newGame(boards[0], ['default', 'default'], 'deathmatch');
    const name = s.name;
    changeSetupGoal(s, 'control');
    expect(s.name).not.toBe(name);
    expect(s.description).not.toContain('No time limit');
    s.name = 'My own setup';
    changeSetupGoal(s, 'deathmatch');
    expect(s.name).toBe('My own setup');
    expect(s.description).toContain('No time limit');
  });
  it('keeps large authored rosters, gates and editable setup round trips', async () => {
    const keep = boards.find((b) => b.id === 'v3_grand')!;
    const s = newGame(keep, ['default', 'default'], 'authored');
    expect([sideCount(s, 0), sideCount(s, 1)]).toEqual([5000, 5000]);
    expect(s.mission?.kind).toBe('hold');
    const custom = newGame(boards[0], ['han', 'marines'], 'deathmatch');
    expect(custom.formations.some((f) => f.unitType === 'han_archers')).toBe(true);
    expect(custom.mission!.district).toBe(true);
    const link = await missionLink(base, custom);
    expect(serializeScenario((await readLaunch(new URL(link)))!)).toBe(serializeScenario(custom));
  });
});

describe('Last side standing', () => {
  it.each(['neon_long_orchard_wooded', 'v3_grand', 'v3_ridge'])(
    'lets exhausted riders finish a contact on foot in %s',
    (id) => {
      const board = boards.find((b) => b.id === id)!;
      const w = new BattleSimulation(newGame(board, ['riders', 'riders'], 'deathmatch'), false);
      const ids = w.formations.map((f) => [f.id, f.startAgentIdx, f.initialCount]);
      const groups = w.mission!.current.groups;
      expect(groups.every((g) => g.riding)).toBe(true);
      while (w.tick < 18000 && w.winnerArmyId === -1) w.step();
      const onFoot = w.formations.filter((f) => !groups[f.index].riding);
      expect(onFoot.length).toBeGreaterThan(0);
      for (const f of onFoot) {
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++)
          expect(w.kinematicsB[4 * i + 2]).toBeCloseTo(UNIT_CATALOG.light_infantry.radius, 5);
      }
      expect(w.formations.map((f) => [f.id, f.startAgentIdx, f.initialCount])).toEqual(ids);
      expect(w.mission!.current.score.reason).toBe('last-standing');
      expect(w.winnerArmyId).not.toBe(-1);
    },
    45000,
  );
  it('has no objective, clock win or survivor tiebreak, including simultaneous elimination', () => {
    const scenario = newGame(boards[0], ['default', 'default'], 'deathmatch');
    const m = scenario.mission!;
    for (const remaining of [
      [0, 1],
      [1, 0],
      [0, 0],
    ] as const) {
      const s = newScore(m);
      expect(s.zones).toEqual([]);
      s.present = [1, 10];
      scoreTick(s, m, [10, 10], m.seconds * 20 + 5);
      expect(s.winner).toBe(-1);
      s.present = [...remaining];
      scoreTick(s, m, [10, 10], m.seconds * 20 + 6);
      expect(s.winner).toBe(remaining[0] ? 0 : remaining[1] ? 1 : 2);
    }
    delete m.engine;
    expect(validateScenario(scenario).ok).toBe(false);
  });
  it('waits for recoverable groups but ends as soon as a deliberate withdrawal is final', () => {
    const s = newGame(boards[0], ['guard', 'guard'], 'deathmatch');
    const m = s.mission!;
    const score = newScore(m);
    score.present = [0, 0];
    score.recoverable = [1, 1];
    scoreTick(score, m, [40, 40], 100);
    expect(score.winner).toBe(-1);
    score.recoverable[1] = 0;
    scoreTick(score, m, [40, 40], 110);
    expect(score.winner).toBe(-1);
    score.present[1] = 10;
    score.recoverable[1] = 0;
    scoreTick(score, m, [40, 40], 200);
    expect(score.winner).toBe(-1);
    score.recoverable[0] = 0;
    scoreTick(score, m, [40, 40], 201);
    expect(score.winner).toBe(1);
    const w = new BattleSimulation(s);
    const leaving = w.formations.filter((f) => f.armyId === 0);
    for (const f of leaving) expect(w.mission!.queue(w, f.index, 'leave')).toBe(true);
    w.step();
    expect(w.winnerArmyId).toBe(1);
    for (const f of leaving) {
      const r = w.mission!.current.groups[f.index].rally!;
      expect([r.cause, r.phase]).toEqual(['player', 'withdrawn']);
    }
  });
  it('runs real groups to completion and resumes past the old time limit with the same result', () => {
    const s = newGame(boards[1], ['default', 'default'], 'deathmatch');
    s.mission!.seconds = 10;
    const w = new BattleSimulation(s, false);
    const view = new MissionView(w);
    expect(view.circle.visible).toBe(false);
    expect(view.flag.count).toBe(0);
    view.dispose();
    const recording = new Recorder(w);
    for (let i = 0; i < 250; i++) {
      w.step();
      recording.capture(w);
    }
    expect(w.winnerArmyId).toBe(-1);
    expect(w.mission!.queue(w, 0, 'release')).toBe(true);
    const record = checkpoint(w);
    expect(validCheckpoint(record)).toBe(true);
    const other = new BattleSimulation(record.scenario, false);
    other.resumeMission(record.snapshot);
    while (w.tick < 4000 && w.winnerArmyId < 0) {
      w.step();
      other.step();
      recording.capture(w);
    }
    expect(w.mission!.current.score.reason).toBe('last-standing');
    expect(w.getStateDigest()).toBe(other.getStateDigest());
    const replay = recording.export(w);
    expect(replay.zones).toHaveLength(0);
    expect(replay.duration).toBe(w.tick / 20);
    expect(replay.intents).not.toContain('Contest the circle');
  });
  it('lets exhausted specialists withdraw and tired members rest rather than circling forever', () => {
    const game = createMission('court');
    game.mission!.engine = 'command-v1';
    game.mission!.kind = 'deathmatch';
    const w = new BattleSimulation(game, false);
    while (w.tick < 5000 && w.winnerArmyId < 0) w.step();
    expect(w.mission!.current.score.reason).toBe('last-standing');
    expect(w.mission!.current.score.withdrawn.some(Boolean)).toBe(true);
  }, 15000);
});
