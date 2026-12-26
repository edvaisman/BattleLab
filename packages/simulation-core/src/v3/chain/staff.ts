import { generalPreferences, SUPPLY_PHASES, supplyPhase } from '@battlelab/scenario-schema';
import { tacticsFor } from './commander.js';
import { distance2 } from '../numeric.js';
import { active, arrivalWindow, canTransfer, free, label, mirroredSlotOrder, postFor } from './board.js';
import type { Board, DirectivePlan, Formation, Transfer } from './types.js';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const strength = (u: Formation) =>
  u.people * (0.38 + 0.3 * u.energy + 0.32 * u.cohesion) * (1 - clamp(u.stress));
const total = (units: Formation[]) => units.reduce((s, u) => s + strength(u), 0);
const fresh = (u: Formation) => free(u) && u.energy > 0.22 && u.stress < 0.42;

const tiredUnit = (u: Formation) => u.stress > 0.24 || u.energy < 0.3 || u.people < u.initial * 0.62;

/** Interrupt a recent move for a change affecting its recipient. A shortage
 * elsewhere is a reason to send support, not to turn a healthy line around.
 * A closing clock favors the direction that can still win or save ground. */
export function breakCommitment(
  to: 'press' | 'protect',
  reversing: Formation[],
  situation: {
    urgent: boolean;
    atRisk: boolean;
    winning: boolean;
    exposed: boolean;
    peril: boolean;
    lossSource?: number;
  },
) {
  const { urgent, atRisk, winning, exposed, peril, lossSource } = situation;
  if (reversing.some((u) => u.stalled)) return true;
  if (to === 'press') return (atRisk && !peril) || (urgent && !winning && !exposed);
  return (
    (urgent && winning) ||
    exposed ||
    reversing.some((u) => u.index === lossSource || u.energy < 0.3 || u.stress > 0.24)
  );
}

/** Public geometry and the moving formation's own condition only.
 * The estimate is for useful ground near the sector, not its center. It
 * deliberately budgets time to turn, form up and unpack after a crossing. */
export function travel(b: Board, u: Formation, slot: number) {
  const zone = b.v.zones[postFor(b, slot)];
  const sideSign = b.symmetricExecution && b.v.side === 1 ? -1 : 1;
  const lateral = b.multiple ? 0 : sideSign * ((slot + 0.5) / b.sectors - 0.5) * 1.36;
  const x = zone.x + lateral * zone.radius,
    z = zone.z;
  const approach = b.multiple ? 0.74 : 0.54;
  const edge = Math.max(0, distance2(u.x - zone.x, u.z - zone.z) - zone.radius);
  let route = distance2(x - u.x, z - u.z);
  const bridges = b.v.board.crossings;
  const across = bridges.some((c) => (u.z - c.z) * (z - c.z) < 0);
  if (across)
    route = Math.min(...bridges.map((c) => distance2(u.x - c.x, u.z - c.z) + distance2(x - c.x, z - c.z)));
  const distance = Math.max(edge, route - approach * zone.radius);
  const speed =
    u.pace * (0.62 + 0.2 * clamp(u.energy) + 0.1 * clamp(u.cohesion)) * (1 - 0.5 * clamp(u.stress));
  const ticks =
    Math.ceil((20 * distance) / Math.max(0.1, speed)) +
    (distance > 1 ? 50 : 0) +
    (across ? 90 : 0) +
    (u.traffic || u.stalled ? 100 : 0);
  return { distance, edge, ticks };
}

/** All profiles see this same legal menu. The weights below rank strategies,
 * never people, combat attributes, reports, or the available action set. */
export function staffPlans(b: Board, transfer: (u: Formation, to: number) => Transfer) {
  const { v, units, sectors } = b;
  const p = generalPreferences[b.profile!];
  const initiative = (p.aggression - 50) / 50;
  const discipline = (p.discipline - 50) / 50;
  const flank = (p.creativity - 50) / 50;
  const preserve = (p.preservation - 50) / 50;
  const plans: DirectivePlan[] = [
    { id: 'continue', focus: -1, transfers: [], goal: 'Keep the current assignments', score: 6 },
  ];
  const horizon = arrivalWindow(b);
  if (!b.movable || horizon <= 0 || !v.zones.length) return plans;
  const field = units.filter(active);
  const local = Array.from({ length: sectors }, (_, i) => field.filter((u) => u.sector === i));
  const held = units.filter((u) => u.heldBack && canTransfer(u));
  const messages = v.dispatches;
  const contact = v.groups.find((g) => g.relation === 'other');
  const observer = b.contact && units.find((u) => u.index === b.contact!.source);
  const sightSector =
    contact &&
    (observer?.sector ??
      local
        .map((team, i) => ({
          i,
          dist: Math.min(...team.map((u) => distance2(u.x - contact.x, u.z - contact.z))),
        }))
        .sort((a, c) => a.dist - c.dist)[0]?.i);
  const opening = v.tick === 20;
  const last = Math.max(0, ...field.map((u) => u.lastAssigned));
  const average = Math.max(1, total(field) / sectors);
  const behind = !!v.contest && v.contest.other > v.contest.own;
  const winning = !!v.contest && v.contest.own > v.contest.other && v.own.claims > v.other.claims;
  const urgent = horizon < 800 || (behind && horizon < 1600);
  const cost = p.reserveCost;
  const eligible = held.filter((u) => travel(b, u, u.sector).ticks + 20 <= horizon);
  if (eligible.length) {
    const lastChance = eligible.some((u) => travel(b, u, u.sector).ticks + 240 > horizon);
    plans.push({
      id: 'deploy',
      focus: -1,
      goal: !field.length
        ? 'Replace the depleted line'
        : lastChance
          ? 'Commit before the approach closes'
          : 'Reinforce the assigned sectors',
      transfers: eligible.map((u) => transfer(u, u.sector)),
      score: !field.length
        ? 150
        : lastChance && !winning
          ? 95
          : urgent && behind
            ? 89
            : 8 - cost + (behind ? 10 : 0),
    });
  }

  for (const slot of mirroredSlotOrder(b)) {
    const team = local[slot],
      zone = v.zones[postFor(b, slot)],
      name = label(b, slot);
    const report = messages
      .filter((d) => units.some((u) => u.index === d.source && u.sector === slot))
      .sort((a, c) => c.observed - a.observed)[0];
    const attention = !!contact && sightSector === slot;
    const engaged = attention && b.contact?.engaged;
    const atRisk = zone.leader === 'other' || (behind && v.own.claims === 0);
    const open = team.filter((u) => fresh(u) && (opening || v.tick - u.lastAssigned >= 400));
    const latest = Math.max(0, ...team.map((u) => u.lastAssigned));
    const supported = team.some(
      (u) =>
        !u.mounted &&
        (u.shield || u.role === 'block' || u.role === 'guard' || u.role === 'team') &&
        u.energy > 0.25,
    );
    const wing = !b.multiple && sectors > 1 && (slot === 0 || slot === sectors - 1);
    const mobile = team.some((u) => u.mounted && fresh(u));
    const accessible = team.some((u) => fresh(u) && travel(b, u, slot).ticks + 80 < horizon);
    const thin = clamp(1 - total(team) / average);
    const tired = team.some(tiredUnit);
    const blocked = team.some((u) => u.stalled);
    const underFire = !!report && ['losses', 'pressure', 'withdrawal', 'partner'].includes(report.cause);
    const exposed = !supported && (attention || underFire);
    const peril = underFire || engaged || exposed;
    const pressure = (attention ? 14 : 0) + (peril ? 16 : 0) + (report ? 8 : 0);
    // Supply values are public. Reward a reachable change of front, and
    // account for the loss of the home connection. Keep every legal choice
    // available to the trained actors, even a speculative depot raid.
    const phase = SUPPLY_PHASES[supplyPhase(v.tick)];
    const anchor = v.supply && slot === 3 + v.side;
    const forward = v.supply && slot < 3;
    const priority = forward && phase.weights[slot] >= 12;
    const change = v.supply && v.tick - phase.from < 100;
    const serious = !!peril || urgent || blocked || atRisk || !!(priority && change);
    const event = serious || !!report || attention || opening;
    // A new sight or loss does not by itself warrant sending the same
    // formation back and forth. Once the line is engaged, reverse its
    // stance only for a material change or after the commitment interval.
    const reversal = (to: 'press' | 'protect') => {
      const opposite = to === 'protect' ? 'press' : 'protect';
      const reversing = open.filter((u) => u.lastDuty === opposite && v.tick - u.lastAssigned < p.commitment);
      const early = reversing.length > 0;
      if (early && b.fieldRevision) {
        const interrupt = breakCommitment(to, reversing, {
          urgent,
          atRisk,
          winning,
          exposed,
          peril: !!peril,
          lossSource: report?.cause === 'losses' ? report.source : undefined,
        });
        return interrupt ? 0 : 100;
      }
      if (!early || urgent || blocked) return 0;
      if (to === 'press') return atRisk && !peril ? 0 : 58;
      return exposed || tired || report?.cause === 'losses' ? 0 : 58;
    };
    const wait = (age: number) => (!opening && !serious && age < p.commitment ? 32 : 0);
    const hold = wait(v.tick - latest);
    const costOfRoute = !accessible ? 24 : blocked ? 13 : 0;
    const route = wing && mobile && accessible && !blocked && !urgent ? 26 * flank : 0;
    const exposure = exposed || tired ? 20 + 10 * preserve : 0;
    const why = report
      ? report.cause
      : attention
        ? 'contact seen at ' + b.contact?.observed + ', received at ' + b.contact?.received
        : atRisk
          ? zone.leader === 'other'
            ? 'opposing claim'
            : 'score deficit'
          : urgent
            ? 'closing window'
            : blocked
              ? 'blocked approach'
              : tired
                ? 'low readiness'
                : opening
                  ? 'initial deployment'
                  : thin > 0.2
                    ? 'thin line'
                    : 'clear approach';
    const offer = (id: DirectivePlan['id'], goal: string, score: number, orders: Transfer[] = []) => {
      const signal = v.supply ? phase.name + ' · ' + phase.weights[slot] / 10 + ' pts/s · ' : '';
      let value = 0;
      if (v.supply) {
        if (orders.length) {
          const eta = Math.max(...orders.map(o => travel(b, units.find(u => u.index === o.unit)!, slot).ticks));
          const target = SUPPLY_PHASES[supplyPhase(v.tick + eta)].weights[slot];
          if (anchor) value = team.length === 0 ? 62 : zone.leader === 'other' ? 25 : -48;
          else if (!forward) value = v.own.claims >= 2 && zone.leader === 'other' ? -16 : -100;
          else value = (target - 12) * 5 + (zone.leader === 'own' ? -16 : 0) - (opening ? 24 : 0);
        } else if (anchor) value = id === 'protect' ? 18 : -30;
        else if (priority && id === (zone.leader === 'own' ? 'protect' : 'press'))
          value = change ? 40 : 13;
      }
      plans.push({
        id,
        focus: slot,
        goal: name + ' · ' + signal + goal + ' · ' + why,
        score: Math.round((score + value) * 100) / 100,
        transfers: orders,
        ...(report && { report }),
      });
    };

    if (open.length) {
      const pressing = open.every((u) => u.method === 'push' || u.lastDuty === 'press');
      const covering = open.every((u) => u.method === 'anchor' || u.lastDuty === 'protect');
      const basis = (event ? 4 : -14) - hold;
      // Valuable ground, a closing window or a poor route can override a stylistic preference.
      const advance =
        basis +
        (opening ? 8 : 0) +
        (wing ? 0 : 6) +
        route +
        initiative * 16 +
        (attention && !peril ? 10 : 0) +
        (atRisk ? 30 : 0) +
        (urgent && !winning ? 26 : 0) +
        (supported ? 4 : 0) -
        exposure -
        costOfRoute -
        reversal('press') -
        (pressing ? 65 : 0) -
        (winning && !atRisk ? 10 : 0);
      const defend =
        basis +
        (opening ? 3 : 0) +
        (wing ? 0 : 4) +
        discipline * 19 +
        preserve * 13 +
        pressure +
        (tired ? 10 : 0) +
        (winning ? 7 : 0) +
        (supported ? 3 : 0) -
        (atRisk || urgent ? 26 : 0) -
        reversal('protect') -
        (covering ? 65 : 0);
      // Only ask for a changed deployment when at least one legal
      // implementation exists. A commander may already be covering the
      // requested ground, or all candidate legs may be committed.
      const feasible = (id: 'press' | 'protect') =>
        tacticsFor(b, slot, id, team, new Set()).some((t) => t.orders.length);
      if (feasible('press'))
        offer('press', route > 10 ? 'Press the reachable flank' : 'Press the objective', advance);
      if (feasible('protect'))
        offer('protect', tired || exposed ? 'Shorten the exposed line' : 'Hold with support', defend);
    }

    // Keep the donor viable, avoid breaking a live pair and require time
    // for a new commitment. These are hard constraints for every profile.
    const arrivals = units
      .filter((u) => {
        if (!canTransfer(u) || u.stalled || u.stress > 0.33) return false;
        if (u.heldBack) return true;
        if (u.sector === slot || opening || v.tick - u.lastAssigned < 800 || u.partner || u.stress > 0.16)
          return false;
        const donors = local[u.sector];
        if (donors.length <= 2 || donors.some((a) => a.partner === u.id) || donors.some((a) => a.stalled))
          return false;
        if (
          total(donors) - strength(u) < average * 0.47 ||
          sightSector === u.sector ||
          messages.some((d) => donors.some((a) => a.index === d.source))
        )
          return false;
        if (!peril && !report && thin < 0.28) return false;
        const donor = v.zones[u.post];
        if (b.multiple && (donor.leader === 'other' || donor.own - u.inside < (v.contest?.minimum ?? 1)))
          return false;
        return true;
      })
      .map((u) => ({ u, ...travel(b, u, slot) }))
      .filter((a) => a.ticks + 20 <= horizon)
      .sort(
        (a, c) => Number(c.u.heldBack) - Number(a.u.heldBack) || a.ticks - c.ticks || a.u.index - c.u.index,
      );
    // Offer one choice per viable reinforcement, so preference for mobility
    // or a shield can change the selected recipient without changing legality.
    for (const { u, ticks } of arrivals) {
      const reserve = u.heldBack;
      const fast = u.mounted && u.role === 'warden';
      const relief = u.shield && (!supported || tired);
      const urgency = atRisk ? 20 : urgent && !winning ? 16 : 0;
      const delay = (!opening && v.tick - last < 400 && !serious ? 45 : 0) + hold;
      const sustain = reserve ? cost + (held.length === 1 ? 10 : 0) : 24;
      const strengthNeeded = pressure + thin * 24 + (tired ? 8 : 0) + (exposed ? 12 : 0);
      const readiness = clamp(u.energy) * 3 + clamp(u.cohesion) * 3;
      const openingValue = opening ? (wing ? 8 : 18) + initiative * 16 : 0;
      const fit =
        (wing && fast && accessible && !urgent ? flank * 22 : 0) +
        (fast ? initiative * 8 : discipline * 8) +
        (relief ? 8 : 0) +
        (attention ? 12 : 0) +
        (supported && fast ? 4 : 0);
      const score =
        8 +
        readiness +
        openingValue +
        urgency +
        strengthNeeded +
        fit -
        sustain -
        delay -
        ticks / (fast ? 110 : 145) -
        (winning && !serious ? 8 : 0);
      offer(
        'reinforce',
        reserve ? 'Release ' + u.role + ' reserve' : 'Shift the ' + u.role + ' group',
        score,
        [transfer(u, slot)],
      );
    }
    if (arrivals.length >= 2 && (peril || thin > 0.35 || atRisk)) {
      const first = arrivals[0].u,
        second = arrivals
          .slice(1)
          .find((a) => first.heldBack || a.u.heldBack || a.u.sector !== first.sector)?.u;
      if (second)
        offer(
          'regroup',
          'Rebuild the line',
          thin * 36 + pressure + (atRisk ? 26 : 0) + (urgent ? 12 : 0) - cost * 0.75 - hold,
          [transfer(first, slot), transfer(second, slot)],
        );
    }
  }
  return plans;
}
