import { describe, expect, it } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  detectSilentStall,
  enableV4Movement,
  evaluate18ArcRetreat,
  evaluateCrossingOptions,
  getActiveYield,
  isV4MovementEnabled,
  selectV4Crossing,
  setCrossingDamaged,
  stepBridgeTraffic,
} from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';

function makeRiverScenario(seed: number) {
  const s = createMission('gate', { bridge: true });
  s.seed = seed;
  // Compact scenario for fast deterministic verification on 70M partition.
  const vis0 = s.formations[0];
  const vis1 = s.formations[2];
  const vis2 = s.formations[4];
  const opp0 = s.formations[1];
  Object.assign(vis0, { count: 24, x: -20, z: 72, duty: 'line', shape: 'column' });
  Object.assign(vis1, { count: 24, x: 0, z: 86, duty: 'line', shape: 'column' });
  Object.assign(vis2, { count: 24, x: 24, z: 76, duty: 'line', shape: 'column' });
  Object.assign(opp0, { count: 16, x: 0, z: -78, duty: 'line', shape: 'line' });
  s.formations = [vis0, opp0, vis1, vis2];
  Object.assign(s.mission!, {
    x: 0,
    z: -96,
    radius: 32,
    sustain: 300,
    orders: [
      { tick: 1, group: vis0.id, order: 'join' },
      { tick: 1, group: vis1.id, order: 'join' },
      { tick: 1, group: vis2.id, order: 'join' },
    ],
  });
  expect(validateScenario(s).errors).toEqual([]);
  return s;
}

describe('V4 Movement, Bridge Traffic & Formation Physics (Team 1)', () => {
  it('defaults to OFF with zero ambient env flags and preserves V3 state digest', () => {
    const s = makeRiverScenario(70000000);
    const a = new BattleSimulation(s, false);
    const b = new BattleSimulation(s, false);
    expect(isV4MovementEnabled(a)).toBe(false);
    expect(a.v4Movement).toBeUndefined();
    for (let i = 0; i < 60; i++) {
      a.step();
      b.step();
    }
    expect(a.captureSnapshot().v4Movement).toBeUndefined();
    expect(a.getStateDigest()).toBe(b.getStateDigest());
  });

  it('proves shortest route is a bad idea when center bridge is congested or contested', () => {
    const s = makeRiverScenario(70000001);
    const sim = new BattleSimulation(s, false);
    const state = enableV4Movement(sim);
    const mover = sim.formations[0];

    // Place mover slightly closer to the center bridge (x=0) than east ford (x=136.8).
    mover.centroidX = 30;
    mover.centroidZ = 65;

    // Without congestion or threat, center bridge is shortest.
    const clear = evaluateCrossingOptions(
      sim.terrain,
      mover.centroidX,
      mover.centroidZ,
      110,
      -80,
      mover,
      [],
      state,
      null,
    )!;
    expect(clear).not.toBeNull();
    expect(clear.shortest.crossingId).toBe(clear.chosen.crossingId);
    expect(clear.switchedFromShortest).toBe(false);

    // Now simulate heavy friendly congestion + active queue on the shortest bridge
    // plus an observed enemy threat near the far landing.
    const bridgeId = clear.shortest.crossingId;
    state.queues[bridgeId] = [1, 2, 3];
    const congested = evaluateCrossingOptions(
      sim.terrain,
      mover.centroidX,
      mover.centroidZ,
      110,
      -80,
      mover,
      sim.formations,
      state,
      { x: clear.shortest.x, z: clear.shortest.z - 20 },
    )!;
    expect(congested.shortest.crossingId).toBe(bridgeId);
    expect(congested.switchedFromShortest).toBe(true);
    expect(congested.chosen.crossingId).not.toBe(bridgeId);
    expect(congested.chosen.effectiveCost).toBeLessThan(congested.shortest.effectiveCost);
  });

  it('reroutes around explicitly damaged/blocked crossings', () => {
    const s = makeRiverScenario(70000002);
    const sim = new BattleSimulation(s, false);
    const state = enableV4Movement(sim);
    const mover = sim.formations[0];
    const center = sim.terrain.crossings.find((c) => Math.abs(c.x) < 10)!;

    setCrossingDamaged(state, center.id, true);
    const pick = selectV4Crossing(sim, mover, 0, -90, state);
    expect(pick).toBeDefined();
    expect(pick!.id).not.toBe(center.id);
    expect(state.metrics.damagedReroutes).toBeGreaterThanOrEqual(1);
    expect(state.metrics.alternateCrossingsChosen).toBeGreaterThanOrEqual(1);
  });

  it('prevents opposing-traffic deadlock and breaks locked-partner cycles deterministically', () => {
    const s = makeRiverScenario(70000003);
    const sim = new BattleSimulation(s, false);
    const state = enableV4Movement(sim);
    const bridge = sim.terrain.crossings.find((c) => Math.abs(c.x) < 10)!;

    const north = sim.formations[0];
    const south = sim.formations[2];
    north.centroidX = bridge.x;
    north.centroidZ = bridge.z + 10;
    north.movement.goalZ = bridge.z - 50;
    south.centroidX = bridge.x;
    south.centroidZ = bridge.z - 10;
    south.movement.goalZ = bridge.z + 50;

    // Seed an artificial mutual yield cycle to verify breaker invariant.
    state.yields[String(north.index)] = {
      formationIdx: north.index,
      yieldToIdx: south.index,
      crossingId: bridge.id,
      sinceTick: sim.tick,
      expiresTick: sim.tick + 100,
    };
    state.yields[String(south.index)] = {
      formationIdx: south.index,
      yieldToIdx: north.index,
      crossingId: bridge.id,
      sinceTick: sim.tick,
      expiresTick: sim.tick + 100,
    };

    stepBridgeTraffic(sim, state);
    expect(state.metrics.lockedPartnersBroken).toBeGreaterThanOrEqual(1);
    expect(state.queues[bridge.id].length).toBeGreaterThanOrEqual(2);

    // At most one partner yields; never mutual!
    const yNorth = getActiveYield(sim, north, state);
    const ySouth = getActiveYield(sim, south, state);
    expect(yNorth && ySouth).toBeFalsy();
  });

  it('evaluates 18-arc cover/deconfliction safe retreat and avoids deep water', () => {
    const s = makeRiverScenario(70000004);
    const sim = new BattleSimulation(s, false);
    const state = enableV4Movement(sim);
    const f = sim.formations[0];
    f.centroidX = 0;
    f.centroidZ = 65;

    const pick = evaluate18ArcRetreat(sim, f, Math.PI, state.config, state);
    expect(pick).not.toBeNull();
    expect(pick!.validArcs).toBeGreaterThan(0);
    expect(sim.terrain.getSurfaceAt(pick!.x, pick!.z)).not.toBe(SurfaceType.DEEP_WATER);
    expect(sim.terrain.barrierTime(f.centroidX, f.centroidZ, pick!.x, pick!.z, 1)).toBe(Infinity);
    expect(state.metrics.retreatsEvaluated).toBe(1);

    // When standing directly on a bridge, hold causeway instead of scattering into water.
    const bridge = sim.terrain.crossings.find((c) => c.isBridge)!;
    f.centroidX = bridge.x;
    f.centroidZ = bridge.z;
    const onBridge = evaluate18ArcRetreat(sim, f, Math.PI, state.config, state);
    expect(onBridge).toBeNull();
  });

  it('detects silent stalls and recommends recovery actions', () => {
    const s = makeRiverScenario(70000005);
    const sim = new BattleSimulation(s, false);
    const state = enableV4Movement(sim, { silentStallTicks: 40 });
    const f = sim.formations[0];

    expect(detectSilentStall(sim, f, state, true).stalled).toBe(false);
    sim.tick = 45;
    const first = detectSilentStall(sim, f, state, true);
    expect(first.stalled).toBe(true);
    expect(first.consecutiveStalls).toBe(1);
    expect(first.recommendedAction).toBe('side-step-arc');

    sim.tick = 90;
    const second = detectSilentStall(sim, f, state, true);
    expect(second.stalled).toBe(true);
    expect(second.consecutiveStalls).toBe(2);
    expect(second.recommendedAction).toBe('replan-alternate');
    expect(state.metrics.silentStallsDetected).toBe(2);
  });

  it('does not crash on single-zone plaza bounds checks', () => {
    const s = createMission('district');
    s.seed = 70000006;
    const sim = new BattleSimulation(s, false);
    enableV4Movement(sim);
    // Force single-zone plaza with out-of-range group post index.
    const mission = sim.mission!.current;
    mission.score.zones = [mission.score.zones[0]];
    mission.groups[0].post = 2;
    mission.groups[0].intent = 'contest';
    expect(() => {
      for (let i = 0; i < 40; i++) sim.step();
    }).not.toThrow();
  });

  it('replays an offline movement opt-in without importing the extra rules in a player save', () => {
    const s = makeRiverScenario(70000008);
    const run = new BattleSimulation(s, false);
    const before = run.captureSnapshot();
    enableV4Movement(run, { silentStallTicks: 47, bridgeTrafficEnabled: false });
    for (let tick = 0; tick < 40; tick++) run.step();
    const snapshot = structuredClone(run.captureSnapshot());
    const replay = new BattleSimulation(s, false);
    const original = replay.getStateDigest();
    expect(() => replay.resumeMission(snapshot)).toThrow();
    expect(replay.getStateDigest()).toBe(original);
    const broken = structuredClone(snapshot);
    broken.v4Movement!.config.congestionWeight = NaN;
    expect(() => replay.restoreSnapshot(broken)).toThrow(/traffic/);
    expect(replay.getStateDigest()).toBe(original);
    replay.restoreSnapshot(snapshot);
    expect(replay.getStateDigest()).toBe(run.getStateDigest());
    expect(replay.v4Movement!.config.silentStallTicks).toBe(47);
    for (let tick = 0; tick < 32; tick++) {
      run.step();
      replay.step();
    }
    expect(replay.getStateDigest()).toBe(run.getStateDigest());
    replay.restoreSnapshot(before);
    expect(replay.getStateDigest()).toBe(original);
    expect(isV4MovementEnabled(replay)).toBe(false);
  });

  it('preserves bit-exact save/resume digest with V4 movement active', () => {
    const s = makeRiverScenario(70000007);
    const full = new BattleSimulation(s, false);
    enableV4Movement(full);
    for (let i = 0; i < 120; i++) full.step();
    const snap = full.captureSnapshot();
    expect(snap.v4Movement).toBeDefined();

    for (let i = 0; i < 120; i++) full.step();
    const fullDigest = full.getStateDigest();

    const resumed = new BattleSimulation(s, false);
    resumed.restoreSnapshot(snap);
    expect(isV4MovementEnabled(resumed)).toBe(true);
    for (let i = 0; i < 120; i++) resumed.step();
    expect(resumed.getStateDigest()).toBe(fullDigest);
    expect(resumed.v4Movement!.metrics).toEqual(full.v4Movement!.metrics);
  });
});
