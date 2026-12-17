import { usesArmyOrder } from '@battlelab/scenario-schema';
import { distance2 } from './numeric.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import { installTrace, passageMask } from '../corridor.js';
import { drain } from './schedule.js';
import { record, type MissionState } from './state.js';

export const PATHS_PER_TICK = 2;
export const SEARCH_LIMIT = 8192;

/** One FIFO entry per group. A request owns a position in line, never an
 * outdated destination or stale geometry. New orders are applied first. */
export function findPaths(w: BattleSimulation, s: MissionState) {
  const q = s.paths;
  q.consumed = 0;
  drain(
    q,
    w.tick,
    (id) => {
      const f = w.formations[id],
        g = s.groups[id],
        m = f.movement;
      const x = m.goalX,
        z = m.goalZ;
      if (
        !f.aliveCount ||
        g.intent === 'hold' ||
        g.intent === 'wait' ||
        distance2(x - f.anchorX, z - f.anchorZ) <= 2
      ) {
        q.cancelled++;
        return;
      }
      const b = { limit: SEARCH_LIMIT, expanded: 0, exhausted: false };
      const t = w.terrain;
      const path = t.traceRoute(f.anchorX, f.anchorZ, x, z, b);
      q.consumed += b.expanded;
      installTrace(f, path, x, z, w.tick, passageMask(t));
      if (!path.length) {
        if (b.exhausted) q.exhausted++;
        else q.unreachable++;
        record(
          s,
          w.tick,
          id,
          'blocked',
          b.exhausted
            ? 'Route search reached its limit. Waiting to retry.'
            : 'No connected route to this goal.',
        );
      }
    },
    PATHS_PER_TICK,
    usesArmyOrder(w.scenario.mission) ? w.formations : undefined,
  );
  q.expanded += q.consumed;
  q.peakExpanded = Math.max(q.peakExpanded, q.consumed);
}
