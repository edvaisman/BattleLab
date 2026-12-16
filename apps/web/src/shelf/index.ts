export {
  SetupShelfStore,
  SHELF_STORAGE_KEY,
  MAX_SHELF_RECIPES,
  MAX_SHELF_BYTES,
  compareSetups,
  normalizeCleanSetup,
  safeRecipeFilename,
  type ConflictPolicy,
  type SetupRecipeEntry,
  type SemanticDiffItem,
  type ShelfStorageBackend,
  type SaveRecipeResult,
  type ImportRecipeResult,
} from './SetupShelfStore.js';
export { SetupShelfView, type SetupShelfViewHooks } from './SetupShelfView.js';
