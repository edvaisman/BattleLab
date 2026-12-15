import { join } from 'node:path';
import { passageDesign, type PassageResult } from './measure-passage.js';
import { decodeMotion, readMotion, trackName, validateMotion } from './passage-evidence.js';
import { duration, gateAt, type Face } from './passage.js';
import { type Point } from './parade.js';
import { type Runtime } from './court-design.js';

type Counts = [number, number, number];
export type Spacing = {
  engine: Runtime | 'front';
  face: Face;
  count: number;
  hash: string;
  samples: Counts[];
};

// One spatial bin spans a full starting pitch. Look back through the
// surrounding nine bins, marking both endpoints of each close pair once.
export function neighborhood(n: number) {
  const width = 323;
  const bins = new Int32Array(width * width),
    next = new Int32Array(n),
    near = new Uint8Array(n);
  return (p: Point[]): Counts => {
    if (p.length !== n) throw Error('Incorrect moving population');
    bins.fill(-1);
    near.fill(145);
    for (let i = 0; i < n; i++) {
      const [x, z] = p[i];
      if (!Number.isInteger(x) || !Number.isInteger(z) || Math.max(Math.abs(x), Math.abs(z)) > 3840)
        throw Error('Off-grid center');
      const bin = 1 + Math.floor((x + 3840) / 24) + (1 + Math.floor((z + 3840) / 24)) * width;
      for (let r = -1; r <= 1; r++)
        for (let c = -1; c <= 1; c++)
          for (let j = bins[bin + r * width + c]; j >= 0; j = next[j]) {
            const dist = (p[j][0] - x) ** 2 + (p[j][1] - z) ** 2;
            if (dist < near[i]) near[i] = dist;
            if (dist < near[j]) near[j] = dist;
          }
      next[i] = bins[bin];
      bins[bin] = i;
    }
    let same = 0,
      quarter = 0,
      half = 0;
    for (let i = 0; i < n; i++) {
      if (!near[i]) same++;
      if (near[i] <= 36) quarter++;
      if (near[i] <= 144) half++;
    }
    return [same, quarter, half];
  };
}

export function measureSpacing(dir: string, rows: PassageResult[], frontOnly = false): Spacing[] {
  return rows.flatMap((r): Spacing[] => {
    if (r.repeat !== 1 || !r.ok) return [];
    const data = readMotion(frontOnly ? join(dir, 'front') : dir, r);
    validateMotion(r, data);
    const scan = neighborhood(r.count / 2),
      samples: Counts[] = [];
    for (const { seconds, positions } of decodeMotion(r.count, data, r.motion.idle))
      if (seconds > gateAt) samples.push(scan(positions));
    return [
      { engine: frontOnly ? 'front' : r.engine, face: r.face, count: r.count, hash: r.motion.hash, samples },
    ];
  });
}

export function spacingReport(rows: Spacing[], passages: PassageResult[], front: PassageResult[]) {
  const plan = passageDesign(1);
  const jobs = [
    ...plan.map((job) => ({ job, engine: job.engine, source: passages })),
    ...plan.filter((j) => j.engine === 'battlelab').map((job) => ({ job, engine: 'front', source: front })),
  ];
  const expected = jobs.flatMap(({ job, engine, source }) => {
    const r = source.find((r) => trackName(r) === trackName(job));
    if (!r) throw Error('Missing first trial');
    return r.ok ? [{ engine, hash: r.motion.hash, face: r.face, count: r.count }] : [];
  });
  if (rows.length !== expected.length) throw Error('Wrong number of spacing observations');
  return rows.map((r, i) => {
    const { samples, ...condition } = r;
    const ref = expected[i],
      agents = r.count / 2;
    if (
      ref.hash !== r.hash ||
      ref.engine !== r.engine ||
      ref.count !== r.count ||
      ref.face !== r.face ||
      samples.length !== duration - gateAt ||
      samples.some(
        (s) =>
          s.length !== 3 ||
          s[0] > s[1] ||
          s[1] > s[2] ||
          s.some((x) => !Number.isSafeInteger(x) || x < 0 || x === 1 || x > agents),
      )
    )
      throw Error('Invalid spacing series');
    function stats(index: number) {
      const values = samples.map((s) => s[index]);
      const total = values.reduce((a, b) => a + b, 0);
      const peak = Math.max(...values);
      return {
        total,
        peak,
        second: peak ? gateAt + 1 + values.indexOf(peak) : null,
        fraction: total / (agents * values.length),
      };
    }
    return {
      ...condition,
      observations: agents * samples.length,
      coincident: stats(0),
      quarter: stats(1),
      half: stats(2),
    };
  });
}
