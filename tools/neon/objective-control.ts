/** Independent, non-learning control. Only public mission data, friendly
 * rosters and the legal menu. No names, hidden world, outcomes or future
 * commands. Test the information value of changing weights and the 50%
 * depot connection independently with the same commander in every game. */
import assert from 'node:assert/strict';
import { SUPPLY_PHASES, supplyPhase } from '@battlelab/scenario-schema';
import { travel } from '../../packages/simulation-core/src/v3/chain/staff.js';
import type { Board, DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';

export type ObjectiveTreatment = 'uniform' | 'clock' | 'link' | 'both';

export function price(tick: number, side: 0 | 1, control: number[], treatment: ObjectiveTreatment) {
  const weights =
    treatment === 'both' || treatment === 'clock'
      ? SUPPLY_PHASES[supplyPhase(tick)].weights
      : [10, 10, 10, 10, 10];
  const depot = 3 + side;
  const base = control.reduce((n, p, i) => n + p * weights[i], 0);
  if (treatment !== 'both' && treatment !== 'link') return base;
  // Approximate expected value under independent post control. Fronts
  // count once. Condition on owning each post before pricing its bonus.
  const connected = 1 - (1 - control[0]) * (1 - control[1]) * (1 - control[2]);
  const linked =
    control[depot] *
    (weights[depot] * connected +
      control[0] * weights[0] +
      control[1] * weights[1] +
      control[2] * weights[2] +
      control[7 - depot] * weights[7 - depot] * connected);
  return base + linked / 2;
}

/** Approximate future support with unit strength and travel time, without
 * forecasting the opponent's hidden actions. Only transfers change posts.
 * A fixed donor penalty discourages taking a round trip every review. */
export function scorePlans(b: Board, menu: DirectivePlan[], treatment: ObjectiveTreatment) {
  const { v, units } = b;
  assert(v.vision === 'fair-reports' && v.supply === 'lines-v1' && v.zones.length === 5 && b.multiple);
  const horizon = Math.min(v.remaining, 1600);
  const periods = Math.max(1, Math.ceil(horizon / 200));
  const available = units.filter((u) => u.available && u.people > 0 && !u.locked && !u.retreating);
  const strengths = available.map(
    (u) => u.people * (0.45 + 0.35 * u.cohesion + 0.2 * u.energy) * Math.max(0.25, 1 - u.stress),
  );
  const times = available.map((u) => v.zones.map((_, i) => travel(b, u, i).ticks));
  const threshold = Math.max(v.contest?.minimum ?? 1, v.own.initial / 10);
  return menu.map((plan) => {
    const changed = new Map(plan.transfers.map((t) => [t.unit, t.to]));
    const target = available.map((u) => changed.get(u.index) ?? (u.heldBack ? -1 : u.sector));
    let total = 0;
    for (let interval = 1; interval <= periods; interval++) {
      const at = Math.min(interval * 200, horizon);
      const people = [0, 0, 0, 0, 0];
      for (let i = 0; i < available.length; i++) {
        const aim = target[i];
        if (aim < 0 || times[i][aim] > at) continue;
        people[aim] += strengths[i];
      }
      // The leading flag is public, opponent counts are not. A held flag
      // gradually loses weight as a predictor of later control.
      const support = people.map((n, i) => {
        const zone = v.zones[i];
        const prior = zone.leader === 'own' ? 0.9 : zone.leader === 'other' ? 0.1 : 0.3;
        const priorWeight = 200 / (at + 200);
        const pressure = threshold * (zone.leader === 'other' ? 1.3 : zone.leader === 'own' ? 0.65 : 1);
        return priorWeight * prior + ((1 - priorWeight) * n) / (n + pressure);
      });
      total += price(v.tick + at, v.side, support, treatment);
    }
    const churn = plan.transfers.filter((t) => t.from >= 0).length;
    return total / periods - 0.4 * churn;
  });
}
