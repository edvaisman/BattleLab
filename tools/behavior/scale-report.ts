import { deflateSync, inflateSync } from 'node:zlib';
import { counts, digest, evaluate, layout, type Point, type Translation } from './parade.js';
import { median } from './statistics.js';
import type { Runtime } from './court-design.js';

export type Pass = { engine: Runtime; count: number; repeat: number };
export function scaleDesign(selected = counts, repeat = 3) {
  const jobs: Pass[] = [];
  for (let r = 1; r <= repeat; r++)
    for (const [index, count] of selected.entries()) {
      const order: Runtime[] = ['battlelab', 'recoil'];
      if ((r + index) % 2 === 0) order.reverse();
      for (const engine of order) jobs.push({ engine, count, repeat: r });
    }
  return jobs;
}
export type MotionRow = Pass &
  ({ ok: true; result: Translation; endpoints: string; atlas: boolean } | { ok: false; error: string });

// The goal is shared, so store endpoint residuals at 0.1-unit resolution.
export function compressPoints(count: number, final: Point[]) {
  const { points } = layout(count);
  if (final.length !== count) throw Error('Missing endpoints');
  const bytes = Buffer.alloc(count * 4);
  final.forEach(([x, z], i) => {
    bytes.writeInt16LE(x - points[i][0], 4 * i);
    bytes.writeInt16LE(z + 320 - points[i][1], 4 * i + 2);
  });
  return deflateSync(bytes, { level: 9 }).toString('base64');
}
export function decompressPoints(count: number, encoded: string): Point[] {
  const { points } = layout(count);
  const data = inflateSync(Buffer.from(encoded, 'base64'), { maxOutputLength: 4 * count });
  if (data.length !== 4 * count) throw Error('Truncated endpoint data');
  return points.map(([x, z], i) => [x + data.readInt16LE(4 * i), z - 320 + data.readInt16LE(4 * i + 2)]);
}

export function scaleReport(rows: MotionRow[], selected = counts, repeats = 3) {
  const jobs = scaleDesign(selected, repeats);
  if (rows.length !== jobs.length) throw Error('Unexpected translation count');
  for (const [i, job] of jobs.entries()) {
    const row = rows[i];
    if (row.engine !== job.engine || row.count !== job.count || row.repeat !== job.repeat)
      throw Error('Wrong translation design');
    if (!row.ok) {
      if (!row.error) throw Error('Failure lacks an explanation');
      continue;
    }
    const trial = evaluate(row.count, {
      initial: layout(row.count).points,
      final: decompressPoints(row.count, row.endpoints),
      ms: row.result.ms,
    });
    if (digest(row.result) !== digest(trial)) throw Error('Changed endpoints or data');
  }
  return selected.map((count) => {
    function summary(engine: Runtime) {
      const group = rows.filter((r) => r.count === count && r.engine === engine);
      const completed = group.flatMap((r) => (r.ok ? [r.result] : []));
      const ms = median(completed.map((r) => r.ms));
      return {
        completed: completed.length,
        failed: group.flatMap((r) => (r.ok ? [] : [r.error])),
        secondsRatio: ms === null ? null : 12000 / ms,
        elapsedMs: ms,
        allSame: completed.length === repeats && new Set(completed.map((r) => r.final)).size === 1,
        withinOne: median(completed.map((r) => r.withinOne)),
        withinThree: median(completed.map((r) => r.withinThree)),
        stationary: median(completed.map((r) => r.stationary)),
        p95: median(completed.map((r) => r.p95)),
        progress: median(completed.map((r) => r.forward)),
        initial: completed[0]?.initial ?? null,
      };
    }
    return { count, battlelab: summary('battlelab'), recoil: summary('recoil') };
  });
}
