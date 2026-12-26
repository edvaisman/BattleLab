import { blockAt } from '@battlelab/terrain';
import type { PlannedAssignment } from '../armyGeneral.js';
import { distance2 } from '../numeric.js';
import { arrivalWindow, free, label, postFor, ranged } from './board.js';
import { FIELD_ASSIGNMENT_TICKS, usesLocalRelief } from '@battlelab/scenario-schema';
import type { Board, Directive, Formation, Method, Tactic, TacticPlan } from './types.js';

const line = (u: Formation) => !u.mounted && !ranged(u);
const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x));

/** Produce actual orders for this command only. A new arrival needs a
 * destination even if its commander keeps all existing orders in place.
 * Local alternatives preserve the same incoming units and assigned sector. */
export function tacticsFor(
  b: Board,
  slot: number,
  duty: Directive,
  members: Formation[],
  incoming: ReadonlySet<number>,
) {
  const { v } = b,
    post = postFor(b, slot),
    zone = v.zones[post],
    name = label(b, slot),
    profileRules = !!b.profile;
  const updates = members.filter((u) => incoming.has(u.index));
  const required = updates.map((u) => u.index);
  const isNew = (u: Formation) => incoming.has(u.index);
  const side = (u: Formation) => Math.sign(u.homeZ - (zone?.z ?? 0)) || Math.sign(u.z) || 1;
  const offset = (u: Formation) => {
    if (!b.rotated) return ((members.indexOf(u) + 0.5) / members.length - 0.5) * 2;
    // Average tied home positions. Signed rank reverses with the roster.
    let rank = 0;
    for (const p of members) {
      const dx = u.homeX - p.homeX;
      if (Math.abs(dx) >= 1e-6) rank += Math.sign(dx);
    }
    return rank / members.length;
  };
  const mate = (u: Formation) =>
    members
      .filter((p) => p !== u && line(p) && !p.protected && (!profileRules || !p.committed))
      .sort(
        (p, q) => distance2(u.x - p.x, u.z - p.z) - distance2(u.x - q.x, u.z - q.z) || p.index - q.index,
      )[0];
  const planned: TacticPlan[] = [];
  function order(
    u: Formation,
    x: number,
    z: number,
    reason: string,
    method?: Method,
    partner?: Formation,
    task: PlannedAssignment['task'] = 'secure',
  ): PlannedAssignment {
    const { width, depth, streets } = v.board;
    x = clamp(x, width * 0.5 - 2);
    z = clamp(z, depth * 0.5 - 2);
    if (blockAt(streets, x, z, 1)) {
      // Project to one of the public open streets. Never reroute by querying
      // a live grid containing enemy positions.
      const points = zone
        ? [
            [x, zone.z],
            [zone.x, z],
            [zone.x, zone.z],
          ]
        : [
            [0, z],
            [x, 0],
            [0, 0],
          ];
      const open = points.find(([a, c]) => !blockAt(streets, a, c, 1));
      if (open) [x, z] = open;
    }
    return {
      groupIndex: u.index,
      groupId: u.id,
      task,
      partner: partner?.index ?? -1,
      post,
      x,
      z,
      releaseReserve: u.heldBack,
      reason: name + ' · ' + reason,
      ...(method && { method }),
    };
  }
  function changed(o: PlannedAssignment) {
    const u = members.find((f) => f.index === o.groupIndex)!;
    return (
      isNew(u) ||
      o.releaseReserve ||
      o.post !== u.post ||
      o.task !== u.assignment ||
      o.method !== u.method ||
      (members.find((f) => f.index === o.partner)?.id ?? null) !== u.partner ||
      distance2(o.x - u.goal.x, o.z - u.goal.z) > 0.1
    );
  }
  const base = updates.map((u) => {
    const same = u.heldBack && u.sector === slot;
    const x = same ? u.goal.x : (zone?.x ?? 0) + offset(u) * Math.min(10, (zone?.radius ?? 25) * 0.5);
    const z = same ? u.goal.z : (zone?.z ?? u.goal.z);
    const partner = mate(u);
    const task = ranged(u) && u.stock ? 'support' : u.mounted ? 'wing' : 'secure';
    const initialMethod: Method | undefined = !profileRules
      ? undefined
      : ranged(u) && u.stock
        ? 'cover'
        : u.mounted && u.role === 'outrider' && u.stock
          ? 'screen'
          : u.mounted && u.role === 'outrider'
            ? 'anchor'
            : u.mounted && u.role === 'warden'
              ? duty === 'protect'
                ? 'anchor'
                : 'sweep'
              : u.shield && duty === 'protect'
                ? 'brace'
                : 'push';
    return order(
      u,
      x,
      z,
      same ? 'Commit to the assigned ground' : 'Join this command',
      initialMethod,
      task !== 'secure' ? partner : members.find((p) => p.id === u.partner),
      task,
    );
  });
  const seen = new Set<string>();
  function offer(id: Tactic, goal: string, score: number, proposed: PlannedAssignment[]) {
    const byId = new Map(base.map((o) => [o.groupIndex, o]));
    for (const job of proposed) byId.set(job.groupIndex, job);
    const orders = [...byId.values()].filter(changed);
    if (required.some((i) => !orders.some((o) => o.groupIndex === i))) return;
    if (planned.length && !orders.length) return;
    if (orders.some((o) => blockAt(v.board.streets, o.x, o.z, 1))) return;
    const key = orders.map((o) => [o.groupIndex, o.task, o.partner, o.x, o.z, o.method].join('/')).join('|');
    if (seen.has(key)) return;
    seen.add(key);
    planned.push({ id, goal, score, orders });
  }
  offer(
    updates.length ? 'deploy' : 'continue',
    updates.length ? 'Put reinforcements in place' : 'Continue current orders',
    updates.length ? 12 : 0,
    [],
  );
  const initial = v.tick === 20;
  const now = members.filter((u) => free(u) && (isNew(u) || initial || v.tick - u.lastAssigned >= FIELD_ASSIGNMENT_TICKS));
  if (!now.length || !b.movable || (v.contest && v.contest.arrivalWindow <= 0)) return planned;
  if (v.kind === 'deathmatch') {
    const sight = v.groups.find((g) => g.relation === 'other');
    const ready = now.filter(
      (u) => u.stalled || distance2(u.goal.x - u.x, u.goal.z - u.z) < 10 || !!sight || duty === 'search',
    );
    if (ready.length)
      offer(
        'search',
        'Sweep the next lane',
        25,
        ready.map((u) => {
          const sign = (Math.floor(v.tick / 600) + slot) % 2 ? 1 : -1;
          return order(
            u,
            sight?.x ?? sign * v.board.width * 0.24,
            sight?.z ?? -side(u) * sign * v.board.depth * 0.23,
            'Check the reported lane',
          );
        }),
      );
    return planned;
  }
  if (!zone) return planned;
  const trouble = v.dispatches.some((d) => members.some((u) => u.index === d.source));
  const fatigued = now
    .filter((u) => line(u) && !isNew(u) && (u.energy < 0.38 || u.stress > 0.24 || u.people < u.initial * 0.6))
    .sort((a, c) => a.energy - c.energy)[0];
  const fresh = now
    .filter(
      (u) => line(u) && u !== fatigued && u.energy > 0.56 && u.stress < 0.12 && u.people > u.initial * 0.65,
    )
    .sort((a, c) => Number(isNew(c)) - Number(isNew(a)) || c.energy - a.energy)[0];
  const reliefTimeOk =
    !profileRules ||
    !fresh ||
    !fatigued ||
    (distance2(fresh.x - fatigued.x, fresh.z - fatigued.z) / Math.max(1, fresh.pace)) * 20 <
      arrivalWindow(b) * 0.75;
  if (
    fresh &&
    fatigued &&
    reliefTimeOk &&
    v.kind !== 'occupation' &&
    distance2(fresh.x - fatigued.x, fresh.z - fatigued.z) > 8
  ) {
    const localRelief = profileRules && usesLocalRelief(b.fieldRevision);
    const dir = side(fatigued);
    const bound = (val: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, val));
    const rx = fatigued.x;
    const rz = localRelief
      ? bound(
          fatigued.z + dir * Math.min(7, Math.max(4, zone.radius * 0.08)),
          zone.z - zone.radius * 0.88,
          zone.z + zone.radius * 0.88,
        )
      : fatigued.z;
    const fx = localRelief
      ? bound(fatigued.x * 0.85 + zone.x * 0.15, zone.x - zone.radius * 0.82, zone.x + zone.radius * 0.82)
      : zone.x;
    const fz = localRelief
      ? bound(
          fatigued.z + dir * Math.min(18, Math.max(12, zone.radius * 0.25)),
          zone.z - zone.radius * 0.85,
          zone.z + zone.radius * 0.85,
        )
      : zone.z + dir * zone.radius * 0.72;
    offer('rotate', 'Cover a tired unit until its replacement arrives', trouble ? 34 : 10, [
      order(fresh, rx, rz, 'Relieve the front', undefined, fatigued, 'relieve'),
      order(fatigued, fx, fz, 'Rebuild after the handover', 'rest', fresh, 'rally'),
    ]);
  }
  // Retain commitments between changes in mission, readiness or local
  // reports. The same movement leg is never restarted as a fresh order.
  const idleOutside =
    profileRules &&
    now.some((u) => !u.heldBack && !u.inside && distance2(u.x - u.goal.x, u.z - u.goal.z) < 6);
  if (duty === 'continue' && !trouble && !initial && !now.some((u) => u.stalled) && !idleOutside)
    return planned;
  const sideSign = b.symmetricExecution && v.side === 1 ? -1 : 1;
  const teams = now
    .filter(
      (u) =>
        u.role === 'team' &&
        u.drill === 'pairs' &&
        !u.shield &&
        u.stock &&
        u.people >= 2 &&
        u.energy > 0.22 &&
        u.stress < 0.42,
    )
    .sort((p, q) => sideSign * (p.x - q.x) || p.index - q.index);
  const radius = zone.radius;
  const mid = b.multiple ? 0 : sideSign * ((slot + 0.5) / b.sectors - 0.5) * 1.36;
  const width = b.multiple ? 1 : 1 / b.sectors;
  function point(u: Formation, span: number, depth: number) {
    const sideOffset = clamp(mid + width * offset(u) * span, 0.86);
    return [zone.x + sideOffset * radius, zone.z + side(u) * depth * radius] as const;
  }
  const focus = now.filter((u) => u.energy > 0.22 && u.stress < 0.42);
  if (!focus.length) return planned;
  function deploy(u: Formation, tactic: 'near' | 'drive' | 'spread' | 'combine'): PlannedAssignment {
    const ally = mate(u);
    const unit = u.role;
    const hold = tactic === 'near' || (duty === 'protect' && tactic !== 'drive');
    const width = tactic === 'spread' ? 0.94 : tactic === 'drive' ? 0.32 : 0.66;
    const depth = tactic === 'drive' ? -0.25 : hold ? 0.5 : 0.08;
    const at = (span: number, d: number) => point(u, span, d);
    if (ranged(u) && u.stock) {
      if (profileRules) {
        const span = tactic === 'spread' ? 0.84 : width;
        const rangedDepth =
          tactic === 'drive'
            ? Math.min(0.56, depth + 0.24)
            : hold
              ? Math.min(0.76, depth + 0.44)
              : Math.min(0.68, depth + 0.36);
        return order(
          u,
          ...at(span, rangedDepth),
          tactic === 'drive' ? 'Press forward in ranged support' : 'Cover from behind the line',
          'cover',
          ally,
          'support',
        );
      }
      return order(
        u,
        ...at(width, Math.min(0.72, depth + 0.38)),
        'Cover from behind the line',
        'cover',
        ally,
        'support',
      );
    }
    if (u.mounted && unit === 'outrider') {
      if (u.stock) {
        if (profileRules) {
          const span = tactic === 'spread' ? 0.94 : hold ? 0.84 : 0.88;
          const screenDepth = hold ? 0.42 : tactic === 'drive' ? -0.04 : tactic === 'spread' ? 0.14 : 0.22;
          return order(
            u,
            ...at(span, screenDepth),
            hold ? 'Screen the defensive flank with mounted fire' : 'Harass the open flank with mounted fire',
            'screen',
            ally,
            'wing',
          );
        }
        return order(u, ...at(0.91, 0.24), 'Screen the edge with mounted fire', 'screen', ally, 'wing');
      }
      if (profileRules)
        return order(u, ...at(0.82, 0.62), 'Stock spent · hold safe flank', 'anchor', ally, 'wing');
    }
    if (u.mounted && unit === 'warden') {
      if (profileRules) {
        if (hold) return order(u, ...at(0.82, 0.52), 'Hold flank for counter-charge', 'anchor', ally, 'wing');
        if ((tactic === 'drive' || tactic === 'combine') && u.energy > 0.42 && u.stress < 0.24)
          return order(
            u,
            ...at(0.78, -0.18),
            'Commit heavy cavalry on the open approach',
            'push',
            ally,
            'wing',
          );
        return order(u, ...at(0.94, -0.08), 'Turn the open edge', 'sweep', ally, 'wing');
      }
      return order(u, ...at(0.94, hold ? 0.54 : -0.12), 'Turn the open edge', 'sweep', ally, 'wing');
    }
    if (u.shield && (tactic === 'combine' || (profileRules && hold)))
      return order(
        u,
        ...at(width, tactic === 'combine' ? -0.06 : 0.42),
        tactic === 'combine' ? 'Shield the approach' : 'Brace shield line on the near edge',
        'brace',
        undefined,
      );
    const paired = teams.indexOf(u);
    if (tactic === 'combine' && paired >= 0 && teams[paired ^ 1])
      return order(
        u,
        ...at(width, offset(u) < 0 ? -0.08 : 0.3),
        'Advance in alternating pairs',
        'paired',
        teams[paired ^ 1],
      );
    if (tactic === 'spread' && !ranged(u))
      return order(u, ...at(width, depth), 'Use the wide approach', 'sweep', ally, 'wing');
    return order(
      u,
      ...at(width, depth),
      hold ? 'Hold the near edge' : 'Advance on the objective',
      hold ? 'anchor' : 'push',
    );
  }
  if (duty !== 'press')
    offer(
      'near',
      'Hold the near edge',
      duty === 'protect' ? 26 : -2,
      focus.map((u) => deploy(u, 'near')),
    );
  if (duty !== 'protect')
    offer(
      'drive',
      'Drive through the center',
      duty === 'press' ? 20 : -4,
      focus.map((u) => deploy(u, 'drive')),
    );
  offer(
    'spread',
    'Use the full frontage',
    now.some((u) => u.stalled) ? 18 : -7,
    focus.map((u) => deploy(u, 'spread')),
  );
  if (focus.some((u) => u.shield || u.mounted || u.stock > 0))
    offer(
      'combine',
      'Coordinate by equipment',
      duty === 'reinforce' || duty === 'regroup' ? 20 : -1,
      focus.map((u) => deploy(u, 'combine')),
    );
  const mobile = focus.filter((u) => u.mounted || u.assignment === 'wing');
  if (mobile.length && mobile.length < focus.length)
    offer(
      'sweep',
      'Move the wing while the center holds',
      7,
      mobile.map((u) => deploy(u, 'spread')),
    );
  if ((duty === 'press' || duty === 'protect') && planned.length > 1 && planned[0].id === 'continue')
    planned.shift();
  return planned;
}
