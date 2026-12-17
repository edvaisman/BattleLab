import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { getDefaultScenario, profileGame } from '@battlelab/scenario-schema';
import { BattleRenderer } from '../packages/renderer/src/BattleRenderer.js';
import { readLaunch, presetLink } from '../apps/web/src/missionLinks.js';
import { mapOrder } from '../apps/web/src/command/commandTree.js';

describe('Live command map', () => {
  it('opens the same saved seed and reads only the selected side’s orders in player mode', async () => {
    const game = profileGame('v3_contested_ridge', 18100000)!;
    const url = new URL(presetLink('https://example.org/', game)!);
    url.searchParams.set('view', 'map');
    url.searchParams.set('group', game.formations[0].id);
    const setup = await readLaunch(url);
    expect(setup).toEqual(game);
    const sim = new BattleSimulation(game, false);
    expect(mapOrder(sim, -1, 0)).toBe('');
    for (let t = 0; t < 20; t++) sim.step();
    const state = sim.getStateDigest();
    const s = sim.mission!.current;
    for (const side of [0, 1] as const) {
      const f = sim.formations.find((f) => f.armyId === side && s.groups[f.index].field!.order.issuer)!;
      const label = mapOrder(sim, f.index, side);
      expect(label).toMatch(/Now /);
      expect(mapOrder(sim, f.index, null)).toEqual(label);
      expect(mapOrder(sim, f.index, side === 0 ? 1 : 0)).toBe('');
    }
    expect(sim.getStateDigest()).toBe(state);
    expect(mapOrder(new BattleSimulation(getDefaultScenario(), false), 0, null)).toBe('');
  });
  it('updates the live camera without drawing behind the map and forces a fresh frame on return', () => {
    const sim = new BattleSimulation(profileGame('v3_contested_ridge')!, false);
    const events: string[] = [];
    const m = { equals: () => true };
    const view = {
      contextLost: false,
      squadFollowView: { sample: () => events.push('follow') },
      cameraController: { update: () => events.push('camera') },
      camera: { updateMatrixWorld: () => events.push('projection'), matrixWorld: m },
      lastRender: performance.now(),
      lastCamera: m,
      lastTick: sim.tick,
      renderer: { info: { reset: () => events.push('frame') }, render: () => events.push('draw') },
    };
    const frame = BattleRenderer.prototype.renderFrame.bind(view as unknown as BattleRenderer);
    expect(frame(0.05, 0, sim, 1, 0, -1, undefined, true, true)).toBe(false);
    expect(events).toEqual(['follow', 'camera', 'projection']);
    expect(view.lastRender).toBe(-Infinity);
    expect(sim.tick).toBe(0);
  });
});
