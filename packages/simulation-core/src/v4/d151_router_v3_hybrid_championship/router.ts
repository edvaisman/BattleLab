import {
  getD113CommanderProfile,
  hashStringHex,
  type D84CommanderDecision,
  type D84CommanderMemory,
  type D84LawfulObservation,
} from '../d113_attention_memory_v3/index.js';
import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type {
  D151CommanderId,
  D151CommanderProfile,
  D151RoutedDoctrineId,
  D151RouteResolution,
  D151RouterPolicy,
} from './types.js';

/**
 * Specialist Hybrid Theater Meta-Router v3 Hybrid (zero v1):
 * - Crossing (`v3_mixed_crossing` / `river_crossing` / `v4_true_symmetric_crossing`) -> `rules_baseline`
 * - Ridge (`v3_contested_ridge` / `contested_ridge` / `v4_true_symmetric_ridge`) -> `attention_memory_v2`
 * - Supply (`v4_supply_lines` / `supply_lines` / `v4_true_symmetric_supply`) -> `attention_memory_v2`
 * Unknown theater falls back deterministically to `rules_baseline`.
 */
export const D151_ROUTER_V3_HYBRID_TABLE: Readonly<Record<D97TheaterId, D151RoutedDoctrineId>> =
  Object.freeze({
    v3_contested_ridge: 'attention_memory_v2',
    v3_mixed_crossing: 'rules_baseline',
    v4_supply_lines: 'attention_memory_v2',
  });

export const D151_D84_ROUTER_V3_HYBRID_TABLE: Readonly<Record<D84TheaterId, D151RoutedDoctrineId>> =
  Object.freeze({
    contested_ridge: 'attention_memory_v2',
    river_crossing: 'rules_baseline',
    supply_lines: 'attention_memory_v2',
  });

export const D151_TRUE_SYM_ROUTER_V3_HYBRID_TABLE: Readonly<
  Record<D142TrueSymmetricArenaId, D151RoutedDoctrineId>
> = Object.freeze({
  v4_true_symmetric_ridge: 'attention_memory_v2',
  v4_true_symmetric_crossing: 'rules_baseline',
  v4_true_symmetric_supply: 'attention_memory_v2',
});

export const D151_FALLBACK_COMMANDER: D151RoutedDoctrineId = 'rules_baseline';

export const D151_ROUTER_V3_HYBRID_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v3_hybrid',
    version: '3.1.0',
    routingTable: D151_ROUTER_V3_HYBRID_TABLE,
    d84RoutingTable: D151_D84_ROUTER_V3_HYBRID_TABLE,
    trueSymmetricRoutingTable: D151_TRUE_SYM_ROUTER_V3_HYBRID_TABLE,
    fallbackCommander: D151_FALLBACK_COMMANDER,
  }),
);

export const D151_ROUTER_V3_HYBRID_POLICY: D151RouterPolicy = Object.freeze({
  routerId: 'theater_meta_router_v3_hybrid',
  version: '3.1.0',
  routingTable: D151_ROUTER_V3_HYBRID_TABLE,
  d84RoutingTable: D151_D84_ROUTER_V3_HYBRID_TABLE,
  trueSymmetricRoutingTable: D151_TRUE_SYM_ROUTER_V3_HYBRID_TABLE,
  fallbackCommander: D151_FALLBACK_COMMANDER,
  routerDigest: D151_ROUTER_V3_HYBRID_DIGEST,
});

export function routeTheaterV3Hybrid(theater: string): D151RouteResolution {
  if (Object.prototype.hasOwnProperty.call(D151_ROUTER_V3_HYBRID_TABLE, theater)) {
    return {
      selectedCommander: D151_ROUTER_V3_HYBRID_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D151_ROUTER_V3_HYBRID_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D151_D84_ROUTER_V3_HYBRID_TABLE, theater)) {
    return {
      selectedCommander: D151_D84_ROUTER_V3_HYBRID_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D151_ROUTER_V3_HYBRID_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D151_TRUE_SYM_ROUTER_V3_HYBRID_TABLE, theater)) {
    return {
      selectedCommander:
        D151_TRUE_SYM_ROUTER_V3_HYBRID_TABLE[theater as D142TrueSymmetricArenaId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D151_ROUTER_V3_HYBRID_DIGEST,
    };
  }
  return {
    selectedCommander: D151_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D151_ROUTER_V3_HYBRID_DIGEST,
  };
}

export function decideTheaterMetaRouterV3Hybrid(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D151RouteResolution } {
  const resolution = routeTheaterV3Hybrid(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v3_hybrid:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v2Profile = getD113CommanderProfile('attention_memory_v2');
const v3Profile = getD113CommanderProfile('attention_memory_v3');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D151_COMMANDER_IDS: readonly D151CommanderId[] = [
  'theater_meta_router_v3_hybrid',
  'attention_memory_v2',
  'attention_memory_v3',
  'rules_baseline',
] as const;

export const D151_COMMANDER_PROFILES: Record<D151CommanderId, D151CommanderProfile> = {
  theater_meta_router_v3_hybrid: {
    id: 'theater_meta_router_v3_hybrid',
    label:
      'Theater Meta-Router v3 Hybrid (Crossing -> rules_baseline, Ridge -> v2, Supply -> v2)',
    lineage: `D151 router v3 hybrid (${D151_ROUTER_V3_HYBRID_DIGEST}): crossing->rules, ridge->v2, supply->v2, fallback->rules`,
    paramCount: v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV3Hybrid(obs, memory, rng).decision;
    },
  },
  attention_memory_v2: { ...v2Profile, id: 'attention_memory_v2' },
  attention_memory_v3: { ...v3Profile, id: 'attention_memory_v3' },
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
};

export function getD151CommanderProfile(id: D151CommanderId): D151CommanderProfile {
  return D151_COMMANDER_PROFILES[id];
}
