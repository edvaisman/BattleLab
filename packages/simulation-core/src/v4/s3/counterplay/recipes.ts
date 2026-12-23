import { DEV_CANDIDATE_RECIPES } from './archetypes.js';
import type { CounterplayRecipe } from './types.js';

function requireRecipe(id: string): CounterplayRecipe {
  const found = DEV_CANDIDATE_RECIPES.find((r) => r.id === id);
  if (!found) throw new Error(`Missing frozen recipe id: ${id}`);
  return structuredClone(found);
}

/**
 * Frozen clickable live decision recipes selected strictly on the dev split
 * (101,000,000–101,849,999) BEFORE testing on sealed fresh starts, role swaps,
 * and stronger adaptive opponents.
 *
 * - 2 Surprises:
 *   1. t9-div-west-cav-02 (sacrificial_diversion): midpoint +1335 reverses to terminal -797
 *      (winner flip 0->1 vs baseline), while still beating greedy center commit by +5591.
 *   2. t9-res-delayed-cav-02 (delayed_reserve): flips winner 1->0 (+3096 vs baseline),
 *      yet the cheaper explanation (immediate East commit, no delay) scores +4181 (+3088 better).
 * - 1 Failure:
 *   3. t9-ret-depot-pull-01 (apparently_bad_retreat): concedes midpoint (-1521) and never
 *      recovers at terminal (-2341 vs baseline, -2663 vs holding Center directly).
 */
export const FROZEN_CLICKABLE_RECIPES: readonly CounterplayRecipe[] = Object.freeze([
  requireRecipe('t9-div-west-cav-02'),
  requireRecipe('t9-res-delayed-cav-02'),
  requireRecipe('t9-ret-depot-pull-01'),
]);

export function getFrozenRecipeById(id: string): CounterplayRecipe | undefined {
  const found = FROZEN_CLICKABLE_RECIPES.find((r) => r.id === id);
  return found ? structuredClone(found) : undefined;
}
