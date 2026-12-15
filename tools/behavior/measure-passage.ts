import { createHash } from 'node:crypto';
import {
  passageLayout,
  duration,
  delta,
  gateAt,
  secondAt,
  passageSizes,
  type PassageFrame,
  type Face,
} from './passage.js';
import { digest, type Point } from './parade.js';
import type { Runtime } from './court-design.js';

export function measurePassage(count: number, face: Face, frames: Iterable<PassageFrame>) {
  const plan = passageLayout(count, face);
  const state = createHash('sha256'),
    movers = count / 2;
  const entered = new Set<number>(),
    detours = new Set<number>(),
    returned = new Set<number>(),
    stalled = new Set<number>();
  const stationary = new Uint16Array(movers);
  const bins = new Uint16Array(80 * 80);
  const timeline: number[][] = [];
  const groups = plan.groups.filter((g) => g.side === 0);
  const radius = ((Math.hypot(plan.columns, plan.rows) * plan.pitch) / 2 + 180) ** 2;
  let prev: Point[] = [],
    index = 0,
    violations = 0,
    boundary = 0,
    peak = 0,
    split = 0,
    farPeak = 0;
  let idle: number | null = null;
  for (const { seconds: t, positions: p, idleDecision } of frames) {
    if (idleDecision !== undefined) idle = idleDecision;
    if (t !== index++ || p.length !== (t ? movers : count)) throw Error('Missing movement records');
    if (!t && digest(p) !== digest(plan.points)) throw Error('Mismatched setup');
    state.update(JSON.stringify(p));
    bins.fill(0);
    let inside = 0,
      three = 0,
      ten = 0,
      spread = 0,
      maxCell = 0,
      far = 0;
    for (const g of groups) {
      let cx = 0,
        cz = 0;
      for (let i = g.start; i < g.start + g.count; i++) {
        const [x, z] = p[i];
        if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) || Math.max(Math.abs(x), Math.abs(z)) > 3840)
          throw Error('Bad position');
        cx += x;
        cz += z;
        if (Math.max(Math.abs(x), Math.abs(z)) > 3700) boundary++;
        const bin = Math.floor(x / 100 + 40) + Math.floor(z / 100 + 40) * 80;
        maxCell = Math.max(maxCell, ++bins[bin]);
        const [a, b] = plan.points[i];
        const d2 = (x - a) ** 2 + (z - b + delta) ** 2;
        if (d2 <= 30 ** 2) three++;
        if (d2 <= 100 ** 2) ten++;
        const interior = Math.abs(x) < 2660 && z < -200 && z > -2620;
        if (interior) {
          entered.add(i);
          inside++;
        }
        if (entered.has(i) && z > -160) returned.add(i);
        if (!t) continue;
        const [x0, z0] = prev[i];
        if (z0 < -180 !== z < -180) {
          const xc = x0 + ((x - x0) * (-180 - z0)) / (z - z0);
          const right = t <= secondAt ? 300 : 880;
          // The front is a finite segment. Visiting a point around a corner
          // can cross its extended line while staying outside the enclosure.
          if (Math.abs(xc) > 2660.5) detours.add(i);
          else if (
            face === 'sealed' ||
            (face === 'timed' && (t <= gateAt || xc < -300.5 || xc > right + 0.5))
          )
            violations++;
        }
        if (z0 < -2620 !== z < -2620) {
          const xc = x0 + ((x - x0) * (-2620 - z0)) / (z - z0);
          if (Math.abs(xc) <= 2660.5) violations++;
        }
        for (const side of [-2660, 2660])
          if (x0 < side !== x < side) {
            const zc = z0 + ((z - z0) * (side - x0)) / (x - x0);
            if (zc >= -2620.5 && zc <= -179.5) violations++;
          }
        if (t > gateAt && !interior && (x - x0) ** 2 + (z - z0) ** 2 < 100) {
          if (++stationary[i] >= 15) stalled.add(i);
        } else stationary[i] = 0;
      }
      cx /= g.count;
      cz /= g.count;
      let loose = 0;
      for (let i = g.start; i < g.start + g.count; i++)
        if ((p[i][0] - cx) ** 2 + (p[i][1] - cz) ** 2 > radius) loose++;
      if (loose > g.count * 0.1) spread++;
      far += loose;
    }
    split += spread;
    farPeak = Math.max(farPeak, far);
    peak = Math.max(peak, maxCell);
    timeline.push([inside, entered.size, three, ten, spread, maxCell]);
    prev = p;
  }
  if (index !== duration + 1) throw Error('Missing final observation');
  const [inside, , three, ten] = timeline[duration];
  return {
    initial: digest(plan.points),
    hash: state.digest('hex'),
    idle,
    count,
    movers,
    face,
    entered: entered.size,
    returned: returned.size,
    detours: detours.size,
    inside,
    three,
    ten,
    stalls: stalled.size,
    boundary,
    violations,
    peak,
    farPeak,
    split,
    groupSamples: index * groups.length,
    timeline,
  };
}
export function passageDesign(repeats = 2) {
  const plan: { engine: Runtime; count: number; face: Face; repeat: number }[] = [];
  for (let repeat = 1; repeat <= repeats; repeat++)
    for (const count of passageSizes) {
      for (const face of ['open', 'timed', 'sealed'] as const) {
        if (face === 'sealed' && count !== 400) continue;
        for (const engine of ['battlelab', 'recoil'] as const) plan.push({ count, engine, face, repeat });
      }
    }
  return plan;
}
export type PassageResult = ReturnType<typeof passageDesign>[number] &
  (
    | {
        ok: true;
        motion: ReturnType<typeof measurePassage>;
        atlas: boolean;
        refresh?: { sent: number; prefix: string };
      }
    | { ok: false; error: string }
  );
