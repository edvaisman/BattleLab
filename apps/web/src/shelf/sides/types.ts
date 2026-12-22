import type { ArmyId, GeneralMode, ScenarioV1, UnitRole } from '@battlelab/scenario-schema';

export type SavedSideRoleMix = Record<UnitRole, number>;

export interface SavedSideSummary {
  /** Stable selector key: `<recipeId>:<sourceSide>`. */
  key: string;
  recipeId: string;
  recipeName: string;
  sourceScenarioName: string;
  sourceSide: ArmyId;
  armyName: string;
  factionId: string;
  primaryColor: string;
  secondaryColor: string;
  totalCount: number;
  groupCount: number;
  roleMix: SavedSideRoleMix;
  unitSummary: string;
  commanderLabel: string;
  generalMode?: GeneralMode;
  hasDrillOrDuty: boolean;
  hasProtection: boolean;
  hasPlatforms: boolean;
  sourceOrdersCount: number;
  excludedNotes: string[];
}

export interface SavedSideCatalog {
  entries: SavedSideSummary[];
  skippedCorrupt: number;
  storageUnavailable: boolean;
}

export interface SavedSideCompatibility {
  compatible: boolean;
  reasons: string[];
  warnings: string[];
  excluded: string[];
}

export interface RebasedFormationId {
  from: string;
  to: string;
}

export interface SavedSideTransferResult {
  ok: boolean;
  scenario?: ScenarioV1;
  summary?: SavedSideSummary;
  compatibility: SavedSideCompatibility;
  rebasedIds: RebasedFormationId[];
  preserved: string[];
  excluded: string[];
  placedCount: number;
  totalCount: number;
  reasons: string[];
}
