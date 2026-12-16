import { describe, expect, it } from 'vitest';
import { BattleSimulation, exitBounds, withdrawalExits } from '@battlelab/simulation-core';
import { Recorder, MOTION_BYTES } from '@battlelab/analytics';
import { extraGame } from '../apps/web/src/extraGames.js';
import { boards, newGame } from '../apps/web/src/battleSetup.js';
import { checkpoint } from '../apps/web/src/recovery.js';
import { applyFrame, Playback, type Frame } from '../apps/web/src/playback.js';
import { CoverTruthView } from '../packages/renderer/src/CoverTruthView.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

describe('V3 views use the same information as the game', () => {
  it('records both a blocked action and a stopped marker without adding them to state or save data', () => {
    const game = extraGame('neon_c1_glassworks')!;
    const world = new BattleSimulation(game, false);
    const view = new CoverTruthView();
    const observations = new Set<string>();
    for (let i = 0; i < 1100 && world.winnerArmyId < 0; i++) {
      world.step();
      const ticks = world.mission!.coverTicks;
      for (let j = 0; j < ticks.length; j++)
        if (ticks[j] === world.tick) {
          const o = view.inspectGroup(world, j >> 1);
          expect(o.lastRecordedTick).toBe(world.tick);
          observations.add(o.status);
        }
    }
    expect(observations.has('blocked_opportunity')).toBe(true);
    expect(observations.has('marker_stopped')).toBe(true);
    const digest = world.getStateDigest();
    const saved = checkpoint(world);
    const restored = new BattleSimulation(saved.scenario, false);
    restored.resumeMission(saved.snapshot);
    expect(restored.mission!.coverTicks.every((t) => t === -1)).toBe(true);
    expect(restored.getStateDigest()).toBe(digest);
    world.mission!.coverTicks.fill(-1);
    expect(world.getStateDigest()).toBe(digest);
    view.dispose();
  });

  it('sends cover observations on demand and clears them on a switch or new game', () => {
    const game = extraGame('neon_c1_glassworks')!;
    const sim = new BattleSimulation(game, false);
    let frame!: Frame;
    const worker = new Playback((f) => {
      frame = f;
    });
    const init = { type: 'init', scenario: game, generation: 1, budget: 16 * 1024 * 1024 } as const;
    worker.command(init);
    expect(frame.coverTicks).toBeUndefined();
    worker.command({ type: 'recycle', buffer: frame.buffer });
    worker.command({ type: 'cover', enabled: true });
    expect(frame.coverTicks).toHaveLength(sim.formations.length * 2);
    frame.coverTicks![1] = 12;
    applyFrame(sim, frame, true);
    expect(sim.mission!.coverTicks[1]).toBe(12);
    worker.command({ type: 'recycle', buffer: frame.buffer });
    worker.command({ type: 'cover', enabled: false });
    expect(frame.coverTicks).toBeUndefined();
    applyFrame(sim, frame, true);
    expect(sim.mission!.coverTicks[1]).toBe(-1);
    worker.command({ type: 'cover', enabled: true });
    worker.command({ ...init, generation: 2 });
    expect(frame.coverTicks).toBeUndefined();
    worker.dispose();
  });

  it.each(['neon_d1_last_ferry_standard', 'neon_d4_closing_time_standard'])(
    '%s shows and counts completed home exits, never the staging circle',
    (id) => {
      const w = new BattleSimulation(extraGame(id)!, false);
      const record = new Recorder(w);
      const view = new MissionView(w);
      view.update(w, 1, 60);
      const markers = withdrawalExits(w);
      expect(markers.length).toBe(w.formations.filter((f) => !f.armyId).length);
      expect(view.circle.name).toBe('Home exits');
      expect(view.flag.count).toBe(0);
      for (const e of markers) {
        const f = w.formations[e.group],
          g = w.mission!.current.groups[e.group];
        const bounds = exitBounds(w.terrain, f, g);
        expect(bounds.x).toBe(g.homeX);
        expect(Math.abs(bounds.z)).toBe(w.terrain.halfD - 13);
        expect(Math.abs(e.x - bounds.x) + e.halfX).toBeLessThanOrEqual(bounds.halfX + 1e-6);
        expect(Math.abs(e.z - bounds.z) + e.halfZ).toBeLessThanOrEqual(bounds.halfZ + 1e-6);
      }
      while (w.tick < 5000 && w.winnerArmyId < 0) {
        w.step();
        record.capture(w);
      }
      expect(w.winnerArmyId).toBeGreaterThanOrEqual(0);
      const replay = record.export(w);
      expect(replay.zones).toHaveLength(0);
      expect(replay.exits).toEqual(markers);
      expect(replay.frames.at(-1)!.withdrawn).toEqual(w.mission!.current.score.withdrawn);
      expect(replay.frames.at(-1)!.withdrawn![0]).toBeGreaterThan(0);
      view.dispose();
    },
  );

  it('keeps long untimed recordings within the motion budget, including a branch after a seek', () => {
    const w = new BattleSimulation(newGame(boards[0], ['default', 'default'], 'deathmatch'), false);
    const recording = new Recorder(w);
    const stride = recording.interval;
    const before = recording.export(w);
    // Drive only recorder sample times. Simulation and checkpoint parity have separate tests.
    const frameBytes = before.frames[0].buffer.byteLength;
    const steps = Math.ceil(MOTION_BYTES / frameBytes) * 3;
    for (let i = 1; i <= steps; i++) {
      w.tick = i * stride;
      recording.capture(w);
    }
    expect(recording.interval).toBeGreaterThan(stride);
    const first = recording.export(w);
    expect(first.frames.length * frameBytes).toBeLessThanOrEqual(MOTION_BYTES);
    expect(first.frames[0].tick).toBe(0);
    expect(first.frames.at(-1)!.tick).toBe(w.tick);
    w.tick = Math.floor(w.tick * 0.7) + 1;
    recording.truncate(w.tick);
    w.tick++;
    recording.capture(w);
    const branched = recording.export(w);
    expect(branched.frames.at(-1)!.tick).toBe(w.tick);
    expect(branched.frames.every((f, i, all) => !i || f.tick > all[i - 1].tick)).toBe(true);
  });
});
