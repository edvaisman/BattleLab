import { expect, it, vi } from 'vitest';
import {
  boards,
  firstBoard,
  loadGame,
  newGame,
  quickPicks,
  supplyPreview,
} from '../apps/web/src/battleSetup.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';

vi.hoisted(() => {
  vi.stubEnv('VITE_BATTLELAB_TRIAL', 'field');
  vi.stubEnv('VITE_COMMAND_DESK', '1');
});

it('opens the convoy preview, keeps the recorded Supply Lines game and preserves old setups', async () => {
  expect(supplyPreview).toBe(true);
  expect(firstBoard).toBe('v4_convoy_live_150');
  const opening = newGame(boards.find((b) => b.id === firstBoard)!, ['default', 'default'], 'authored');
  expect(opening.seed).toBe(80000000);
  expect(opening.mission).toMatchObject({
    engine: 'command-v1',
    commandRules: 'profiles-v8',
    traffic: 'columns-v1',
    convoyMission: { requiredClearedGroups: 3, rearGuardHoldMinTicks: 60 },
  });
  expect(opening.formations.reduce((n, f) => n + f.count, 0)).toBe(300);
  expect(quickPicks).toContain('v4_convoy_live_1500');
  expect(quickPicks).toContain('v4_supply_lines');
  expect(new Set(quickPicks).size).toBe(5);
  const game = newGame(boards.find((b) => b.id === 'v4_supply_lines')!, ['default', 'default'], 'authored');
  expect(game.seed).toBe(67110000);
  expect(game.mission).toMatchObject({
    commandRules: 'profiles-v8',
    supply: 'lines-v1',
    generals: ['daring-v1', 'disciplined-v1'],
  });
  for (const id of quickPicks) {
    const setup = loadGame(id)!;
    expect(setup).toBeDefined();
    expect(await readLaunch(new URL(presetLink('https://example.org/', setup)!))).toEqual(setup);
    if (id !== 'v4_supply_lines') expect(setup.mission!.supply).toBeUndefined();
  }
});

it('clears the town blocks while keeping old short links and asymmetric deployments intact', async () => {
  for (const [id, minimum, setback] of [
    ['v4_compact_town', 112, 3],
    ['v4_compact_town_assault', 90, 25],
  ] as const) {
    const previous = new URL('https://example.org/?mission=' + id + '&seed=73000000');
    const old = (await readLaunch(previous))!;
    expect(Math.min(...old.formations.map((f) => Math.abs(f.z)))).toBe(minimum);
    const fresh = loadGame(id)!;
    expect(fresh.formations).toEqual(
      old.formations.map((f) => ({ ...f, z: f.z + Math.sign(f.z) * setback })),
    );
    expect(Math.min(...fresh.formations.map((f) => Math.abs(f.z)))).toBe(115);
    const link = new URL(presetLink(previous.href, fresh)!);
    expect(link.searchParams.get('layout')).toBe('town-v2');
    expect((await readLaunch(link))?.formations).toEqual(fresh.formations);
    expect((await readLaunch(new URL(presetLink(previous.href, old)!)))?.formations).toEqual(old.formations);
  }
});
