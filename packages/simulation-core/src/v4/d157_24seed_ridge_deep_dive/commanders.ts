import { getD113CommanderProfile } from '../d113_attention_memory_v3/index.js';
import {
  D130_ROUTER_V2_DIGEST,
  decideTheaterMetaRouterV2,
} from '../d130_router_v2_tournament/router.js';
import type { D157CommanderId, D157CommanderProfile } from './types.js';

const v2Profile = getD113CommanderProfile('attention_memory_v2');
const v3Profile = getD113CommanderProfile('attention_memory_v3');
const rulesProfile = getD113CommanderProfile('rules_baseline');

export const D157_ROUTER_V2_DIGEST = D130_ROUTER_V2_DIGEST;

export const D157_COMMANDER_IDS: readonly D157CommanderId[] = [
  'attention_memory_v2',
  'attention_memory_v3',
  'theater_meta_router_v2',
  'rules_baseline',
] as const;

export const D157_COMMANDER_PROFILES: Record<D157CommanderId, D157CommanderProfile> = {
  attention_memory_v2: { ...v2Profile, id: 'attention_memory_v2' },
  attention_memory_v3: { ...v3Profile, id: 'attention_memory_v3' },
  theater_meta_router_v2: {
    id: 'theater_meta_router_v2',
    label:
      'Theater Meta-Router v2 (Ridge -> v3, Crossing -> v2, Supply -> v2, fallback -> rules_baseline)',
    lineage: `D130 router v2 (${D130_ROUTER_V2_DIGEST}): ridge->v3, crossing->v2, supply->v2, fallback->rules`,
    paramCount: v3Profile.paramCount,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      return decideTheaterMetaRouterV2(obs, memory, rng).decision;
    },
  },
  rules_baseline: { ...rulesProfile, id: 'rules_baseline' },
};

export function getD157CommanderProfile(id: D157CommanderId): D157CommanderProfile {
  return D157_COMMANDER_PROFILES[id];
}
