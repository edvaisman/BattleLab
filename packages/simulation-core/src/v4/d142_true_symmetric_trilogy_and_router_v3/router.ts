import {
  getD113CommanderProfile,
  hashStringHex,
  type D84CommanderDecision,
  type D84CommanderMemory,
  type D84LawfulObservation,
} from '../d113_attention_memory_v3/index.js';
import {
  D130_ROUTER_V2_POLICY,
  decideTheaterMetaRouterV2,
} from '../d130_router_v2_tournament/router.js';
import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142CommanderId,
  D142CommanderProfile,
  D142RoutedDoctrineId,
  D142RouteResolution,
  D142RouterPolicy,
  D142TrueSymmetricArenaId,
} from './types.js';

/**
 * Specialist Hybrid Theater Meta-Router v3 (zero v1):
 * - Crossing (`v3_mixed_crossing` / `river_crossing` / `v4_true_symmetric_crossing`) -> `rules_baseline`
 * - Ridge (`v3_contested_ridge` / `contested_ridge` / `v4_true_symmetric_ridge`) -> `attention_memory_v3`
 * - Supply (`v4_supply_lines` / `supply_lines` / `v4_true_symmetric_supply`) -> `attention_memory_v2`
 * Unknown theater falls back deterministically to `rules_baseline`.
 */
export const D142_ROUTER_V3_TABLE: Readonly<Record<D97TheaterId, D142RoutedDoctrineId>> =
  Object.freeze({
    v3_contested_ridge: 'attention_memory_v3',
    v3_mixed_crossing: 'rules_baseline',
    v4_supply_lines: 'attention_memory_v2',
  });

export const D142_D84_ROUTER_V3_TABLE: Readonly<Record<D84TheaterId, D142RoutedDoctrineId>> =
  Object.freeze({
    contested_ridge: 'attention_memory_v3',
    river_crossing: 'rules_baseline',
    supply_lines: 'attention_memory_v2',
  });

export const D142_TRUE_SYM_ROUTER_V3_TABLE: Readonly<
  Record<D142TrueSymmetricArenaId, D142RoutedDoctrineId>
> = Object.freeze({
  v4_true_symmetric_ridge: 'attention_memory_v3',
  v4_true_symmetric_crossing: 'rules_baseline',
  v4_true_symmetric_supply: 'attention_memory_v2',
});

export const D142_FALLBACK_COMMANDER: D142RoutedDoctrineId = 'rules_baseline';

export const D142_ROUTER_V3_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v3',
    version: '3.0.0',
    routingTable: D142_ROUTER_V3_TABLE,
    d84RoutingTable: D142_D84_ROUTER_V3_TABLE,
    trueSymmetricRoutingTable: D142_TRUE_SYM_ROUTER_V3_TABLE,
    fallbackCommander: D142_FALLBACK_COMMANDER,
  }),
);

export const D142_ROUTER_V3_POLICY: D142RouterPolicy = Object.freeze({
  routerId: 'theater_meta_router_v3',
  version: '3.0.0',
  routingTable: D142_ROUTER_V3_TABLE,
  d84RoutingTable: D142_D84_ROUTER_V3_TABLE,
  trueSymmetricRoutingTable: D142_TRUE_SYM_ROUTER_V3_TABLE,
  fallbackCommander: D142_FALLBACK_COMMANDER,
  routerDigest: D142_ROUTER_V3_DIGEST,
});

export function routeTheaterV3(theater: string): D142RouteResolution {
  if (Object.prototype.hasOwnProperty.call(D142_ROUTER_V3_TABLE, theater)) {
    return {
      selectedCommander: D142_ROUTER_V3_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D142_ROUTER_V3_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D142_D84_ROUTER_V3_TABLE, theater)) {
    return {
      selectedCommander: D142_D84_ROUTER_V3_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D142_ROUTER_V3_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D142_TRUE_SYM_ROUTER_V3_TABLE, theater)) {
    return {
      selectedCommander: D142_TRUE_SYM_ROUTER_V3_TABLE[theater as D142TrueSymmetricArenaId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D142_ROUTER_V3_DIGEST,
    };
  }
  return {
    selectedCommander: D142_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D142_ROUTER_V3_DIGEST,
  };
}

export function decideTheaterMetaRouterV3(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D142RouteResolution } {
  const resolution = routeTheaterV3(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v3:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v2Profile = getD113CommanderProfile('attention_memory_v2');
const v3Profile = getD113CommanderProfile('attention_memory_v3');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D142_COMMANDER_IDS: readonly D142CommanderId[] = [
  'theater_meta_router_v3',
  'theater_meta_router_v2',
  'attention_memory_v3',
  'attention_memory_v2',
  'rules_baseline',
] as const;

export const D142_COMMANDER_PROFILES: Record<D142CommanderId, D142CommanderProfile> = {
  theater_meta_router_v3: {
    id: 'theater_meta_router_v3',
    label: 'Theater Meta-Router v3 (Specialist Hybrid: rules Crossing / v3 Ridge / v2 Supply)',
    lineage: `D142 router v3 (${D142_ROUTER_V3_DIGEST}): crossing->rules, ridge->v3, supply->v2, fallback->rules`,
    paramCount: v3Profile.paramCount + v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV3(obs, memory, rng).decision;
    },
  },
  theater_meta_router_v2: {
    id: 'theater_meta_router_v2',
    label: 'Theater Meta-Router v2 (D130 Control: v3 Ridge / v2 Crossing & Supply)',
    lineage: `D130 router v2 (${D130_ROUTER_V2_POLICY.routerDigest}): ridge->v3, crossing->v2, supply->v2, fallback->rules`,
    paramCount: v3Profile.paramCount + v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV2(obs, memory, rng).decision;
    },
  },
  attention_memory_v3: { ...v3Profile, id: 'attention_memory_v3' },
  attention_memory_v2: { ...v2Profile, id: 'attention_memory_v2' },
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
};

export function getD142CommanderProfile(id: D142CommanderId): D142CommanderProfile {
  return D142_COMMANDER_PROFILES[id];
}
