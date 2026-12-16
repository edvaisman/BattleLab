import { expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { extraGames } from '../apps/web/src/extraGames.js';
import { readLaunch } from '../apps/web/src/missionLinks.js';
import { Playback, applyFrame, type Frame } from '../apps/web/src/playback.js';
import { FlightView } from '../packages/renderer/src/FlightView.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

it('ships validated and independent copies of the new maps on direct links', async () => {
  for (const [id] of extraGames) {
    const url = new URL('https://example.test/?mission=' + id);
    const game = (await readLaunch(url))!;
    expect(game.id).toBe(id);
    game.formations[0].count = 0;
    expect((await readLaunch(url))!.formations[0].count).toBeGreaterThan(0);
  }
});
it('renders the four ward boundaries with Bellstone landmarks and no claim flags', () => {
  const w = new BattleSimulation(createMission('bellstone'), false);
  const view = new MissionView(w);
  expect(view.flag.count).toBe(0);
  expect(view.flagDetail.count).toBe(0);
  expect(view.buildings.stats.variants).toMatchObject({ bell_house: 1, cloth_exchange: 1, courier_lodge: 2 });
  const pos = view.circle.geometry.getAttribute('position');
  for (let i = 1; i < pos.count; i += 2) {
    const z = w.mission!.current.score.zones[Math.floor((i * 4) / pos.count)];
    expect(Math.max(Math.abs(z.x - pos.getX(i)), Math.abs(z.z - pos.getZ(i)))).toBeCloseTo(z.radius, 3);
  }
  view.dispose();
});
it('sends age, duration and source only for enabled trails and matches a real flight across worker frames', () => {
  const setup = createMission('bellstone', { townRiders: 100 });
  const display = new BattleSimulation(setup, false),
    original = new BattleSimulation(setup, false);
  const trails = new FlightView();
  let frame!: Frame;
  const engine = new Playback((f) => {
    frame = structuredClone(f, { transfer: [f.buffer] });
    applyFrame(display, frame, true);
    trails.sample(display);
  });
  try {
    engine.command({ type: 'init', scenario: setup, generation: 1, budget: 16 << 20 });
    expect(frame.trails).toBe(false);
    const recycle = () => engine.command({ type: 'recycle', buffer: frame.buffer });
    recycle();
    trails.setEnabled(true);
    engine.command({ type: 'trails', enabled: true });
    let observed = false;
    for (let i = 1; i <= 700; i++) {
      recycle();
      engine.command({ type: 'step', sequence: i });
      original.step();
      if (!original.projCount) continue;
      expect(frame.trails).toBe(true);
      expect(display.projCount).toBe(original.projCount);
      for (const j of [0, 1, 3]) expect(display.projMeta[j]).toEqual(original.projMeta[j]);
      if (trails.getTrackedFlights().some((f) => f.samples.length >= 3 && f.sourceAgentId > 0)) {
        observed = true;
        break;
      }
    }
    expect(observed).toBe(true);
    const bytes = frame.bytes,
      tick = frame.tick;
    recycle();
    engine.command({ type: 'trails', enabled: false });
    expect(frame.tick).toBe(tick);
    expect(frame.trails).toBe(false);
    expect(bytes - frame.bytes).toBe(12 * frame.projectiles);
  } finally {
    trails.dispose();
    engine.dispose();
  }
}, 30000);
