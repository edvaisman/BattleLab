import { expect, it } from 'vitest';
import { BattleSimulation, SeededRng, SpawnRoll } from '@battlelab/simulation-core';
import {
  createMission,
  profileGame,
  UNIT_CATALOG,
  usesArmyOrder,
  validateScenario,
} from '@battlelab/scenario-schema';
import { boards, catalog, currentRulesCopy, loadGame, newGame } from '../apps/web/src/battleSetup.js';
import { extraGame } from '../apps/web/src/extraGames.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';

const base = 'https://example.test/';

it('starts the same game from the map or its shortcut and leaves old deployments alone', async () => {
  for (const board of boards) {
    const game = newGame(board, ['default', 'default'], 'authored');
    const menu = validateScenario(loadGame(board.id)).value!;
    expect(menu, board.name).toEqual(game);
    const link = presetLink(base, menu);
    expect(link, board.name).toBeTruthy();
    expect(validateScenario(await readLaunch(new URL(link!))).value).toEqual(game);
  }
  const raw = (await readLaunch(new URL(base + '?mission=grand&engine=command')))!;
  expect(raw.formations).toEqual(createMission('grand').formations);
  expect(currentRulesCopy(raw).formations).toEqual(validateScenario(raw).value!.formations);
  expect(loadGame('v3_grand')!.formations).not.toEqual(raw.formations);
  const original = extraGame('neon_lantern_relay')!;
  expect(loadGame(original.id)!.formations).not.toEqual(original.formations);
  expect((await readLaunch(new URL(base + '?mission=' + original.id)))!.formations).toEqual(
    original.formations,
  );
});

it('places every fresh catalog member at the intended spot, clear of obstacles and neighbors', () => {
  const games = catalog.map(({ id }) => loadGame(id)!);
  for (const id of ['v4_compact_town', 'v4_compact_town_assault'])
    for (const seed of [1, 73000000, 73000001, 2147483647]) games.push(profileGame(id, seed)!);
  for (const game of games) {
    const id = game.id + ' @ ' + game.seed;
    if (!game.mission) continue;
    const w = new BattleSimulation(game, false),
      rng = new SeededRng(game.seed),
      roll = new SpawnRoll();
    const { kinematicsA: a, kinematicsB: b } = w;
    const cells = new Map<number, number[]>();
    const size = 2 * Math.max(...w.formations.map((f) => UNIT_CATALOG[f.unitType].radius));
    const stride = Math.ceil(w.terrain.width / size) + 3;
    let shifted = 0,
      overlap = 0;
    // Dense member buffers always follow file order. An army-stable game
    // draws the spawn rolls for A then B, preserving each side's internal
    // order. Reconstruct that order independently of the spawn loop.
    const byDraw = usesArmyOrder(game.mission)
      ? [...w.formations].sort((a, b) => a.armyId - b.armyId)
      : w.formations;
    for (const f of byDraw) {
      const origin = w.deployment.formations[f.index];
      const cos = Math.cos(origin.facing),
        sin = Math.sin(origin.facing);
      for (let j = 0; j < f.initialCount; j++) {
        const i = 4 * (f.startAgentIdx + j),
          x = a[i],
          z = a[i + 1],
          r = b[i + 2];
        // Reconstruct the desired position before terrain correction, using
        // an independent copy of the seed and the actual formation slots.
        roll.next(rng, UNIT_CATALOG[f.unitType].attackCooldown);
        const dx = origin.x + f.slotLocalX[j] * cos + f.slotLocalZ[j] * sin + roll.dx - x;
        const dz = origin.z - f.slotLocalX[j] * sin + f.slotLocalZ[j] * cos + roll.dz - z;
        if (Math.hypot(dx, dz) > 0.001) shifted++;
        const cell = Math.floor(x / size) + stride * Math.floor(z / size);
        for (let row = -1; row <= 1; row++)
          for (let col = -1; col <= 1; col++)
            for (const k of cells.get(cell + row * stride + col) ?? [])
              if ((x - a[k]) ** 2 + (z - a[k + 1]) ** 2 < (r + b[k + 2] - 0.001) ** 2) overlap++;
        if (!cells.has(cell)) cells.set(cell, []);
        cells.get(cell)!.push(i);
      }
    }
    expect({ shifted, overlap }, id).toEqual({ shifted: 0, overlap: 0 });
  }
});
