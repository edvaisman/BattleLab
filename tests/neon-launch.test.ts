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

it('opens the V4 preview on the same game as the recorded decisions and preserves old setups', async () => {
  expect(supplyPreview).toBe(true);
  expect(firstBoard).toBe('v4_supply_lines');
  expect(new Set(quickPicks).size).toBe(5);
  const game = newGame(boards.find((b) => b.id === firstBoard)!, ['default', 'default'], 'authored');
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
    if (id !== firstBoard) expect(setup.mission!.supply).toBeUndefined();
  }
});
