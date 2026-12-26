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
  D154_ROUTER_V3_PLUS_DIGEST,
  decideTheaterMetaRouterV3Plus,
} from '../d154_replication_and_router_v3_plus/router.js';
import type {
  D155CommanderId,
  D155CommanderProfile,
  D155RouteResolution,
  D155RouterPolicy,
  D155RouterV4DoctrineId,
} from './types.js';

/**
 * Nash-dominant Theater Meta-Router v4 (zero v1):
 * - Crossing (`v3_mixed_crossing` / `river_crossing` / `v4_true_symmetric_crossing`) -> `rules_baseline`
 * - Ridge (`v3_contested_ridge` / `contested_ridge` / `v4_true_symmetric_ridge`) -> `attention_memory_v2`
 * - Supply (`v4_supply_lines` / `supply_lines` / `v4_true_symmetric_supply`) -> `rules_baseline`
 * Unknown theater falls back deterministically to `rules_baseline`.
 */
export const D155_ROUTER_V4_TABLE: Readonly<Record<D97TheaterId, D155RouterV4DoctrineId>> =
  Object.freeze({
    v3_contested_ridge: 'attention_memory_v2',
    v3_mixed_crossing: 'rules_baseline',
    v4_supply_lines: 'rules_baseline',
  });

export const D155_D84_ROUTER_V4_TABLE: Readonly<Record<D84TheaterId, D155RouterV4DoctrineId>> =
  Object.freeze({
    contested_ridge: 'attention_memory_v2',
    river_crossing: 'rules_baseline',
    supply_lines: 'rules_baseline',
  });

export const D155_TRUE_SYM_ROUTER_V4_TABLE: Readonly<
  Record<D142TrueSymmetricArenaId, D155RouterV4DoctrineId>
> = Object.freeze({
  v4_true_symmetric_ridge: 'attention_memory_v2',
  v4_true_symmetric_crossing: 'rules_baseline',
  v4_true_symmetric_supply: 'rules_baseline',
});

export const D155_FALLBACK_COMMANDER: D155RouterV4DoctrineId = 'rules_baseline';

export const D155_ROUTER_V4_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v4',
    version: '4.0.0',
    routingTable: D155_ROUTER_V4_TABLE,
    d84RoutingTable: D155_D84_ROUTER_V4_TABLE,
    trueSymmetricRoutingTable: D155_TRUE_SYM_ROUTER_V4_TABLE,
    fallbackCommander: D155_FALLBACK_COMMANDER,
  }),
);

export const D155_ROUTER_V4_POLICY: D155RouterPolicy = Object.freeze({
  routerId: 'theater_meta_router_v4',
  version: '4.0.0',
  routingTable: D155_ROUTER_V4_TABLE,
  d84RoutingTable: D155_D84_ROUTER_V4_TABLE,
  trueSymmetricRoutingTable: D155_TRUE_SYM_ROUTER_V4_TABLE,
  fallbackCommander: D155_FALLBACK_COMMANDER,
  routerDigest: D155_ROUTER_V4_DIGEST,
});

export function routeTheaterV4(theater: string): D155RouteResolution {
  if (Object.prototype.hasOwnProperty.call(D155_ROUTER_V4_TABLE, theater)) {
    return {
      selectedCommander: D155_ROUTER_V4_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D155_ROUTER_V4_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D155_D84_ROUTER_V4_TABLE, theater)) {
    return {
      selectedCommander: D155_D84_ROUTER_V4_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D155_ROUTER_V4_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D155_TRUE_SYM_ROUTER_V4_TABLE, theater)) {
    return {
      selectedCommander:
        D155_TRUE_SYM_ROUTER_V4_TABLE[theater as D142TrueSymmetricArenaId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D155_ROUTER_V4_DIGEST,
    };
  }
  return {
    selectedCommander: D155_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D155_ROUTER_V4_DIGEST,
  };
}

export function decideTheaterMetaRouterV4(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D155RouteResolution } {
  const resolution = routeTheaterV4(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v4:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v2Profile = getD113CommanderProfile('attention_memory_v2');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D155_COMMANDER_IDS: readonly D155CommanderId[] = [
  'theater_meta_router_v4',
  'rules_baseline',
  'theater_meta_router_v3_plus',
  'attention_memory_v2',
] as const;

export const D155_COMMANDER_PROFILES: Record<D155CommanderId, D155CommanderProfile> = {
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
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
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
  attention_memory_v2: { ...v2Profile, id: 'attention_memory_v2' },
};

export function getD155CommanderProfile(id: D155CommanderId): D155CommanderProfile {
  return D155_COMMANDER_PROFILES[id];
}
