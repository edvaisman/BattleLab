import { staffPlans } from './staff.js';
import { active, canTransfer, free, label, postFor } from './board.js';
import type { Board, DirectivePlan, Formation, Transfer } from './types.js';
import { distance2 } from '../numeric.js';

function move(u: Formation, to: number): Transfer {
  // A recovered group can return to reserve between army reviews. Record
  // that fact instead of inferring continuous ownership from two rosters.
  const reserve = u.heldBack && u.assignment === 'reserve' && u.lastAssigned > 0;
  return {
    unit: u.index,
    from: u.heldBack ? -1 : u.previous === -2 ? -2 : u.sector,
    ...(reserve && { reserveSince: u.lastAssigned }),
    to,
  };
}

/** Issue a mission and a budget of whole units. No individual destinations
 * or tactical methods are available to the General. Only the recipient
 * commander writes orders for the resulting roster. */
export function directivesFor(b: Board) {
  if (b.profile && b.v.kind !== 'deathmatch') return staffPlans(b, move);
  const { v, units, sectors } = b;
  const plans: DirectivePlan[] = [
    { id: 'continue', goal: 'Maintain current responsibilities', focus: -1, transfers: [], score: 0 },
  ];
  if (!b.movable || (v.contest && v.contest.arrivalWindow <= 0)) return plans;
  const field = units.filter(active);
  const reserve = units.filter((u) => u.heldBack && canTransfer(u));
  const sight = v.groups.find((g) => g.relation === 'other');
  const opening = v.tick === 20;
  const lost = v.own.present < v.own.initial * 0.9;
  const time = v.contest?.arrivalWindow ?? v.remaining;
  const search = v.kind === 'deathmatch';
  if (search && !sight && v.tick < 400) return plans;
  if (reserve.length) {
    plans.push({
      id: 'deploy',
      goal: 'Commit reserves to their sectors',
      focus: -1,
      transfers: reserve.map((u) => move(u, u.sector)),
      score: v.contest ? 90 : lost || sight || time < 900 ? 45 : 8,
    });
  }
  if (!field.length) return plans;
  if (search) {
    if (sight || v.tick % 600 === 20)
      plans.push({
        id: 'search',
        goal: sight ? 'Investigate the last sighting' : 'Search fresh lanes',
        focus: -1,
        transfers: [],
        score: 40,
      });
    return plans;
  }
  const fronts = Array.from({ length: sectors }, (_, slot) => field.filter((u) => u.sector === slot));
  const people = field.reduce((n, g) => n + g.people, 0);
  for (const [slot, local] of fronts.entries()) {
    const post = postFor(b, slot),
      z = v.zones[post];
    if (!z) continue;
    const reports = v.dispatches.filter((d) => units.some((u) => u.index === d.source && u.sector === slot));
    const report = reports.sort((a, b) => b.observed - a.observed)[0];
    const weight = local.reduce((n, g) => n + g.people, 0);
    const short = weight < (people / sectors) * 0.72;
    const lostGround = z.leader === 'other';
    const need = !!report || short || lostGround || local.some((u) => u.stalled || u.energy < 0.28);
    const enRoute = local.some(
      (u) =>
        u.lastAssigned > 0 &&
        !u.inside &&
        !u.stalled &&
        v.tick - u.lastAssigned < 800 &&
        distance2(u.x - u.goal.x, u.z - u.goal.z) > z.radius * 0.5,
    );
    const name = label(b, slot);
    const reason = report
      ? report.cause
      : short
        ? 'thin roster'
        : lostGround
          ? 'opposing claim'
          : 'delayed arrival';
    const open = local.filter((u) => free(u) && (opening || v.tick - u.lastAssigned >= 400));
    if (open.length && (opening || need || v.tick % 500 === 20)) {
      plans.push({
        id: 'press',
        goal: 'Advance · ' + name,
        focus: slot,
        transfers: [],
        score: lostGround ? 18 : -6,
        ...(report && { report }),
      });
      plans.push({
        id: 'protect',
        goal: 'Protect · ' + name,
        focus: slot,
        transfers: [],
        score: report ? 20 : -8,
        ...(report && { report }),
      });
    }
    // A thinning force, public claim or arrived message can change the
    // command boundary. Avoid retasking a unit in an active commitment.
    if (
      (!need && !opening) ||
      (b.multiple && enRoute && !report) ||
      (!b.multiple && opening && !reserve.length)
    )
      continue;
    const x = z.x + (b.multiple ? 0 : z.radius * ((slot + 0.5) / sectors - 0.5));
    const dist = (u: Formation) => distance2(u.x - x, u.z - z.z);
    const candidates = units
      .filter((u) => {
        if (!canTransfer(u)) return false;
        if (v.contest && dist(u) - z.radius > (u.pace * time) / 20) return false;
        if (u.heldBack) return true;
        if (u.sector === slot || opening || v.tick - u.lastAssigned < 600 || u.stalled || u.stress > 0.16)
          return false;
        const old = fronts[u.sector];
        if (old.length <= 1 || old.some((a) => a.index !== u.index && a.partner === u.id)) return false;
        if (!b.multiple) return short || !!report;
        const from = v.zones[u.post];
        if (!u.inside && distance2(u.x - from.x, u.z - from.z) > from.radius + 8) return false;
        if (from.leader === 'other' || v.dispatches.some((r) => r.post === u.post)) return false;
        const spare = from.own - u.inside;
        return !u.inside || spare >= Math.max(1, v.contest?.minimum ?? u.inside);
      })
      .sort((a, c) => Number(c.heldBack) - Number(a.heldBack) || dist(a) - dist(c) || a.index - c.index);
    const best = candidates[0];
    if (!best) continue;
    if (!(reserve.length === 1 && best.heldBack && best.sector === slot)) {
      plans.push({
        id: 'reinforce',
        goal: 'Reinforce ' + name + ' · ' + (opening ? 'initial deployment' : reason),
        focus: slot,
        transfers: [move(best, slot)],
        score: opening ? 2 : report ? 58 : short ? 42 : 24,
        ...(report && { report }),
      });
    }
    // Combine independently detached units. Preserve coverage even if the
    // suggested donors both came from the same command.
    const second = candidates.slice(1).find((u) => u.heldBack || best.heldBack || u.sector !== best.sector);
    if (second && (short || lostGround || report)) {
      plans.push({
        id: 'regroup',
        goal: 'Rebuild ' + name + ' · ' + reason,
        focus: slot,
        transfers: [move(best, slot), move(second, slot)],
        score: short && lostGround ? 62 : 12,
        ...(report && { report }),
      });
    }
  }
  return plans;
}
