import { describe, expect, it } from 'vitest';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';

type Snapshot = ReturnType<BattleSimulation['captureSnapshot']>;
function convoy() {
  return new BattleSimulation(profileGame('v4_convoy_live_150', 68700015)!, false);
}
describe('Interruption recovery on a live crossing', () => {
  it('leaves the running world alone when an older save contains bad data', () => {
    const w = convoy();
    while (w.tick < 21) w.step();
    const first = w.captureSnapshot();
    while (w.tick < 62) w.step();
    const latest = w.getStateDigest();
    const mutations: Record<string, (s: Snapshot) => void> = {
      'swapped memory type': (s) => {
        s.stamina = new Int32Array(s.stamina.length) as unknown as Float32Array;
      },
      'one missing soldier': (s) => {
        s.hp = s.hp.slice(1);
      },
      'nonfinite position': (s) => {
        s.kinematicsA[0] = NaN;
      },
      'invalid random generator': (s) => {
        s.rngState = 2 ** 32;
      },
      'extra projectile': (s) => {
        s.projCount++;
      },
      'truncated history': (s) => {
        s.prevPose = s.prevPose.slice(1);
      },
      'unknown formation': (s) => {
        s.formations.pop();
      },
      'mismatched fortifications': (s) => {
        s.fortHp = new Float64Array(s.fortHp.length + 1);
      },
      'missing flags': (s) => {
        delete s.missionFlags;
      },
      'bad order history': (s) => {
        s.orders!.pop();
      },
      'old movement trace': (s) => {
        s.formations.at(-1)!.movement.trace.push(Infinity);
      },
      'wrong identity': (s) => {
        Object.assign(s.formations[0], { armyId: 1 });
      },
      'changed unit type': (s) => {
        Object.assign(s.formations[0], { unitType: 'archers' });
      },
      'changed soldier owner': (s) => {
        s.identityPacked[0] ^= 1;
      },
      'impossible lifecycle': (s) => {
        s.identityPacked[0] |= 0xf0000000;
      },
      'infinite speed': (s) => {
        s.formations[1].movement.speed = Infinity;
      },
      'extra assumption': (s) => {
        Object.assign(s.assumptions, { newAssumption: 1 });
      },
      'nonfinite fatigue': (s) => {
        s.assumptions.fatigueRate = NaN;
      },
      'invalid roster count': (s) => {
        s.formations[0].aliveCount = -1;
      },
      'changed crossing limit': (s) => {
        s.v4Movement!.config.maxYieldTicks++;
      },
      'invented lane': (s) => {
        s.v4Movement!.queues['ghost'] = [0];
      },
      'missing movement': (s) => {
        delete s.v4Movement;
      },
      'truncated mission roster': (s) => {
        s.mission!.groups.pop();
      },
      'missing crew list': (s) => {
        Object.assign(s.mission!.groups[0], { crews: null });
      },
      'missing convoy': (s) => {
        delete s.convoy;
      },
    };
    for (const [label, change] of Object.entries(mutations)) {
      const bad = structuredClone(first);
      change(bad);
      expect(() => w.restoreSnapshot(bad), label).toThrow();
      expect(w.getStateDigest(), label).toBe(latest);
    }
    w.restoreSnapshot(first);
    while (w.tick < 62) w.step();
    expect(w.getStateDigest()).toBe(latest);
  });
  it('keeps the obstacle result private to the caller through repeated collisions and clear moves', () => {
    const a = convoy(),
      b = convoy();
    const scratch = { x: NaN, z: NaN, hitObstacle: false };
    const original = a.terrain.resolveObstacles(0, 0, 0.5, 0);
    const saved = { ...original };
    for (const [x, z] of [
      [10000, -10000],
      [0, 0],
      [-100, 75],
      [100, -75],
    ]) {
      expect(a.terrain.resolveObstaclesInto(x, z, 0.5, z, x, true, scratch)).toBe(scratch);
      expect(scratch).toEqual(b.terrain.resolveObstacles(x, z, 0.5, z, x, true));
      expect(original).toEqual(saved);
    }
    for (let i = 0; i < 70; i++) {
      a.step();
      b.step();
    }
    expect(a.getStateDigest()).toBe(b.getStateDigest());
  });
});
