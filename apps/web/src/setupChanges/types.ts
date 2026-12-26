import type { ArmyId, GeneralMode, ScenarioV1 } from '@battlelab/scenario-schema';
import type { GameMode, Sides } from '../battleSetup.js';
import type { PlayControlMode } from '../command/TakeCommandController.js';

export type SetupRole = PlayControlMode | 'watch-3d';

export interface SetupSelection {
  map: string;
  sides: Sides;
  mode: GameMode;
  generals: [GeneralMode, GeneralMode];
  role: SetupRole;
}

export type SetupControlId =
  | 'map'
  | 'side0'
  | 'side1'
  | 'general0'
  | 'general1'
  | 'swap'
  | 'mode'
  | 'reset'
  | 'role';

export type SetupChangeRequest =
  | { kind: 'map'; map: string; controlId?: SetupControlId }
  | { kind: 'side'; side: ArmyId; roster: string; controlId?: SetupControlId }
  | { kind: 'reset-sides'; controlId?: SetupControlId }
  | { kind: 'general'; side: ArmyId; general: GeneralMode; controlId?: SetupControlId }
  | { kind: 'swap-generals'; controlId?: SetupControlId }
  | { kind: 'mode'; mode: GameMode; controlId?: SetupControlId }
  | { kind: 'role'; role: SetupRole; controlId?: SetupControlId };

export type EditDetailKind =
  | 'moved'
  | 'rotated'
  | 'resized'
  | 'pinned'
  | 'edited'
  | 'added'
  | 'removed'
  | 'conflict';

export interface FormationEditSummary {
  id: string;
  name: string;
  armyId: ArmyId;
  armyName: string;
  pinned: boolean;
  details: EditDetailKind[];
  reason?: string;
}

export interface LostEditItem {
  scope: 'formation' | 'army' | 'orders' | 'scenario';
  id?: string;
  side?: ArmyId;
  pinned?: boolean;
  label: string;
  detail: string;
}

export interface SetupTransactionHistoryEntry {
  seq: number;
  kind: SetupChangeRequest['kind'] | 'init' | 'deploy' | 'customize-sync' | 'fresh-start';
  selection: SetupSelection;
  editedCount: number;
  pinnedCount: number;
}

export interface PendingSetupChange {
  request: SetupChangeRequest;
  controlId: SetupControlId;
  title: string;
  summary: string;
  lostEdits: LostEditItem[];
  preservedSummary?: string;
  nextSelection: SetupSelection;
  nextBaseline: ScenarioV1;
  nextDraft: ScenarioV1;
  /** True when Confirm can apply nextDraft; false when the requested change itself is invalid. */
  canConfirm: boolean;
  validationErrors: string[];
}

export interface SetupTransactionState {
  selection: SetupSelection;
  /** Clean unedited validated scenario generated for `selection`. */
  baseline: ScenarioV1;
  /** Current validated draft scenario (includes all applied Deploy and Customize edits). */
  draft: ScenarioV1;
  /** Stable IDs of personally edited, pinned, or added formations relative to `baseline`. */
  editedFormationIds: string[];
  /** Stable IDs of baseline formations removed by the player in Customize. */
  removedFormationIds: string[];
  /** Pending conflicting/invalid change awaiting explicit Confirm or Cancel. */
  pending: PendingSetupChange | null;
  /** Committed setup-change history; untouched when a pending change is cancelled. */
  history: SetupTransactionHistoryEntry[];
  /** Whether setup editing/launch remains available. */
  available: boolean;
}

export interface SetupTransactionOptions {
  matchupTrial?: boolean;
}

export type SetupChangeOutcome =
  | { status: 'noop'; state: SetupTransactionState }
  | {
      status: 'applied';
      state: SetupTransactionState;
      preservedIds: string[];
      preservedPinnedCount: number;
    }
  | {
      status: 'confirm-required';
      state: SetupTransactionState;
      pending: PendingSetupChange;
    }
  | {
      status: 'invalid';
      state: SetupTransactionState;
      errors: string[];
      pending: PendingSetupChange;
    };

export interface CustomizeSyncResult {
  synced: boolean;
  state: SetupTransactionState;
  reason?: string;
}
