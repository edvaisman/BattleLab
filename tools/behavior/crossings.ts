import { deflateSync, inflateSync } from 'node:zlib';
import { duration, gateAt, secondAt, type PassageFrame } from './passage.js';
import { passageDesign, type PassageResult } from './measure-passage.js';
import { type Runtime } from './court-design.js';

// Frame, zero-based actor ID and the two consecutive centers in 1/10,000
// game units. Preserving integer endpoints lets anyone check the geometry.
export type Crossing = [number, number, number, number, number, number];
const scale = 10000;
function changed(a: number, b: number, c: number) {
  return a < c !== b < c;
}
function anyLine(x0: number, z0: number, x: number, z: number) {
  return (
    changed(z0, z, -18 * scale) ||
    changed(z0, z, -262 * scale) ||
    changed(x0, x, -266 * scale) ||
    changed(x0, x, 266 * scale)
  );
}
export function throughWall([frame, , x0, z0, x, z]: Crossing, hz: number) {
  const touched: { face: string; depth: number }[] = [];
  const tolerance = scale / 20;
  for (const at of [-18 * scale, -262 * scale]) {
    if (!changed(z0, z, at)) continue;
    const q = x0 + ((x - x0) * (at - z0)) / (z - z0);
    if (Math.abs(q) > 266 * scale + tolerance) continue;
    const right = (frame <= hz * secondAt ? 30 : 88) * scale;
    const edge =
      at === -262 * scale || frame <= hz * gateAt ? Infinity : Math.max(-30 * scale - q, q - right);
    if (edge > tolerance)
      touched.push({
        face: at === -262 * scale ? 'rear' : 'front',
        depth: Math.min(266 * scale - Math.abs(q), edge) / scale,
      });
  }
  for (const at of [-266 * scale, 266 * scale]) {
    if (!changed(x0, x, at)) continue;
    const q = z0 + ((z - z0) * (at - x0)) / (x - x0);
    if (q >= -262 * scale - tolerance && q <= -18 * scale + tolerance)
      touched.push({
        face: at < 0 ? 'left' : 'right',
        depth: Math.min(q + 262 * scale, -18 * scale - q) / scale,
      });
  }
  return touched;
}
export function auditPositions(movers: number, hz: number) {
  const events: Crossing[] = [];
  let seen = 0;
  const previous = new Int32Array(movers * 2);
  function sample(tick: number, data: ArrayLike<number>, stride = 4, factor = scale) {
    if (tick !== seen++ || data.length < stride * movers) throw Error('Incorrect observation sequence');
    for (let i = 0; i < movers; i++) {
      const x = Math.round(data[i * stride] * factor),
        z = Math.round(data[i * stride + 1] * factor);
      if (!Number.isFinite(x + z)) throw Error('Bad crossing sample');
      const a = previous[i * 2],
        b = previous[i * 2 + 1];
      if (tick > 0 && anyLine(a, b, x, z)) events.push([tick, i, a, b, x, z]);
      previous[i * 2] = x;
      previous[i * 2 + 1] = z;
    }
  }
  function result() {
    if (seen !== hz * duration + 1) throw Error('Incomplete position monitor');
    return events;
  }
  return { sample, result };
}

export function parseCrossings(raw: string, count: number) {
  const records: Crossing[] = [];
  let end = false;
  for (const line of raw.split('\n')) {
    const packet = /\[f=(\d+)\] BLX (.+)$/.exec(line);
    if (!packet) continue;
    if (end) throw Error('Extra crossing packet');
    const fields = packet[2].split(' ');
    const frame = Number(packet[1]);
    if (fields[0] === 'END') {
      end =
        frame === duration * 30 &&
        fields.length === 4 &&
        +fields[1] === frame + 1 &&
        +fields[2] === records.length &&
        +fields[3] === count / 2;
      if (!end) throw Error('Invalid crossing count');
    } else {
      if (fields.length !== 6 || +fields[0] !== frame || !fields.every((s) => /^-?\d+$/.test(s)))
        throw Error('Invalid crossing packet');
      records.push(fields.map(Number) as Crossing);
    }
  }
  if (!end) throw Error('Incomplete high-rate native monitor');
  return records;
}

export function* scanCoarse(
  n: number,
  frames: Iterable<PassageFrame>,
  monitor: ReturnType<typeof auditPositions>,
) {
  const xy = new Int32Array(n);
  for (const frame of frames) {
    for (let i = 0; i < n / 2; i++) {
      xy[2 * i] = frame.positions[i][0];
      xy[2 * i + 1] = frame.positions[i][1];
    }
    monitor.sample(frame.seconds, xy, 2, scale / 10);
    yield frame;
  }
}

export function packCrossings(rows: Crossing[]) {
  const buf = Buffer.alloc(24 * rows.length);
  let k = 0;
  for (const row of rows)
    for (const number of row) {
      buf.writeInt32LE(number, k);
      k += 4;
    }
  return deflateSync(buf, { level: 9 }).toString('base64');
}
export function unpackCrossings(data: string, hz: number, n: number) {
  const raw = inflateSync(Buffer.from(data, 'base64'), { maxOutputLength: 24 * 200000 });
  if (raw.length % 24 !== 0) throw Error('Corrupt crossing record');
  const records: Crossing[] = [];
  let prev = -1;
  for (let k = 0; k < raw.length; k += 24) {
    const line = Array.from({ length: 6 }, (_, j) => raw.readInt32LE(k + 4 * j)) as Crossing;
    const [frame, i, a, b, x, z] = line;
    const key = frame * n + i;
    if (
      frame < 1 ||
      frame > duration * hz ||
      i < 0 ||
      i >= n / 2 ||
      key <= prev ||
      Math.max(...[a, b, x, z].map(Math.abs)) > 384 * scale ||
      !anyLine(a, b, x, z)
    )
      throw Error('Invalid center-line crossing');
    prev = key;
    records.push(line);
  }
  return records;
}
export type CrossingRow = {
  engine: Runtime;
  count: number;
  hash: string;
  high: string;
  coarse: string;
};
export const crossingPlan = () => passageDesign(1).filter((j) => j.face === 'timed');

export function crossingReport(rows: CrossingRow[], passages: PassageResult[]) {
  const plan = crossingPlan();
  if (plan.length !== rows.length) throw Error('Missing crossing trial');
  return plan.map((job) => {
    const row = rows.find((r) => r.count === job.count && r.engine === job.engine);
    if (!row) throw Error('Wrong crossing schedule');
    const original = passages.find(
      (r) => r.engine === row.engine && r.face === 'timed' && r.count === row.count && r.repeat === 1,
    );
    if (!original?.ok || original.motion.hash !== row.hash)
      throw Error('Different trajectory in the high-rate repeat');
    const hz = row.engine === 'battlelab' ? 20 : 30;
    const fine = unpackCrossings(row.high, hz, row.count);
    const coarse = unpackCrossings(row.coarse, 1, row.count);
    const flags = (records: Crossing[], rate: number) =>
      records.flatMap((r) =>
        throughWall(r, rate).map((s) => ({
          frame: r[0],
          actor: r[1],
          face: s.face,
          depth: s.depth,
        })),
      );
    const lo = flags(coarse, 1),
      hi = flags(fine, hz);
    if (lo.length !== original.motion.violations) throw Error('One-second crossing count disagrees');
    const id = (f: number, i: number) => f * row.count + i;
    const matches = new Set(fine.map(([f, i]) => id(Math.ceil(f / hz), i)));
    // Coordinates rounded to tenths can move a crossing to the next
    // sample. Record exact time-bin differences without losing those runs.
    const unmatchedSeconds = coarse.filter(([f, i]) => !matches.has(id(f, i))).length;
    const peak = (r: typeof lo) => (r.length ? Math.max(...r.map((a) => a.depth)) : null);
    const upheld = lo.filter((c) =>
      hi.some(
        (h) => c.actor === h.actor && Math.abs(c.frame - Math.ceil(h.frame / hz)) <= 1 && h.face === c.face,
      ),
    );
    return {
      engine: row.engine,
      count: row.count,
      hash: row.hash,
      hz,
      samples: ((duration * hz + 1) * row.count) / 2,
      highSegments: fine.length,
      coarseSegments: coarse.length,
      unmatchedSeconds,
      flagged: lo.length,
      confirmed: upheld.length,
      highFlags: hi.length,
      highActors: new Set(hi.map((h) => h.actor)).size,
      peakCoarse: peak(lo),
      peakHigh: peak(hi),
    };
  });
}
