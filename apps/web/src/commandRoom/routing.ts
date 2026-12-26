import type { AiDoctrine, CommandRoomMode, TrueSymmetricArenaId } from './types.js';
import {
  type D84Theater, getDoctrineWeightDigest, resolveTheaterMetaRouter,
  resolveTheaterMetaRouterV2, resolveTheaterMetaRouterV3Hybrid, resolveTheaterMetaRouterV4,
} from './neuralModels.js';

/** Use the physical arena for observations, policy selection and saved results. */
export function sessionTheater(mode: CommandRoomMode, arena?: TrueSymmetricArenaId): D84Theater {
  if (arena === 'v4_true_symmetric_crossing') return 'river_crossing';
  if (arena === 'v4_true_symmetric_supply') return 'supply_lines';
  if (arena === 'v4_true_symmetric_ridge') return 'contested_ridge';
  if (mode === 'rescue') return 'river_crossing';
  if (mode === 'campaign' || mode === 'puzzle') return 'supply_lines';
  return 'contested_ridge';
}

export function routeFor(doctrine: AiDoctrine, mode: CommandRoomMode, arena?: TrueSymmetricArenaId) {
  const theater = sessionTheater(mode, arena);
  switch (doctrine) {
    case 'theater_meta_router_v1': return resolveTheaterMetaRouter(theater);
    case 'theater_meta_router_v2': return resolveTheaterMetaRouterV2(theater);
    case 'theater_meta_router_v3_hybrid': return resolveTheaterMetaRouterV3Hybrid(arena ?? theater);
    case 'theater_meta_router_v4': return resolveTheaterMetaRouterV4(arena ?? theater);
    default: return {
      resolvedDoctrine: doctrine,
      weightDigest: getDoctrineWeightDigest(doctrine, theater),
      paramCount: doctrine === 'scripted' ? 0 as const : doctrine === 'distilled_v3' ? 275 as const : 495 as const,
      label: {
        neural_nemesis: 'Neural Nemesis (D84 495p)',
        distilled_v3: 'Distilled v3 (D93 275p)',
        attention_v2: 'Attention v2 (D97 495p)',
        attention_memory_v3: 'Attention v3 (D113 495p)',
        scripted: 'Scripted (0p)',
      }[doctrine],
    };
  }
}
