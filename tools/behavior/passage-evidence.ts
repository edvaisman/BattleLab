import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { duration, passageLayout, type PassageFrame } from './passage.js';
import { type PassageResult, measurePassage, passageDesign } from './measure-passage.js';
import { digest, type Point } from './parade.js';

type Job = ReturnType<typeof passageDesign>[number];
export const trackName = (j: Job) => [j.count, j.face, j.engine, j.repeat].join('-');
export const passageBytes = (count: number) => 2 * (duration + 2) * count;

export function* recordPassage(frames: Iterable<PassageFrame>, bytes: Buffer) {
  let i = 0;
  for (const sample of frames) {
    for (const [x, z] of sample.positions) {
      bytes.writeInt16LE(x, i);
      bytes.writeInt16LE(z, i + 2);
      i += 4;
    }
    yield sample;
  }
  if (i !== bytes.length) throw Error('Incomplete queue trace');
}
export function readMotion(root: string, job: Job) {
  const size = passageBytes(job.count);
  const data = gunzipSync(readFileSync(join(root, trackName(job) + '.bin.gz')), { maxOutputLength: size });
  if (data.length !== size) throw Error('Truncated movement file');
  return data;
}
export function* decodeMotion(count: number, raw: Buffer, idle: number | null): Generator<PassageFrame> {
  if (raw.length !== passageBytes(count)) throw Error('Missing passage samples');
  let k = 0;
  for (let t = 0; t <= duration; t++) {
    const positions: Point[] = [];
    for (let i = 0; i < (t === 0 ? count : count / 2); i++) {
      positions.push([raw.readInt16LE(k), raw.readInt16LE(k + 2)]);
      k += 4;
    }
    yield { seconds: t, positions, idleDecision: t === duration && idle !== null ? idle : undefined };
  }
}
export function validateMotion(row: PassageResult, data: Buffer) {
  if (!row.ok) throw Error('No usable record');
  const m = measurePassage(row.count, row.face, decodeMotion(row.count, data, row.motion.idle));
  if (digest(m) !== digest(row.motion)) throw Error('Different trajectory ' + trackName(row));
}
export type RouteCheck = 'paired' | 'front' | 'refresh';
export function passagePlan(check: RouteCheck) {
  return passageDesign().filter(
    (job) =>
      check === 'paired' ||
      (check === 'front' ? job.engine === 'battlelab' : job.engine === 'recoil' && job.face === 'timed'),
  );
}
export function verifyRefresh(log: string, count: number, raw: Buffer, baseline: Buffer, near: number) {
  const packets = [...log.matchAll(/\[f=(\d+)\] BLR (\d+)$/gm)];
  if (packets.length !== 1 || +packets[0][1] !== 3000 || +packets[0][2] !== count / 2 - near)
    throw Error('Incorrect number or timing of refreshed orders');
  const size = 2 * count * 102; // all actors at zero, moving half at timestamps 1 to 100
  const sample = raw.subarray(0, size);
  if (
    raw.length !== passageBytes(count) ||
    baseline.length !== raw.length ||
    !sample.equals(baseline.subarray(0, size))
  )
    throw Error('Changed positions before the command refresh');
  return { sent: count / 2 - near, prefix: createHash('sha256').update(sample).digest('hex') };
}
export function passageReport(rows: PassageResult[], mode: RouteCheck = 'paired') {
  const jobs = passagePlan(mode);
  if (jobs.length !== rows.length || jobs.some((j, i) => trackName(j) !== trackName(rows[i])))
    throw Error('Incorrect passage schedule');
  for (const row of rows) {
    if (!row.ok) {
      if (!row.error) throw Error('Unexplained passage failure');
      continue;
    }
    const { count, face, motion: m } = row;
    const plan = passageLayout(count, face);
    const last = m.timeline.at(-1)!;
    if (
      mode === 'refresh'
        ? !row.refresh ||
          !/^[a-f0-9]{64}$/.test(row.refresh.prefix) ||
          row.refresh.sent !== count / 2 - m.timeline[100]?.[2]
        : row.refresh !== undefined
    )
      throw Error('Mismatched refresh observations');
    if (
      m.count !== count ||
      m.face !== face ||
      m.movers !== count / 2 ||
      m.initial !== digest(plan.points) ||
      !/^[a-f0-9]{64}$/.test(m.hash) ||
      m.timeline.length !== duration + 1 ||
      m.timeline.some(
        ([inside, ever, near, close, spread, crowd], i) =>
          ![inside, ever, near, close, spread, crowd].every(
            (v) => Number.isSafeInteger(v) && v >= 0 && v <= count / 2,
          ) ||
          spread > plan.groups.length / 2 ||
          inside > ever ||
          near > close ||
          (i > 0 && ever < m.timeline[i - 1][1]),
      ) ||
      last[0] !== m.inside ||
      last[1] !== m.entered ||
      last[2] !== m.three ||
      last[3] !== m.ten ||
      m.peak !== Math.max(...m.timeline.map((f) => f[5])) ||
      m.split !== m.timeline.reduce((n, v) => n + v[4], 0) ||
      m.groupSamples !== ((duration + 1) * plan.groups.length) / 2
    )
      throw Error('Invalid passage data ' + trackName(row));
  }
  const compact = (r: PassageResult) => {
    if (!r.ok) return { error: r.error };
    const { timeline, ...rest } = r.motion;
    const half = timeline.findIndex((x) => x[1] >= r.count / 4);
    return {
      ...rest,
      half: half === -1 ? null : half,
      spread: rest.split / rest.groupSamples,
      ...(r.refresh ? { refresh: r.refresh } : {}),
    };
  };
  return jobs
    .filter((j) => j.repeat === 1)
    .map((j) => {
      const pair = rows.filter((r) => r.count === j.count && r.engine === j.engine && r.face === j.face);
      const same =
        pair[0].ok &&
        pair[1].ok &&
        digest(pair[0].motion) === digest(pair[1].motion) &&
        JSON.stringify(pair[0].refresh) === JSON.stringify(pair[1].refresh);
      return {
        count: j.count,
        engine: j.engine,
        face: j.face,
        same,
        primary: compact(pair[0]),
        repeat: compact(pair[1]),
      };
    });
}
