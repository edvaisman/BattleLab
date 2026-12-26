import type { ScenarioV1 } from '@battlelab/scenario-schema';
import type { D97TheaterId } from '../d113_attention_memory_v3/index.js';
import {
  buildD135Scenario,
  resolveLogicalTheater,
} from '../d135_seat_bias_audit/arenas.js';
import { trueSymmetricRidge } from '../d138_ridge_symmetry_fix/arenas.js';
import type { D141TournamentArenaId } from './types.js';

export function buildD141Scenario(
  arena: D141TournamentArenaId,
  seed: number,
): ScenarioV1 {
  if (arena === 'v4_true_symmetric_ridge') {
    return trueSymmetricRidge(seed);
  }
  return buildD135Scenario(arena, seed);
}

export function resolveD141LogicalTheater(
  arena: D141TournamentArenaId,
): D97TheaterId {
  if (arena === 'v4_true_symmetric_ridge') {
    return resolveLogicalTheater('v4_symmetric_ridge');
  }
  return resolveLogicalTheater(arena);
}
