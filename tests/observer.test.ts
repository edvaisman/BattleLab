import { describe, it, expect } from 'vitest';
import {
  label,
  observationDesign,
  observeOccupancy,
  prepareObservation,
  trackRecorder,
} from '../tools/behavior/occupancy';
import { checkReruns, occupancyReport } from '../tools/behavior/observation-report';
import { runRelease, seedSet } from '../tools/behavior/release';
import { orderReport, runSymmetric, symmetric, symmetryDesign } from '../tools/behavior/symmetry';
import { LifecycleState, packIdentity } from '@battlelab/simulation-core';

describe('observer and group order controls', () => {
  it('keeps observations, fresh order checks and confirmatory draws separate', () => {
    const jobs = observationDesign();
    expect(new Set(jobs.map(label)).size).toBe(85);
    expect(jobs.filter((j) => j.hold)).toHaveLength(27);
    expect(jobs.filter((j) => seedSet().includes(j.seed))).toHaveLength(3);
    expect(symmetryDesign()).toHaveLength(128);
    expect(() => occupancyReport([])).toThrow(/Incomplete/);
    expect(() => orderReport([])).toThrow(/Wrong order/);
    expect(() => checkReruns([], [])).toThrow(/repeat trials/);
  });
  it('changes exactly six orders without changing a single starting slot or wall', () => {
    const cases = observationDesign();
    const sim = prepareObservation(cases[5]);
    expect(sim.formations.filter((f) => f.armyId === 1 && f.stance === 'hold')).toHaveLength(8);
    expect(sim.terrain.getIntactFortifications()).toHaveLength(28);
    expect(() => prepareObservation({ ...cases[3], hold: true })).toThrow(/Invalid order/);
  });
  it('observes both teams and includes the terminal half second without changing the game', () => {
    const j = observationDesign()[7];
    const { summary, recorder } = observeOccupancy(j, true, 50);
    const release = runRelease(j, 50);
    expect(summary.digest).toEqual(release.digest);
    expect(summary.sides).toEqual(release.sides);
    expect(recorder!.info.samples.map((s) => s.tick)).toEqual([0, 40, 50]);
    expect(recorder!.info.samples[0]).toMatchObject({ inside: [0, 900], active: [1130, 900] });
    expect(recorder!.frames.every((frame) => frame.length === 4 * 2030)).toBe(true);
  });
  it('retains stable point indices and distinguishes moving, routing and missing agents', () => {
    const sim = symmetric(5, 0);
    const track = trackRecorder(sim);
    track.record([120, 120], [0, 0]);
    sim.kinematicsA[0] += 1;
    sim.kinematicsA[1] -= 2;
    sim.identityPacked[1] = packIdentity(0, 1, 0, 0, LifecycleState.ROUTING);
    sim.identityPacked[2] = packIdentity(0, 1, 0, 0, LifecycleState.WITHDRAWN);
    track.record([118, 120], [0, 0]);
    const b = track.frames[1];
    expect([0, 2, 4, 6, 8, 10, 12].map((i) => b.readInt16LE(i))).toEqual([2, -4, 16384, 0, -32768, 0, 0]);
  });
  it('reverses the list while preserving the physical side, condition and direction of every slot', () => {
    const a = symmetric(358, 0),
      b = symmetric(358, 1);
    for (let i = 0; i < 120; i++) {
      const p = i * 4,
        q = (i + 120) * 4;
      expect(a.kinematicsA[p] + a.kinematicsA[q]).toBeCloseTo(0);
      expect(a.kinematicsA[p + 1] + a.kinematicsA[q + 1]).toBeCloseTo(0);
      expect(a.kinematicsA.slice(p, p + 4)).toEqual(b.kinematicsA.slice(q, q + 4));
      expect(a.kinematicsB.slice(p, p + 4)).toEqual(b.kinematicsB.slice(q, q + 4));
      expect(a.hp[i]).toBe(b.hp[i + 120]);
      expect(a.attackCooldown[i]).toBe(a.attackCooldown[i + 120]);
    }
    const job = symmetryDesign()[0];
    expect(runSymmetric(job)).toEqual(runSymmetric(job));
  });
});
