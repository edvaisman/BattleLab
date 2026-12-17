/** Measure the actors' dependence on unit features at an actual decision.
 * Keep the menu, previous recurrent state, higher order and entire world
 * fixed. These feature ablations are never sent back to the simulation.
 * A different logit need not change an order or a battle outcome. */
import assert from 'node:assert/strict';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Formation } from '../../packages/simulation-core/src/v3/chain/types.js';

export const treatments = ['id', 'role', 'drill', 'panel', 'mounted', 'pace', 'stock', 'reach'] as const;
type Treatment = (typeof treatments)[number];
type Stats = {
  decisions: number;
  memory: number;
  preference: number;
  picks: number;
  maxChange: number;
  example?: {
    tick: number;
    side: number;
    slot: number;
    unit: string;
    original: string;
    edited: string;
    delta: number;
  };
};

function change(unit: Formation, treatment: Treatment): Formation {
  const u = { ...unit };
  switch (treatment) {
    case 'id':
      u.id += '_control';
      break;
    case 'role':
      u.role = u.role === 'guard' ? 'team' : 'guard';
      break;
    case 'drill':
      u.drill = u.drill === 'pairs' ? 'bold' : 'pairs';
      break;
    case 'panel':
      u.shield = !u.shield;
      break;
    case 'mounted':
      u.mounted = !u.mounted;
      break;
    case 'pace':
      u.pace *= 0.8;
      break;
    case 'stock':
      u.supplies = u.supplies > 0 ? 0 : 1;
      break;
    case 'reach':
      u.reach = u.reach >= 20 ? 2 : 52;
      break;
  }
  return u;
}
function newStats() {
  const blank = (): Stats => ({ decisions: 0, memory: 0, preference: 0, picks: 0, maxChange: 0 });
  return Object.fromEntries(treatments.map((k) => [k, blank()])) as Record<Treatment, Stats>;
}

export function withProbes(policy: Council) {
  const results = { general: newStats(), commander: newStats() };
  const observer: Council = {
    fingerprint: policy.fingerprint,
    pick(board, slot, duty, units, options, previous) {
      const base = policy.pick(board, slot, duty, units, options, previous);
      assert(base.memory && units.length && options.length > 1);
      const stats = slot < 0 ? results.general : results.commander;
      // Rotate one member per discretionary decision, before reading scores.
      const index = stats.id.decisions % units.length,
        unit = units[index];
      for (const key of treatments) {
        const row = stats[key],
          alt = change(unit, key);
        const replace = (u: Formation) => (u.index === alt.index ? alt : u);
        const decision = policy.pick(
          { ...board, units: board.units.map(replace) },
          slot,
          duty,
          units.map(replace),
          options,
          previous,
        );
        assert(decision.memory && decision.logits.length === base.logits.length);
        if (key === 'id') assert.deepEqual(decision, base);
        // Logit translations cannot alter the preference between any two options.
        const shifts = decision.logits.map((x, i) => x - base.logits[i]);
        const delta = Math.max(...shifts) - Math.min(...shifts);
        row.decisions++;
        if (base.memory.some((v, i) => v !== decision.memory![i])) row.memory++;
        if (delta > 1e-7) row.preference++;
        row.maxChange = Math.max(row.maxChange, delta);
        if (base.index !== decision.index) {
          row.picks++;
          row.example ??= {
            tick: board.v.tick,
            side: board.v.side,
            slot,
            unit: unit.id,
            original: options[base.index].goal,
            edited: options[decision.index].goal,
            delta,
          };
        }
      }
      return base;
    },
  };
  return { results, observer };
}
