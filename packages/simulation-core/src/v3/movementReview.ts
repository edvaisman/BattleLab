import type { FormationRuntimeState as Group } from '../types.js';
import type { Company } from './state.js';
import type { FieldGroup } from './fieldState.js';
import { distance2 } from './numeric.js';

export interface MovementReview {
  status: 'waiting' | 'in-position' | 'moving' | 'engaged' | 'recovering' | 'blocked';
  total: number;
  actions: number;
  energy: number;
  stress: number;
}

const INTERVAL = 120;

/** Observe the bodies, not the motion of their guide. A new order or a
 * re-planned route is not evidence of progress. An intentional wait pauses
 * the obligation to move. Start a fresh interval when that wait ends.
 *
 * Returns undefined between checks, otherwise whether to report a blockage.
 * The caller records the centroid and tick when a check completes. */
export function reviewMovement(
  f: Group,
  g: Company,
  field: FieldGroup,
  tick: number,
  waiting: boolean,
  travelling: boolean,
): boolean | undefined {
  const last = field.movementReview;
  const pause = waiting ? 'waiting' : !travelling ? 'in-position' : null;
  if (pause && last?.status === pause && !g.stuck) return;
  const starting = !last || last.status === 'waiting' || last.status === 'in-position';
  if (!pause && !starting && !g.stuck && tick - g.progressAt < INTERVAL) return;

  // Only actions by this group count. An incoming attack or an observed
  // opponent alone says nothing about whether this formation can act.
  const total = g.stats.spent + g.stats.close + g.stats.blocks;
  const actions = starting || pause ? 0 : total - last.total;
  const moved = distance2(g.lastX - f.centroidX, g.lastZ - f.centroidZ) >= 1.5;
  const retreat = f.isRouting || g.intent === 'leave' || g.intent === 'return';
  // One stray shot must not silence a large, immobile formation.
  const engaged = !retreat && actions >= Math.max(1, Math.ceil(f.aliveCount / 20));
  const recovering =
    !retreat &&
    g.intent === 'recover' &&
    last &&
    (f.avgStamina >= last.energy + 0.02 || field.stress <= last.stress - 0.02);
  const status =
    pause ?? (starting || moved ? 'moving' : engaged ? 'engaged' : recovering ? 'recovering' : 'blocked');
  // Clear stale warnings immediately, but rate limit repeated route searches.
  if (status === 'blocked' && tick - g.progressAt < INTERVAL) return;
  field.movementReview = { status, actions, total, energy: f.avgStamina, stress: field.stress };
  return status === 'blocked';
}
