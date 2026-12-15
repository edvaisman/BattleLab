import { it, describe, expect } from 'vitest';
import { gzipSync } from 'node:zlib';
import { observeOccupancy, observationDesign } from '../tools/behavior/occupancy.js';
import { verifyTrack } from '../tools/behavior/viewer/build.js';
import { checkStart } from '../tools/behavior/viewer/starts.js';
import { design, prepare, runRelease, seedSet } from '../tools/behavior/release.js';

describe('offline replay records', () => {
  it('accepts only the measured intact start with the right generals, forces, terrain and seed', () => {
    const profiles = design([]).filter((job) => job.front === 'intact');
    for (const job of profiles) {
      const source = prepare(job).scenario;
      const trial = runRelease({ ...job, seed: seedSet(1)[0] }, 2);
      expect(() => checkStart(source, trial)).not.toThrow();
      expect(() => checkStart(source, { ...trial, front: 'open' })).toThrow(/intact/);
      expect(() => checkStart(source, { ...trial, seed: source.seed })).toThrow(/layout/);
    }
    const custom = runRelease(profiles[1], 2);
    const normal = prepare(profiles[0]).scenario;
    expect(() => checkStart(normal, custom)).toThrow(/layout/);
    expect(() => checkStart({ ...normal, formations: [] }, custom)).toThrow(/Invalid/);
  });
  it('checks positions, stable IDs, clocks, walls, populations and end state on the public map', () => {
    const { summary, recorder } = observeOccupancy(observationDesign()[0], true, 2);
    const { info, frames } = recorder!;
    const bytes = gzipSync(Buffer.concat(frames));
    const check = () => verifyTrack(info, bytes, summary);
    expect(check).not.toThrow();
    info.samples[0].inside[0] = 1;
    expect(check).toThrow(/courtyard/);
    info.samples[0].inside[0] = 0;
    info.samples[0].gaps = [4];
    expect(check).toThrow(/sample/);
    info.samples[0].gaps = [];
    info.groups[0].first++;
    expect(check).toThrow(/groups/);
    info.groups[0].first--;
    expect(check).not.toThrow();
    const altered = Buffer.concat(frames);
    altered.writeInt16LE(800, 0);
    expect(() => verifyTrack(info, gzipSync(altered), summary)).toThrow(/Off-map/);
    expect(() => verifyTrack(info, gzipSync(frames[0]), summary)).toThrow(/Truncated/);
  });
});
