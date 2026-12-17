import type { CandidatePlan } from '../armyGeneral.js';
import type { GeneralView } from '../generalView.js';
import { distance2 } from '../numeric.js';
import type { Observation } from './network.js';

type Own = Extract<GeneralView['groups'][number], { relation: 'own' }>;
const cap = (x: number) => Math.max(-1, Math.min(1, x));
const bit = (v: unknown) => (v ? 1 : 0);

/** Consume only detached fair observations and ordinary legal proposals.
 * Group rows describe each group and its current link to a zone. Plan
 * rows summarize the proposed change of those links, including reports. */
export function features(v: GeneralView, plans: CandidatePlan[], missed: boolean): Observation {
  const own = v.groups.filter((g): g is Own => g.relation === 'own');
  const groupsById = new Map(own.map((g) => [g.index, g]));
  const c = v.contest,
    n = Math.max(1, v.own.initial),
    count = own.length;
  const target = Math.max(1, v.requiredTicks);
  const occupancy = v.zones.map((_, i) =>
    own.reduce((s, g) => s + (g.post === i && !g.heldBack && !g.retreating ? g.people : 0), 0),
  );
  const zones = Math.max(1, v.zones.length);
  const zoneWeight = zones / n;
  const pressure = (i: number) => bit(v.dispatches.some((d) => d.post === i));
  const context = [
    bit(c),
    bit(zones > 1),
    bit(v.kind === 'deathmatch'),
    bit(v.kind === 'occupation'),
    v.tick / Math.max(1, v.tick + v.remaining),
    cap(v.remaining / 6000),
    cap((c?.own ?? 0) / target),
    cap((c?.other ?? 0) / target),
    v.own.claims / zones,
    v.other.claims / zones,
    v.own.present / n,
    v.own.inside / n,
    cap(v.other.present / n),
    own.filter((g) => g.heldBack).length / count,
    cap(count / 20),
    bit(missed),
    cap(v.dispatches.length / 4),
    cap(v.heldTicks / target),
  ];
  const groups = own.map((g) => {
    const z = v.zones[g.post];
    return [
      cap((g.people * count) / n / 2),
      g.people / Math.max(1, g.initial),
      bit(g.heldBack),
      bit(g.locked),
      bit(g.retreating),
      bit(g.stalled),
      bit(g.traffic),
      cap(g.energy),
      cap(g.cohesion),
      cap(g.stock / 50),
      g.inside / Math.max(1, g.initial),
      cap(distance2(g.x - g.goal.x, g.z - g.goal.z) / 200),
      bit(z?.leader === 'own'),
      bit(z?.leader === 'other'),
      pressure(g.post),
      cap((v.tick - g.lastAssigned) / 600),
    ];
  });
  const keep = plans.find((p) => p.id === 'keep')!;
  const rows = plans.map((p) => {
    const r = p.response,
      jobs = p.id === 'keep' ? [] : p.assignments;
    const changes = jobs.map((a) => ({ g: groupsById.get(a.groupIndex)!, post: a.post, x: a.x, z: a.z }));
    if (r) changes.push({ g: groupsById.get(r.source)!, post: r.post, x: r.x, z: r.z });
    const avg = (f: (g: Own, post: number, x: number, z: number) => number) =>
      changes.reduce((sum, a) => sum + f(a.g, a.post, a.x, a.z), 0) / Math.max(1, changes.length);
    return [
      bit(p === keep),
      bit(r),
      bit(p.id === 'reserve-surge'),
      bit(p.id === 'counter-shift'),
      bit(p.id === 'align'),
      bit(p.id === 'concentrate'),
      bit(p.id === 'reinforce'),
      bit(p.id === 'ward'),
      bit(p.id === 'search'),
      bit(p.id === 'respond'),
      cap((p.score - keep.score) / 100),
      cap(p.expectedClaims / zones),
      changes.length / count,
      avg((g) => bit(g.heldBack)),
      avg((g) => cap(g.energy)),
      avg((g) => cap(g.cohesion)),
      avg((g) => bit(g.stalled)),
      avg((g) => g.people / Math.max(1, g.initial)),
      avg((g) => g.inside / Math.max(1, g.initial)),
      avg((g) => bit(g.partner)),
      avg((g, i) => bit(g.post !== i)),
      avg((g) => bit(v.zones[g.post]?.leader === 'own')),
      avg((_, i) => bit(v.zones[i]?.leader === 'own')),
      avg((_, i) => bit(v.zones[i]?.leader === 'other')),
      avg((_, i) => cap((v.zones[i]?.own ?? 0) * zoneWeight)),
      avg((_, i) => cap((v.zones[i]?.other ?? 0) * zoneWeight)),
      avg((_, i) => cap(((occupancy[i] ?? 0) * zoneWeight) / 2)),
      avg((_, i) => pressure(i)),
      avg((g, _, x, z) => cap(distance2(x - g.x, z - g.z) / 200)),
      avg((g, _, x, z) => cap(distance2(x - g.goal.x, z - g.goal.z) / 120)),
      avg((g, i, _, z) => {
        const zone = v.zones[i];
        return zone ? cap((Math.sign(g.z - zone.z) * (z - zone.z)) / zone.radius) : 0;
      }),
      avg((_, i, x) => (v.zones[i] ? cap(Math.abs(x - v.zones[i].x) / v.zones[i].radius) : 0)),
      bit(r?.cause === 'losses'),
      bit(r?.cause === 'pressure'),
      bit(r?.cause === 'blocked'),
      r ? cap((v.tick - r.observed) / 160) : 0,
    ];
  });
  return { context, groups, plans: rows };
}
