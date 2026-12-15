import { describe, it, expect } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, squareAmount, currentWidth } from '@battlelab/simulation-core';

function setup() {
  const s = createMission('junction'),
    foot = s.formations[1],
    rider = s.formations.find((f) => f.armyId === 1 && f.rider === 'warden')!;
  Object.assign(foot, { count: 32, x: 0, z: 32, drill: 'variable' });
  Object.assign(rider, { count: 8, x: 0, z: -21 });
  s.formations = [foot, rider];
  s.mission!.orders = [
    { tick: 1, group: rider.id, order: 'hold' },
    { tick: 140, group: rider.id, order: 'leave' },
  ];
  s.mission!.seconds = s.mission!.sustain = 210;
  return s;
}
function footprint(w: BattleSimulation) {
  const f = w.formations[0];
  const span = (k: number) => {
    const v = Array.from({ length: f.initialCount }, (_, j) => w.kinematicsA[4 * (f.startAgentIdx + j) + k]);
    return Math.max(...v) - Math.min(...v);
  };
  return span(0) / span(1);
}
describe('adaptive geometry', () => {
  it('changes actual ground positions after observation, holds through loss, then recovers the line and replays', () => {
    const w = new BattleSimulation(setup());
    const f = w.formations[0],
      g = w.mission!.current.groups[0],
      ids = w.identityPacked.slice();
    const width = currentWidth(f);
    expect(footprint(w)).toBeGreaterThan(2);
    let peak = 0,
      progress = 0;
    while (w.tick < 470) {
      w.step();
      for (let i = 0; i < f.initialCount; i++) {
        const k = 4 * i;
        peak = Math.max(
          peak,
          Math.hypot(w.kinematicsA[k] - w.prevPose[k], w.kinematicsA[k + 1] - w.prevPose[k + 1]),
        );
      }
      expect(Math.abs(squareAmount(f) - progress)).toBeLessThanOrEqual(0.011);
      progress = squareAmount(f);
      if (w.tick === 50) {
        expect(g.contact).toMatchObject({ seen: true, mounted: true });
        expect(progress).toBeCloseTo(0.5);
        expect(g.stats.shapesFinished).toBe(0);
      }
      if (w.tick === 230) {
        expect(g.contact?.seen).toBe(false);
        expect(squareAmount(f)).toBe(1);
        expect(footprint(w)).toBeCloseTo(1, 1);
        expect(currentWidth(f)).toBeLessThan(width * 0.7);
      }
    }
    expect(g.stats.reshapes).toBe(2);
    expect(g.stats.shapesFinished).toBe(2);
    expect(peak).toBeLessThan(0.4);
    expect(footprint(w)).toBeGreaterThan(2);
    expect(f.cohesion).toBeGreaterThan(0.9);
    expect(w.identityPacked.slice(0, 32)).toEqual(ids.slice(0, 32));
    const digest = w.getStateDigest();
    w.seek(47);
    w.branchHere();
    expect(w.mission!.queue(w, 1, 'hold')).toBe(true);
    expect(w.formations[0].movement.blend).toBeCloseTo(0.47);
    const replay = new BattleSimulation(setup());
    while (replay.tick < 470) replay.step();
    replay.seek(250);
    replay.seek(470);
    expect(replay.getStateDigest()).toBe(digest);
  });
  it('requires the local mobile observation and a supported footprint', () => {
    for (const change of ['foot', 'hidden', 'fixed']) {
      const s = setup(),
        c = s.formations[1];
      if (change === 'foot') {
        c.unitType = 'sword_cohort';
        delete c.rider;
      }
      if (change === 'hidden') c.z = -219;
      if (change === 'fixed') s.formations[0].drill = 'flexible';
      const w = new BattleSimulation(s, false);
      while (w.tick < 118) w.step();
      expect(w.mission!.current.groups[0].stats.reshapes).toBe(0);
      expect(squareAmount(w.formations[0])).toBe(0);
    }
    const invalid = setup();
    invalid.formations[0].shape = 'wedge';
    expect(validateScenario(invalid).ok).toBe(false);
  });
});
