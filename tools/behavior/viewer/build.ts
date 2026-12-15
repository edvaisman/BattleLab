import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { exampleFrames, firstCourtSeed, readLines } from '../examples.js';
import { label, observationDesign, type Occupancy, type trackRecorder } from '../occupancy.js';
import { type Frame } from '../trace.js';
import { key, type ReleaseResult } from '../release.js';
import { type releaseReport, type courtReport } from '../analysis.js';
import { type occupancyReport } from '../observation-report.js';
import { type orderReport } from '../symmetry.js';
import { type scaleReport } from '../scale-report.js';
import { arena, recipe } from '../arena.js';
import { version } from '../native.js';
import { type PassageResult } from '../measure-passage.js';
import { readMotion, validateMotion, type passageReport } from '../passage-evidence.js';
import { duration, walls } from '../passage.js';
import { type strengthReport } from '../strength.js';
import { type crossingReport } from '../crossings.js';
import { type spacingReport } from '../spacing.js';
import { inspectStarts } from './starts.js';

export interface Decision {
  headline: string;
  summary: string;
  reasons: string[];
  next: string;
}
export interface Findings {
  release: ReturnType<typeof releaseReport>;
  court: ReturnType<typeof courtReport>;
  occupancy: ReturnType<typeof occupancyReport> | null;
  order: ReturnType<typeof orderReport>;
  scale: ReturnType<typeof scaleReport>;
  fixed: ReturnType<typeof scaleReport>;
  passage: ReturnType<typeof passageReport>;
  front: ReturnType<typeof passageReport>;
  refresh: ReturnType<typeof passageReport>;
  strength: ReturnType<typeof strengthReport>;
  crossings: ReturnType<typeof crossingReport>;
  spacing: ReturnType<typeof spacingReport>;
}
type Track = ReturnType<typeof trackRecorder>['info'];

// Unit IDs are implied by their position in the frame. Verify all recorded
// active counts against decoded points. Missing actors may never reappear.
export function verifyTrack(info: Track, packed: Buffer, summary: Occupancy) {
  const n = info.agents;
  if (
    n !== 10000 ||
    info.size.length !== 2 ||
    info.size.some((side) => side !== 760) ||
    info.groups.length !== 21 ||
    info.walls.length !== 30 ||
    info.walls.some((w) => w.length !== 4 || !w.every(Number.isFinite)) ||
    info.samples.length !== 1 + Math.ceil(summary.ticks / 40) ||
    info.samples.at(-1)?.tick !== summary.ticks
  )
    throw Error('Wrong public track');
  let next = 0;
  for (const g of info.groups) {
    if (g.first !== next || !Number.isSafeInteger(g.count) || g.count < 1 || ![0, 1].includes(g.side))
      throw Error('Invalid replay groups');
    next += g.count;
  }
  if (next !== n) throw Error('Wrong replay population');
  const size = 4 * n * info.samples.length;
  const raw = gunzipSync(packed, { maxOutputLength: size });
  if (raw.length !== size) throw Error('Truncated track');
  const xy = new Int16Array(n * 2);
  const absent = new Uint8Array(n);
  for (const [j, sample] of info.samples.entries()) {
    const active = [0, 0],
      minimum = [0, 0],
      maximum = [0, 0];
    if (sample.tick !== Math.min(j * 40, summary.ticks)) throw Error('Changed track clock');
    if (
      sample.active.length !== 2 ||
      sample.inside.length !== 2 ||
      sample.gaps.some((k, i) => !Number.isInteger(k) || k < 0 || k >= 30 || k <= sample.gaps[i - 1]) ||
      (j > 0 && info.samples[j - 1].gaps.some((k) => !sample.gaps.includes(k)))
    )
      throw Error('Invalid track sample');
    for (const group of info.groups)
      for (let i = group.first; i < group.first + group.count; i++) {
        const off = (j * n + i) * 4,
          dx = raw.readInt16LE(off),
          dz = raw.readInt16LE(off + 2);
        if (dx === -32768) {
          absent[i] = 1;
          continue;
        }
        if (absent[i]) throw Error('Actor restored after exit');
        const routing = dx > 8192;
        const x = xy[2 * i] + dx - (routing ? 16384 : 0);
        const z = xy[2 * i + 1] + dz;
        if (Math.max(Math.abs(x), Math.abs(z)) > 760) throw Error('Off-map track point');
        xy[2 * i] = x;
        xy[2 * i + 1] = z;
        if (!routing) {
          active[group.side]++;
          // A half-unit point rounded exactly onto an edge can be on
          // either side of it in the full-precision observer.
          if (Math.abs(x) < 532 && z > -532 && z < -36) minimum[group.side]++;
          if (Math.abs(x) <= 532 && z >= -532 && z <= -36) maximum[group.side]++;
        }
      }
    if (active.some((v, i) => v !== sample.active[i]))
      throw Error('Wrong active population at ' + sample.tick);
    if (sample.inside.some((v, i) => !Number.isInteger(v) || v < minimum[i] || v > maximum[i]))
      throw Error('Wrong courtyard population at ' + sample.tick);
  }
  if (
    summary.sides.some((s, i) => s[0] !== info.samples.at(-1)!.active[i]) ||
    summary.end.some((v, i) => v !== info.samples.at(-1)!.inside[i])
  )
    throw Error('Different track endpoint');
}

function tracks(evidence: string, dir: string) {
  const [, ...rows] = readLines<Occupancy>(join(evidence, 'occupancy.ndjson'));
  const [, ...game] = readLines<ReleaseResult>(join(evidence, 'release.ndjson'));
  const titles = [
    'Original generals',
    'Two openings',
    'Open front',
    'Both custom profiles',
    'Hold order test',
  ];
  const jobs = observationDesign().slice(0, 5);
  return [0, 3, 1, 2, 4].map((i) => {
    const job = jobs[i];
    const name = label(job);
    const base = join(dir, name.replaceAll('/', '-'));
    const info: Track = JSON.parse(readFileSync(base + '.json', 'utf8'));
    const poses = readFileSync(base + '.bin.gz');
    const summary = rows.find((r) => label(r) === name);
    const source = game.find((r) => key(r) === key(job));
    if (!summary || (!job.hold && summary.digest !== source?.digest))
      throw Error('Track digest mismatch ' + name);
    verifyTrack(info, poses, summary);
    return {
      ...info,
      poses: poses.toString('base64'),
      summary,
      title: titles[i],
      source: job.hold ? null : source,
    };
  });
}

function compact(frames: Frame[]) {
  const entered = new Set<number>();
  return frames.map((f) => {
    const points = f.positions.map((p, i) => {
      if (i < 24 && p.z < -200 && p.z > -1160 && Math.abs(p.x) < 1000) entered.add(i);
      return [p.x, p.z, p.fx, p.fz, (f.ward.includes(i) ? 1 : 0) + (f.dim.includes(i) ? 2 : 0)];
    });
    return {
      positions: points,
      events: f.signal.map((e) => [e.kind, e.who, e.other]),
      entered: entered.size,
      score: f.score,
      present: f.present,
      winner: f.outcome,
      orders: f.orders.map((s) => s.split(',')[0]),
    };
  });
}

// Show only the moving team in the large exercise. The other team was
// counted throughout, but only had its individual positions logged at spawn.
function passageTracks(evidence: string, path?: string, alternative?: 'front' | 'refresh') {
  if (!path) return [];
  const [, ...rows] = readLines<PassageResult>(join(evidence, (alternative ?? 'passage') + '.ndjson'));
  const base = alternative ? join(path, alternative) : path;
  return rows
    .filter((r) => r.repeat === 1 && r.ok)
    .map((row) => {
      if (!row.ok) throw Error('No valid record');
      const raw = readMotion(base, row);
      validateMotion(row, raw);
      const stride = row.count * 2;
      const delta = Buffer.alloc(stride * (duration + 1));
      // Skip the stationary half of the initial frame.
      raw.copy(delta, 0, 0, stride);
      for (let t = 1; t <= duration; t++) {
        const offset = t * stride;
        const prev = t === 1 ? 0 : offset;
        for (let i = 0; i < stride; i += 2)
          delta.writeInt16LE(raw.readInt16LE(offset + stride + i) - raw.readInt16LE(prev + i), offset + i);
      }
      return {
        agents: row.count / 2,
        face: row.face,
        engine: alternative ?? row.engine,
        samples: row.motion.timeline,
        poses: gzipSync(delta, { level: 9 }).toString('base64'),
      };
    });
}

export function buildPage(
  findings: Findings,
  decision: Decision,
  evidence: string,
  observer: string,
  pictures?: string,
  queueDir?: string,
) {
  const [, ...release] = readLines<ReleaseResult>(join(evidence, 'release.ndjson'));
  const starts = inspectStarts(release, findings.release.primary.intact.n);
  const frames = Object.fromEntries(
    Object.entries(exampleFrames(evidence)).map(([k, frames]) => [k, compact(frames)]),
  );
  const shots = pictures
    ? ['overview', 'gate', 'court'].map(
        (n) => 'data:image/png;base64,' + readFileSync(join(pictures, n + '.png')).toString('base64'),
      )
    : [];
  const data = {
    ...findings,
    decision,
    starts,
    tracks: tracks(evidence, observer),
    frames,
    passages: [
      ...passageTracks(evidence, queueDir),
      ...passageTracks(evidence, queueDir, 'front'),
      ...passageTracks(evidence, queueDir, 'refresh'),
    ],
    segments: walls,
    shots,
    firstSeed: firstCourtSeed,
    version,
    walls: arena(recipe()).walls,
  };
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  return read('template.html')
    .replace('/* embedded styles */', () => read('style.css'))
    .replace('/* embedded data */', () => json)
    .replace('/* embedded viewer */', () => read('viewer.js'));
}
