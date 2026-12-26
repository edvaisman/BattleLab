import {
  getD113CommanderProfile,
  hashStringHex,
} from '../d113_attention_memory_v3/index.js';
import {
  D123_ROUTER_POLICY,
  decideTheaterMetaRouterV1,
} from '../d123_theater_meta_router/index.js';
import type {
  D130CommanderId,
  D130CommanderProfile,
  D130RoutedDoctrineId,
  D130RouteResolution,
  D130RouterPolicy,
  D84CommanderDecision,
  D84CommanderMemory,
  D84LawfulObservation,
  D84TheaterId,
  D97TheaterId,
} from './types.js';

/**
 * 2-Model Theater Router v2 policy derived from Drop 127's 12-seed pooled meta-analysis:
 * - Rejected `attention_memory_trained` (v1: 42.6% WR, 1466.00 Elo) is dropped completely.
 * - `v3_contested_ridge` / `contested_ridge` -> `attention_memory_v3` (56.0% WR among non-rejected)
 * - `v3_mixed_crossing`  / `river_crossing`  -> `attention_memory_v2` (58.3% WR)
 * - `v4_supply_lines`    / `supply_lines`    -> `attention_memory_v2` (60.7% WR)
 * Unknown theater falls back deterministically to `rules_baseline`.
 */
export const D130_ROUTER_V2_TABLE: Readonly<Record<D97TheaterId, D130RoutedDoctrineId>> =
  Object.freeze({
    v3_contested_ridge: 'attention_memory_v3',
    v3_mixed_crossing: 'attention_memory_v2',
    v4_supply_lines: 'attention_memory_v2',
  });

export const D130_D84_ROUTER_V2_TABLE: Readonly<Record<D84TheaterId, D130RoutedDoctrineId>> =
  Object.freeze({
    contested_ridge: 'attention_memory_v3',
    river_crossing: 'attention_memory_v2',
    supply_lines: 'attention_memory_v2',
  });

export const D130_FALLBACK_COMMANDER: D130RoutedDoctrineId = 'rules_baseline';

export const D130_ROUTER_V2_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v2',
    version: '2.0.0',
    routingTable: D130_ROUTER_V2_TABLE,
    d84RoutingTable: D130_D84_ROUTER_V2_TABLE,
    fallbackCommander: D130_FALLBACK_COMMANDER,
  }),
);

export const D130_ROUTER_V2_POLICY: D130RouterPolicy = Object.freeze({
  routerId: 'theater_meta_router_v2',
  version: '2.0.0',
  routingTable: D130_ROUTER_V2_TABLE,
  d84RoutingTable: D130_D84_ROUTER_V2_TABLE,
  fallbackCommander: D130_FALLBACK_COMMANDER,
  routerDigest: D130_ROUTER_V2_DIGEST,
});

/**
 * Resolves the routed specialist doctrine for a theater identifier.
 * Strictly deterministic, pure function of public theater metadata (fog-clean).
 */
export function routeTheaterV2(theater: string): D130RouteResolution {
  if (Object.prototype.hasOwnProperty.call(D130_ROUTER_V2_TABLE, theater)) {
    return {
      selectedCommander: D130_ROUTER_V2_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D130_ROUTER_V2_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D130_D84_ROUTER_V2_TABLE, theater)) {
    return {
      selectedCommander: D130_D84_ROUTER_V2_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D130_ROUTER_V2_DIGEST,
    };
  }
  return {
    selectedCommander: D130_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D130_ROUTER_V2_DIGEST,
  };
}

/**
 * Deterministic, fog-clean, zero-retraining 2-model meta-router v2 decision function.
 * Reads only obs.theater (public theater metadata) and delegates to frozen v3/v2 specialist.
 */
export function decideTheaterMetaRouterV2(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D130RouteResolution } {
  const resolution = routeTheaterV2(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v2:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v1Profile = getD113CommanderProfile('attention_memory_trained');
const v2Profile = getD113CommanderProfile('attention_memory_v2');
const v3Profile = getD113CommanderProfile('attention_memory_v3');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D130_COMMANDER_PROFILES: Record<D130CommanderId, D130CommanderProfile> = {
  theater_meta_router_v2: {
    id: 'theater_meta_router_v2',
    label: 'Theater Meta-Router v2 (2-Model: v3 Ridge / v2 Crossing & Supply)',
    lineage: `D130 router v2 (${D130_ROUTER_V2_DIGEST}): ridge->v3, crossing->v2, supply->v2, fallback->rules`,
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
  theater_meta_router_v1: {
    id: 'theater_meta_router_v1',
    label: 'Theater Meta-Router v1 (D123 Control: v1 Ridge / v2 Crossing / rules Supply)',
    lineage: `D123 router v1 (${D123_ROUTER_POLICY.routerDigest}): ridge->v1, crossing->v2, supply->rules, fallback->rules`,
    paramCount: v1Profile.paramCount + v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV1(obs, memory, rng).decision;
    },
  },
};

export function getD130CommanderProfile(id: D130CommanderId): D130CommanderProfile {
  return D130_COMMANDER_PROFILES[id];
}
