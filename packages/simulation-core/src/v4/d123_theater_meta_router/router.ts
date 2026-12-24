import {
  getD113CommanderProfile,
  hashStringHex,
} from '../d113_attention_memory_v3/index.js';
import type {
  D123CommanderId,
  D123CommanderProfile,
  D123RoutedDoctrineId,
  D123RouteResolution,
  D123RouterPolicy,
  D84CommanderDecision,
  D84CommanderMemory,
  D84LawfulObservation,
  D84TheaterId,
  D97TheaterId,
} from './types.js';

/**
 * Frozen theater specialization mapping derived strictly from Drop 116 per-theater leaders:
 * - v3_contested_ridge / contested_ridge -> attention_memory_trained (v1: 1606.0 Elo / 69.4% WR)
 * - v3_mixed_crossing / river_crossing   -> attention_memory_v2      (v2: 1543.5 Elo / 58.3% WR)
 * - v4_supply_lines / supply_lines       -> rules_baseline           (rules: 1551.1 Elo / 52.8% WR)
 * Unknown theater falls back deterministically to rules_baseline.
 */
export const D123_ROUTER_TABLE: Readonly<Record<D97TheaterId, D123RoutedDoctrineId>> = Object.freeze({
  v3_contested_ridge: 'attention_memory_trained',
  v3_mixed_crossing: 'attention_memory_v2',
  v4_supply_lines: 'rules_baseline',
});

export const D123_D84_ROUTER_TABLE: Readonly<Record<D84TheaterId, D123RoutedDoctrineId>> = Object.freeze({
  contested_ridge: 'attention_memory_trained',
  river_crossing: 'attention_memory_v2',
  supply_lines: 'rules_baseline',
});

export const D123_FALLBACK_COMMANDER: D123RoutedDoctrineId = 'rules_baseline';

export const D123_ROUTER_DIGEST: string = hashStringHex(
  JSON.stringify({
    routerId: 'theater_meta_router_v1',
    version: '1.0.0',
    routingTable: D123_ROUTER_TABLE,
    d84RoutingTable: D123_D84_ROUTER_TABLE,
    fallbackCommander: D123_FALLBACK_COMMANDER,
  }),
);

export const D123_ROUTER_POLICY: D123RouterPolicy = Object.freeze({
  routerId: 'theater_meta_router_v1',
  version: '1.0.0',
  routingTable: D123_ROUTER_TABLE,
  d84RoutingTable: D123_D84_ROUTER_TABLE,
  fallbackCommander: D123_FALLBACK_COMMANDER,
  routerDigest: D123_ROUTER_DIGEST,
});

/**
 * Resolves the routed specialist doctrine for a theater identifier.
 * Strictly deterministic, pure function of public theater metadata (fog-clean).
 */
export function routeTheater(theater: string): D123RouteResolution {
  if (Object.prototype.hasOwnProperty.call(D123_ROUTER_TABLE, theater)) {
    return {
      selectedCommander: D123_ROUTER_TABLE[theater as D97TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D123_ROUTER_DIGEST,
    };
  }
  if (Object.prototype.hasOwnProperty.call(D123_D84_ROUTER_TABLE, theater)) {
    return {
      selectedCommander: D123_D84_ROUTER_TABLE[theater as D84TheaterId],
      usedFallback: false,
      theaterKey: theater,
      routerDigest: D123_ROUTER_DIGEST,
    };
  }
  return {
    selectedCommander: D123_FALLBACK_COMMANDER,
    usedFallback: true,
    theaterKey: theater,
    routerDigest: D123_ROUTER_DIGEST,
  };
}

/**
 * Deterministic, fog-clean, zero-retraining meta-router decision function.
 * Reads only obs.theater (public theater metadata) and delegates to frozen D113 specialist.
 */
export function decideTheaterMetaRouterV1(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): { decision: D84CommanderDecision; resolution: D123RouteResolution } {
  const resolution = routeTheater(obs.theater);
  const delegate = getD113CommanderProfile(resolution.selectedCommander);
  const raw = delegate.decide(obs, memory, rng);
  return {
    decision: {
      ...raw,
      rationaleTag: `meta_router_v1:${resolution.selectedCommander}:${raw.rationaleTag}`,
    },
    resolution,
  };
}

const v1Profile = getD113CommanderProfile('attention_memory_trained');
const v2Profile = getD113CommanderProfile('attention_memory_v2');
const v3Profile = getD113CommanderProfile('attention_memory_v3');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D123_COMMANDER_PROFILES: Record<D123CommanderId, D123CommanderProfile> = {
  theater_meta_router_v1: {
    id: 'theater_meta_router_v1',
    label: 'Theater Meta-Router v1 (D123 Zero-Retrain Specialist Router)',
    lineage: `D123 router (${D123_ROUTER_DIGEST}): ridge->v1, crossing->v2, supply->rules, fallback->rules`,
    paramCount: v1Profile.paramCount + v2Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV1(obs, memory, rng).decision;
    },
  },
  attention_memory_trained: { ...v1Profile, id: 'attention_memory_trained' },
  attention_memory_v2: { ...v2Profile, id: 'attention_memory_v2' },
  attention_memory_v3: { ...v3Profile, id: 'attention_memory_v3' },
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
};

export function getD123CommanderProfile(id: D123CommanderId): D123CommanderProfile {
  return D123_COMMANDER_PROFILES[id];
}
