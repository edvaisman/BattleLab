import {
  getD113CommanderProfile,
  hashStringHex,
  type D84CommanderDecision,
  type D84CommanderMemory,
  type D84LawfulObservation,
} from '../d113_attention_memory_v3/index.js';
import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  D151_ROUTER_V3_HYBRID_DIGEST,
  decideTheaterMetaRouterV3Hybrid,
} from '../d151_router_v3_hybrid_championship/router.js';
import type {
  D154CommanderId,
  D154CommanderProfile,
  D154RoutedDoctrineId,
  D154RouteResolution,
  D154RouterPolicy,
} from './types.js';

/**
 * Specialist Theater Meta-Router v3 Plus (zero v1):
 * - Crossing (`v3_mixed_crossing` / `river_crossing` / `v4_true_symmetric_crossing`) -> `rules_baseline`
 * - Ridge (`v3_contested_ridge` / `contested_ridge` / `v4_true_symmetric_ridge`) -> `attention_memory_v2`
 * - Supply (`v4_supply_lines` / `supply_lines` / `v4_true_symmetric_supply`) -> `attention_memory_v3`
 * Unknown theater falls back deterministically to `rules_baseline`.
 */
export const D154_ROUTER_V3_PLUS_TABLE: Readonly<Record<D97TheaterId, D154RoutedDoctrineId>> =
  Object.freeze({
    v3_contested_ridge: 'attention_memory_v2',
    v3_mixed_crossing: 'rules_baseline',
    v4_supply_lines: 'attention_memory_v3',
  });

export const D154_D84_ROUTER_V3_PLUS_TABLE: Readonly<Record<D84TheaterId, D154RoutedDoctrineId>> =
  Object.freeze({
    contested_ridge: 'attention_memory_v2',
    river_crossing: 'rules_baseline',
    supply_lines: 'attention_memory_v3',
  });

export const D154_TRUE_SYM_ROUTER_V3_PLUS_TABLE: Readonly<
  Record<D142TrueSymmetricArenaId, D154RoutedDoctrineId>
> = Object.freeze({
  v4_true_symmetric_ridge: 'attention_memory_v2',
  v4_true_symmetric_crossing: 'rules_baseline',
  v4_true_symmetric_supply: 'attention_memory_v3',
});

export const D154_FALLBACK_COMMANDER: D154RoutedDoctrineId = 'rules_baseline';

export const D154_ROUTER_V3_PLUS_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v3_plus',
    version: '3.2.0',
    routingTable: D154_ROUTER_V3_PLUS_TABLE,
    d84RoutingTable: D154_D84_ROUTER_V3_PLUS_TABLE,
    trueSymmetricRoutingTable: D154_TRUE_SYM_ROUTER_V3_PLUS_TABLE,
    fallbackCommander: D154_FALLBACK_COMMANDER,
  }),
);

export const D154_ROUTER_V3_PLUS_POLICY: D154RouterPolicy = Object.freeze({
  routerId: 'theater_meta_router_v3_plus',
  version: '3.2.0',
  routingTable: D154_ROUTER_V3_PLUS_TABLE,
  d84RoutingTable: D154_D84_ROUTER_V3_PLUS_TABLE,
  trueSymmetricRoutingTable: D154_TRUE_SYM_ROUTER_V3_PLUS_TABLE,
  fallbackCommander: D154_FALLBACK_COMMANDER,
  routerDigest: D154_ROUTER_V3_PLUS_DIGEST,
});

export function routeTheaterV3Plus(theater: string): D154RouteResolution {
  if (Object.prototype.hasOwnProperty.call(D154_ROUTER_V3_PLUS_TABLE, theater)) {
    return {
      selectedCommander: D154_ROUTER_V3_PLUS_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D154_ROUTER_V3_PLUS_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D154_D84_ROUTER_V3_PLUS_TABLE, theater)) {
    return {
      selectedCommander: D154_D84_ROUTER_V3_PLUS_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D154_ROUTER_V3_PLUS_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D154_TRUE_SYM_ROUTER_V3_PLUS_TABLE, theater)) {
    return {
      selectedCommander:
        D154_TRUE_SYM_ROUTER_V3_PLUS_TABLE[theater as D142TrueSymmetricArenaId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D154_ROUTER_V3_PLUS_DIGEST,
    };
  }
  return {
    selectedCommander: D154_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D154_ROUTER_V3_PLUS_DIGEST,
  };
}

export function decideTheaterMetaRouterV3Plus(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D154RouteResolution } {
  const resolution = routeTheaterV3Plus(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v3_plus:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v2Profile = getD113CommanderProfile('attention_memory_v2');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D154_COMMANDER_IDS: readonly D154CommanderId[] = [
  'theater_meta_router_v3_plus',
  'theater_meta_router_v3_hybrid',
  'attention_memory_v2',
  'rules_baseline',
] as const;

export const D154_COMMANDER_PROFILES: Record<D154CommanderId, D154CommanderProfile> = {
  theater_meta_router_v3_plus: {
    id: 'theater_meta_router_v3_plus',
    label:
      'Theater Meta-Router v3 Plus (Crossing -> rules_baseline, Ridge -> v2, Supply -> v3)',
    lineage: `D154 router v3 plus (${D154_ROUTER_V3_PLUS_DIGEST}): crossing->rules, ridge->v2, supply->v3, fallback->rules`,
    paramCount: v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV3Plus(obs, memory, rng).decision;
    },
  },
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
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
};

export function getD154CommanderProfile(id: D154CommanderId): D154CommanderProfile {
  return D154_COMMANDER_PROFILES[id];
}
