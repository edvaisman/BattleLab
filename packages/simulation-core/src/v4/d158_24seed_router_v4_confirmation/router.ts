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
  D155_ROUTER_V4_DIGEST,
  decideTheaterMetaRouterV4,
} from '../d155_router_v4_championship/router.js';
import type {
  D158CommanderId,
  D158CommanderProfile,
  D158RouteV4V3Resolution,
  D158RouterV4V3DoctrineId,
  D158RouterV4V3Policy,
  D158SharedCommanderId,
} from './types.js';

/**
 * Theater Meta-Router v4_v3 (zero v1):
 * - Crossing (`v3_mixed_crossing` / `river_crossing` / `v4_true_symmetric_crossing`) -> `rules_baseline`
 * - Ridge (`v3_contested_ridge` / `contested_ridge` / `v4_true_symmetric_ridge`) -> `attention_memory_v3`
 * - Supply (`v4_supply_lines` / `supply_lines` / `v4_true_symmetric_supply`) -> `rules_baseline`
 * Unknown theater falls back deterministically to `rules_baseline`.
 */
export const D158_ROUTER_V4_V3_TABLE: Readonly<Record<D97TheaterId, D158RouterV4V3DoctrineId>> =
  Object.freeze({
    v3_contested_ridge: 'attention_memory_v3',
    v3_mixed_crossing: 'rules_baseline',
    v4_supply_lines: 'rules_baseline',
  });

export const D158_D84_ROUTER_V4_V3_TABLE: Readonly<
  Record<D84TheaterId, D158RouterV4V3DoctrineId>
> = Object.freeze({
  contested_ridge: 'attention_memory_v3',
  river_crossing: 'rules_baseline',
  supply_lines: 'rules_baseline',
});

export const D158_TRUE_SYM_ROUTER_V4_V3_TABLE: Readonly<
  Record<D142TrueSymmetricArenaId, D158RouterV4V3DoctrineId>
> = Object.freeze({
  v4_true_symmetric_ridge: 'attention_memory_v3',
  v4_true_symmetric_crossing: 'rules_baseline',
  v4_true_symmetric_supply: 'rules_baseline',
});

export const D158_FALLBACK_COMMANDER: D158RouterV4V3DoctrineId = 'rules_baseline';

export const D158_ROUTER_V4_V3_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v4_v3',
    version: '4.3.0',
    routingTable: D158_ROUTER_V4_V3_TABLE,
    d84RoutingTable: D158_D84_ROUTER_V4_V3_TABLE,
    trueSymmetricRoutingTable: D158_TRUE_SYM_ROUTER_V4_V3_TABLE,
    fallbackCommander: D158_FALLBACK_COMMANDER,
  }),
);

export const D158_ROUTER_V4_V3_POLICY: D158RouterV4V3Policy = Object.freeze({
  routerId: 'theater_meta_router_v4_v3',
  version: '4.3.0',
  routingTable: D158_ROUTER_V4_V3_TABLE,
  d84RoutingTable: D158_D84_ROUTER_V4_V3_TABLE,
  trueSymmetricRoutingTable: D158_TRUE_SYM_ROUTER_V4_V3_TABLE,
  fallbackCommander: D158_FALLBACK_COMMANDER,
  routerDigest: D158_ROUTER_V4_V3_DIGEST,
});

export function routeTheaterV4V3(theater: string): D158RouteV4V3Resolution {
  if (Object.prototype.hasOwnProperty.call(D158_ROUTER_V4_V3_TABLE, theater)) {
    return {
      selectedCommander: D158_ROUTER_V4_V3_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D158_ROUTER_V4_V3_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D158_D84_ROUTER_V4_V3_TABLE, theater)) {
    return {
      selectedCommander: D158_D84_ROUTER_V4_V3_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D158_ROUTER_V4_V3_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D158_TRUE_SYM_ROUTER_V4_V3_TABLE, theater)) {
    return {
      selectedCommander:
        D158_TRUE_SYM_ROUTER_V4_V3_TABLE[theater as D142TrueSymmetricArenaId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D158_ROUTER_V4_V3_DIGEST,
    };
  }
  return {
    selectedCommander: D158_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D158_ROUTER_V4_V3_DIGEST,
  };
}

export function decideTheaterMetaRouterV4V3(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D158RouteV4V3Resolution } {
  const resolution = routeTheaterV4V3(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v4_v3:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v3Profile = getD113CommanderProfile('attention_memory_v3');
const v2Profile = getD113CommanderProfile('attention_memory_v2');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D158_COMMANDER_IDS: readonly D158CommanderId[] = [
  'theater_meta_router_v4',
  'theater_meta_router_v4_v3',
  'attention_memory_v2',
  'rules_baseline',
] as const;

export const D158_SHARED_COMMANDER_IDS: readonly D158SharedCommanderId[] = [
  'theater_meta_router_v4',
  'attention_memory_v2',
  'rules_baseline',
] as const;

export const D158_COMMANDER_PROFILES: Record<D158CommanderId, D158CommanderProfile> = {
  theater_meta_router_v4: {
    id: 'theater_meta_router_v4',
    label:
      'Theater Meta-Router v4 (Crossing -> rules_baseline, Ridge -> v2, Supply -> rules_baseline)',
    lineage: `D155 router v4 (${D155_ROUTER_V4_DIGEST}): crossing->rules, ridge->v2, supply->rules, fallback->rules`,
    paramCount: v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV4(obs, memory, rng).decision;
    },
  },
  theater_meta_router_v4_v3: {
    id: 'theater_meta_router_v4_v3',
    label:
      'Theater Meta-Router v4_v3 (Crossing -> rules_baseline, Ridge -> v3, Supply -> rules_baseline)',
    lineage: `D158 router v4_v3 (${D158_ROUTER_V4_V3_DIGEST}): crossing->rules, ridge->v3, supply->rules, fallback->rules`,
    paramCount: v3Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV4V3(obs, memory, rng).decision;
    },
  },
  attention_memory_v2: { ...v2Profile, id: 'attention_memory_v2' },
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
};

export function getD158CommanderProfile(id: D158CommanderId): D158CommanderProfile {
  return D158_COMMANDER_PROFILES[id];
}
