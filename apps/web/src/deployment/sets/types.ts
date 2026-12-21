import type { FormationPlacement, ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattlefieldTerrain } from '@battlelab/terrain';
import type {
  DeploymentMutationResult,
  FootprintGeometry,
  PlacementIssue,
  PlacementValidation,
} from '../DeploymentEditorController.js';

export interface SetPivot {
  x: number;
  z: number;
}

export interface BatchFormationPatch {
  index: number;
  id: string;
  candidate: FormationPlacement;
}

export interface GroupPlacementPreview {
  index: number;
  id: string;
  x: number;
  z: number;
  facing: number;
  corners: Array<{ x: number; z: number }>;
}

export interface SetPlacementIssue extends PlacementIssue {
  formationId: string;
  formationName: string;
  blockerId?: string;
  blockerName?: string;
}

export interface SetPlacementValidation {
  valid: boolean;
  issues: SetPlacementIssue[];
  footprints: FootprintGeometry[];
  pivot: SetPivot | null;
}

export interface SetSelectionChange {
  ok: boolean;
  reason?: 'not-found' | 'different-side' | 'last-selected';
  message?: string;
  selectedIds: readonly string[];
  primaryId: string | null;
}

export interface SetMutationResult {
  ok: boolean;
  changed: boolean;
  affectedIds: string[];
  validation: SetPlacementValidation;
}

/** Narrow host contract so multi-group logic can run headlessly without DOM or UI coupling. */
export interface DeploymentSetHost {
  getDraftSnapshot(): ScenarioV1;
  getPlacements(): FormationPlacement[];
  getTerrain(): BattlefieldTerrain;
  getSpawnOffsets(): Float64Array[];
  readonly selected: number;
  selectGroup(index: number): boolean;
  applyBatchEdit(
    patches: readonly { index: number; candidate: FormationPlacement }[],
    validation: PlacementValidation,
  ): DeploymentMutationResult;
}
