import type { BattleSimulation } from '@battlelab/simulation-core';
import { getD113CommanderProfile } from '../../../../packages/simulation-core/src/v4/d113_attention_memory_v3/commanders.js';
import { createInitialMemory } from '../../../../packages/simulation-core/src/v4/d113_attention_memory_v3/features.js';
import { extractLiveLawfulObservation } from '../../../../packages/simulation-core/src/v4/d113_attention_memory_v3/liveObserver.js';
import { applyDecisionToLiveSim } from '../../../../packages/simulation-core/src/v4/d113_attention_memory_v3/orderAdapter.js';
import { mulberry32 } from '../../../../packages/simulation-core/src/v4/d113_attention_memory_v3/seeds.js';
import { resolveD142LogicalTheater } from '../../../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { D162_DEFAULT_DECISION_INTERVAL_TICKS, D162_DEFAULT_MAX_TICKS } from '../../../../packages/simulation-core/src/v4/d162_pure_24seed_cluster_bootstrap/seeds.js';
import type { AiDoctrine, FieldOrder, FogSnapshot, ObjectiveMarker, TrueSymmetricArenaId } from './types.js';
import { routeFor } from './routing.js';

export const sectorNames = ['West', 'Center', 'East', 'South depot', 'North depot'];
export const fieldLabels: Record<FieldOrder, string> = {
  join: 'Advance', hold: 'Hold here', return: 'Withdraw', release: 'Delegate',
  'supply-west': 'West', 'supply-center': 'Center', 'supply-east': 'East',
  'supply-south': 'South depot', 'supply-north': 'North depot',
};
export const arenaNames: Record<TrueSymmetricArenaId, string> = {
  v4_true_symmetric_ridge: 'Contested Ridge',
  v4_true_symmetric_crossing: 'Mixed Crossing',
  v4_true_symmetric_supply: 'Supply Lines',
};

export function arenaObjectives(sim: BattleSimulation, arena: TrueSymmetricArenaId): ObjectiveMarker[] {
  return (sim.mission?.current.score.zones ?? []).map(({ x, z, radius }, i) => ({
    id: 'post-' + i, x, z, radius, kind: 'sector',
    label: arena === 'v4_true_symmetric_supply' ? sectorNames[i] :
      arena === 'v4_true_symmetric_crossing' ? 'Bridge' : 'Ridge',
  }));
}

export function arenaScore(sim: BattleSimulation, arena: TrueSymmetricArenaId): FogSnapshot['field'] {
  if (!sim.mission) return;
  const { current: { score }, spec } = sim.mission;
  return {
    arena, score: [(score.controlTicks?.[0] ?? 0) / 20, (score.controlTicks?.[1] ?? 0) / 20],
    target: spec.sustain, limit: spec.seconds, phase: score.supply?.phase,
    ...(sim.terrain.hasRiver ? {
      crossings: sim.terrain.crossings.map(({ x, z, width, length, isBridge }) => ({ x, z, width, length, isBridge })),
      riverHalfWidth: sim.terrain.riverHalfWidth,
    } : {}),
  };
}

/** Run the tournament's observer, frozen delegate and order adapter together.
 * A human plays the other side. Scoring continues to the actual mission end,
 * even after the short evaluation horizon. No spectator snapshot is an input. */
export function arenaOpponent(seed: number, side: 0 | 1) {
  const rng = mulberry32((seed ^ (side === 0 ? 0x51a7c3 : 0x9b3e1d)) >>> 0);
  const memory = createInitialMemory();
  return (sim: BattleSimulation, arena: TrueSymmetricArenaId, doctrine: AiDoctrine, changed: boolean) => {
    if (doctrine === 'scripted' || sim.winnerArmyId >= 0 ||
      (!changed && sim.tick !== 1 && sim.tick % D162_DEFAULT_DECISION_INTERVAL_TICKS !== 0)) return;
    const route = routeFor(doctrine, 'standard', arena);
    if (route.resolvedDoctrine === 'scripted') return;
    const profile = getD113CommanderProfile(({
      attention_v2: 'attention_memory_v2', attention_memory_v3: 'attention_memory_v3',
      neural_nemesis: 'attention_memory_trained', distilled_v3: 'distilled_45k_v3', rules_baseline: 'rules_baseline',
    } as const)[route.resolvedDoctrine]);
    const view = extractLiveLawfulObservation(sim, side, resolveD142LogicalTheater(arena), D162_DEFAULT_MAX_TICKS);
    if (view.fogLeakViolations || view.unspottedEnemyGroupsExposed) return;
    const start = performance.now();
    const decision = profile.decide(view.observation, memory, rng);
    const latencyMs = performance.now() - start;
    const applied = applyDecisionToLiveSim(sim, side, decision, view.frame);
    return { decision, route, latencyMs, reports: view.reportCount, applied };
  };
}
