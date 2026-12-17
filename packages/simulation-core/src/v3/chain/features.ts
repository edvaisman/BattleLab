import type { Observation } from '../neural/network.js';
import { distance2 } from '../numeric.js';
import { free, postFor, ranged } from './board.js';
import type { Proposal } from './review.js';
import {
  directives,
  methods,
  tactics,
  type Board,
  type Directive,
  type Formation,
  type Method,
} from './types.js';

export const GROUP = 40,
  PLAN = 56,
  CONTEXT = 32;
const roles = ['block', 'cohort', 'guard', 'relay', 'warden', 'outrider', 'team', 'support'] as const;
const drills = ['close', 'flexible', 'patient', 'bold', 'pairs', 'variable', 'follow'] as const;
const cap = (x: number) => Math.max(-1, Math.min(x, 1));
const bit = (x: unknown) => (x ? 1 : 0);
function row(n: number, values: number[]) {
  if (values.length !== n || !values.every(Number.isFinite))
    throw Error('Invalid command features, expected ' + n + ' got ' + values.length);
  return values.map(cap);
}
interface Change {
  u: Formation;
  post: number;
  x: number;
  z: number;
  method?: Method;
  linked: boolean;
}

/** Friendly formations, public scores, a dated sighting and delivered
 * dispatches. The local actor pools only its members, including arrivals.
 * Unit IDs are joins within this decision, never network inputs. Neither
 * network receives a scripted score or the opponent's decisions. */
export function observe(
  b: Board,
  slot: number,
  duty: Directive,
  units: Formation[],
  options: Proposal[],
): Observation {
  const { v } = b;
  if (v.vision !== 'fair-reports' || !units.length || !options.length)
    throw Error('Invalid council observation');
  const n = Math.max(1, v.own.initial),
    count = units.length,
    zones = Math.max(v.zones.length, 1);
  const target = Math.max(1, v.requiredTicks),
    c = v.contest;
  const byId = new Map(units.map((u) => [u.index, u]));
  const reports = v.dispatches.filter((d) => byId.has(d.source));
  const sight = v.groups.find((g) => g.relation === 'other');
  const local = slot >= 0 ? v.zones[postFor(b, slot)] : undefined;
  const context = row(CONTEXT, [
    ...directives.map((d) => bit(d === duty)),
    bit(c),
    bit(b.multiple),
    bit(v.kind === 'deathmatch'),
    bit(v.kind === 'occupation'),
    bit(v.tick === 20),
    v.tick / Math.max(1, v.tick + v.remaining),
    v.remaining / 6000,
    (c?.arrivalWindow ?? 0) / 3000,
    (c?.own ?? 0) / target,
    (c?.other ?? 0) / target,
    v.own.claims / zones,
    v.other.claims / zones,
    v.own.present / n,
    v.own.inside / n,
    v.heldTicks / target,
    bit(v.leader === 'own'),
    bit(v.leader === 'other'),
    units.filter((u) => u.heldBack).length / count,
    count / 12,
    reports.length / 3,
    bit(sight),
    (sight?.people ?? 0) / n,
    bit(local?.leader === 'own'),
    bit(local?.leader === 'other'),
    ((local?.own ?? 0) * zones) / n,
  ]);
  const groups = units.map((u) => {
    const z = v.zones[u.post],
      size = Math.max(1, u.initial);
    return row(GROUP, [
      ...roles.map((r) => bit(u.role === r)),
      ...drills.map((d) => bit(u.drill === d)),
      bit(u.shield),
      bit(u.mounted),
      u.reach / 60,
      u.supplies,
      u.pace / 10,
      u.people / size,
      (u.people * zones) / n,
      u.inside / size,
      u.cohesion,
      u.energy,
      u.stress,
      bit(u.heldBack),
      bit(free(u)),
      bit(u.locked),
      bit(u.retreating),
      bit(u.stalled),
      bit(u.traffic),
      bit(u.partner),
      bit(u.previous >= 0 && slot >= 0 && slot !== u.previous),
      distance2(u.x - u.goal.x, u.z - u.goal.z) / 180,
      (v.tick - u.lastAssigned) / 600,
      bit(z?.leader === 'own'),
      bit(z?.leader === 'other'),
      bit(reports.some((r) => r.source === u.index)),
      sight ? distance2(sight.x - u.x, sight.z - u.z) / 150 : 0,
    ]);
  });
  const plans = options.map((p) => {
    const army = 'transfers' in p;
    const focus = army ? p.focus : slot;
    const zone = focus < 0 ? undefined : v.zones[postFor(b, focus)];
    const addressed = units.filter(
      (u) => !u.heldBack && u.available && (focus < 0 || u.sector === focus || slot >= 0),
    );
    const feed = reports.filter((r) => focus < 0 || addressed.some((u) => u.index === r.source));
    const changes: Change[] = army
      ? p.transfers.map((t) => {
          const u = byId.get(t.unit)!,
            post = postFor(b, t.to),
            z = v.zones[post];
          return { u, post, x: z?.x ?? u.goal.x, z: z?.z ?? u.goal.z, linked: false };
        })
      : p.orders.map((o) => ({
          u: byId.get(o.groupIndex)!,
          post: o.post,
          x: o.x,
          z: o.z,
          method: o.method,
          linked: o.partner >= 0,
        }));
    const avg = (f: (ch: Change) => number) =>
      changes.reduce((a, ch) => a + f(ch), 0) / Math.max(1, changes.length);
    const total = addressed.reduce((a, u) => a + u.people, 0);
    return row(PLAN, [
      ...directives.map((d) => bit(army && p.id === d)),
      ...tactics.map((t) => bit(!army && p.id === t)),
      ...methods.map((m) => avg((ch) => bit(ch.method === m))),
      bit(focus < 0),
      bit(zone?.leader === 'own'),
      bit(zone?.leader === 'other'),
      ((zone?.own ?? 0) * zones) / n,
      ((zone?.other ?? 0) * zones) / n,
      addressed.length / count,
      (total * (focus >= 0 ? b.sectors : 1)) / n / 2,
      addressed.reduce((s, u) => s + u.energy, 0) / Math.max(1, addressed.length),
      bit(feed.length),
      bit(feed.some((r) => r.cause === 'pressure')),
      bit(feed.some((r) => r.cause === 'losses')),
      bit(feed.some((r) => r.cause === 'blocked')),
      bit(addressed.some((u) => u.stalled)),
      changes.length / count,
      changes.length / 4,
      avg(({ u }) => bit(u.heldBack)),
      avg(({ u }) => u.energy),
      avg(({ u }) => u.stress),
      avg(({ u }) => u.people / Math.max(1, u.initial)),
      avg(({ u }) => u.inside / Math.max(1, u.initial)),
      avg(({ u }) => bit(u.shield)),
      avg(({ u }) => bit(u.mounted)),
      avg(({ u }) => bit(ranged(u))),
      avg(({ u }) => u.supplies),
      avg(({ linked }) => bit(linked)),
      avg(({ u, post }) => bit(u.post !== post)),
      avg(({ u }) => bit(v.zones[u.post]?.leader === 'own')),
      avg(({ u, x, z }) => distance2(u.x - x, u.z - z) / 180),
      avg(({ u, x, z }) => distance2(u.goal.x - x, u.goal.z - z) / 120),
      avg(({ u, z }) => (zone ? (Math.sign(u.homeZ - zone.z) * (z - zone.z)) / Math.max(1, zone.radius) : 0)),
      avg(({ x }) => (zone ? Math.abs(x - zone.x) / Math.max(1, zone.radius) : 0)),
      avg(
        ({ u, x, z }) =>
          (distance2(u.x - x, u.z - z) * 20) / Math.max(1, u.pace * (c?.arrivalWindow ?? v.remaining)),
      ),
    ]);
  });
  return { context, groups, plans };
}
