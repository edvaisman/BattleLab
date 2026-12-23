import { describe, expect, it } from 'vitest';
import { BattleSimulation, digestState, type SimSnapshot } from '@battlelab/simulation-core';
import {
  convoyLive150,
  convoyLive1500,
  contestedRidge,
  setConvoyOpening,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { Playback, applyFrame, type Frame } from '../apps/web/src/playback.js';
import { missionLink, readLaunch } from '../apps/web/src/missionLinks.js';

const base = 'https://example.test/';
const brief = '?mission=v4_convoy_live_150&seed=80000000';
const standard = '?mission=v4_convoy_live_1500&seed=80000001';
const third = 'side0_wagon_3';

describe('The Last Crossing | player and replay contract', () => {
  it('round-trips each scripted branch, and a manually revised order remains carried by the full replay', async () => {
    for (const [mission, opening, n] of [
      [brief, 'bridge', 1],
      [brief, 'east', 1],
      [standard, 'guard-hq', 5],
      [standard, 'guard-west', 6],
      [standard, 'guard-east', 6],
      [standard, 'signal-east', 6],
      [standard, 'signal-west', 6],
      [standard, 'signal-bridge', 6],
    ] as const) {
      const play = (await readLaunch(new URL(base + mission + '&view=map&crossing=' + opening)))!;
      expect(play.mission!.orders).toHaveLength(n);
      const link = new URL(await missionLink(base, play));
      expect(link.searchParams.get('crossing')).toBe(opening);
      expect((await readLaunch(link))?.mission).toEqual(play.mission);
      const sim = new BattleSimulation(play, false);
      const idx = play.formations.findIndex((f) => f.id === third);
      expect(sim.mission!.queue(sim, idx, 'hold')).toBe(true);
      const manual = new URL(await missionLink(base, sim.scenario));
      expect(manual.hash).not.toBe('');
      const revised = await readLaunch(manual);
      expect(revised!.mission!.orders).toEqual([
        { tick: 1, group: third, order: 'hold' },
        ...play.mission!.orders.filter((o) => o.tick > 1),
      ]);
    }
    for (const path of [
      brief + '&crossing=guard-west',
      brief + '&crossing=signal-east',
      standard + '&crossing=east',
      '?mission=v4_supply_lines&crossing=east',
    ])
      await expect(readLaunch(new URL(base + path))).rejects.toThrow();
  });
  it('rejects impossible crossing missions, overlapping duties and wrong-side groups before starting', () => {
    const base = convoyLive150(80000000);
    const reject = (fn: (b: ScenarioV1) => void) => {
      const game = structuredClone(base);
      fn(game);
      expect(validateScenario(game).ok).toBe(false);
    };
    reject((b) => {
      delete b.mission!.traffic;
    });
    reject((b) => {
      b.mission!.convoyMission!.wagonGroupIds[0] = third;
    });
    reject((b) => {
      b.mission!.convoyMission!.rearGuardGroupIds = [third];
    });
    reject((b) => {
      b.mission!.convoyMission!.rearGuardGroupIds = ['missing'];
    });
    reject((b) => {
      b.mission!.convoyMission!.wagonGroupIds[0] = b.formations.find((f) => f.armyId === 1)!.id;
    });
    reject((b) => {
      b.mission!.convoyMission!.maxTicks--;
    });
    reject((b) => {
      b.mission!.convoyMission!.corridor.halfWidth = Infinity;
    });
    reject((b) => {
      b.mission!.convoyMission!.evacLineZ = 0;
    });
    reject((b) => {
      b.mission!.convoyMission!.rearGuardHoldMinTicks = 0;
    });
    reject((b) => {
      b.mission!.convoyMission!.minSurvivingToClear = 1.1;
    });
    reject((b) => {
      b.mission!.convoyMission!.requiredClearedGroups = 4;
    });
    const old = contestedRidge();
    const sim = new BattleSimulation(old, false);
    expect(sim.mission!.queue(sim, 0, 'cross-west')).toBe(false);
    old.mission!.orders.push({ tick: 1, group: old.formations[0].id, order: 'cross-east' });
    expect(validateScenario(old).ok).toBe(false);
  });
  it('reconciles an active route, group physics, totals, objectives and history before resume', () => {
    const game = convoyLive150(80000000);
    setConvoyOpening(game, 'bridge');
    const sim = new BattleSimulation(game, false);
    const idx = game.formations.findIndex((f) => f.id === third);
    while (sim.tick < 56) sim.step();
    const good = sim.captureSnapshot();
    const restored = new BattleSimulation(structuredClone(game), false);
    restored.resumeMission(structuredClone(good));
    expect(digestState(restored.captureSnapshot())).toBe(digestState(good));
    const reject = (mutate: (snap: SimSnapshot) => void) => {
      const bad = structuredClone(good);
      mutate(bad);
      expect(() => restored.resumeMission(bad)).toThrow();
      expect(digestState(restored.captureSnapshot())).toBe(digestState(good));
    };
    reject((s) => {
      delete s.convoy;
    });
    reject((s) => {
      s.convoy!.clearedGroupIds = [third, third];
    });
    reject((s) => {
      s.convoy!.phase = 'WITHDRAW_EVAC';
    });
    reject((s) => {
      s.convoy!.totalCasualties[1]++;
    });
    reject((s) => {
      s.convoy!.groups[idx].beyondGate++;
    });
    reject((s) => {
      s.convoy!.playerOverrides[0].tick--;
    });
    reject((s) => {
      s.convoy!.groups[idx].centroidX += 4;
    });
    reject((s) => {
      s.mission!.groups[idx].lock = 'cross-west';
    });
    reject((s) => {
      s.v4Movement!.damagedCrossings = ['nonexistent'];
    });
    sim.step();
    restored.step();
    expect(sim.getStateDigest()).toBe(restored.getStateDigest());
  });
  it('sends commands through Playback, shows real receipts and can replace a crossing on a rewind branch', () => {
    const setup = convoyLive150(80000000);
    const display = new BattleSimulation(structuredClone(setup), false);
    let frame!: Frame;
    const engine = new Playback((f) => {
      frame = structuredClone(f, { transfer: [f.buffer] });
      applyFrame(display, frame, true);
    });
    try {
      engine.command({ type: 'init', scenario: setup, generation: 1, budget: 16 << 20 });
      const idx = setup.formations.findIndex((f) => f.id === third);
      let sequence = 0;
      const recycle = () => engine.command({ type: 'recycle', buffer: frame.buffer });
      const order = (o: 'cross-west' | 'release' | 'cross-bridge') => {
        recycle();
        engine.command({
          type: 'orders',
          members: [{ groupId: third, receiptId: -1 }],
          order: o,
          sequence: ++sequence,
          keepPlaying: true,
        });
        expect(frame.notices?.find((n) => n.type === 'receipt')).toMatchObject({
          id: -1,
          tick: frame.tick + 1,
          error: undefined,
        });
      };
      const step = () => {
        recycle();
        engine.command({ type: 'step', sequence: ++sequence });
      };
      order('cross-west');
      expect(frame.tick).toBe(0);
      for (let i = 0; i < 12; i++) step();
      expect(display.convoy!.current.tick).toBe(12);
      expect(display.v4Movement?.lastTrafficTick).toBe(12);
      expect(display.mission!.current.groups[idx].lock).toBe('cross-west');
      expect(display.convoy!.current.ordersReceived).toBe(1);
      order('release');
      step();
      expect(frame.mission!.groups[idx].lock).toBeNull();
      recycle();
      engine.command({ type: 'seek', tick: 5, sequence: ++sequence });
      order('cross-bridge');
      expect(frame.tape?.map((o) => [o.tick, o.order])).toEqual([
        [1, 'cross-west'],
        [6, 'cross-bridge'],
      ]);
      step();
      expect(frame.mission!.groups[idx].lock).toBe('cross-bridge');
      expect(display.convoy!.current.playerOverrides.map((p) => p.order)).toEqual([
        'cross-west',
        'cross-bridge',
      ]);
    } finally {
      engine.dispose();
    }
  });
  it('keeps the recorded five-order approach intact when restoring a grand convoy', () => {
    const sim = new BattleSimulation(convoyLive1500(80000001), false);
    setConvoyOpening(sim.scenario, 'guard-hq');
    while (sim.tick < 45) sim.step();
    const next = convoyLive1500(80000001);
    setConvoyOpening(next, 'guard-east');
    const branch = new BattleSimulation(next, false);
    branch.resumeMission(sim.captureSnapshot());
    expect(branch.convoy!.current.ordersReceived).toBe(5);
    // Full-world fingerprints include the deliberately different future tape.
    expect(branch.getStateDigest()).not.toBe(sim.getStateDigest());
    for(let step=0;step<3;step++){
      expect(digestState(branch.captureSnapshot())).toBe(digestState(sim.captureSnapshot()));
      branch.step();sim.step();
    }
  });
});
