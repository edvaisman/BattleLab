import type { FormationPlacement } from '@battlelab/scenario-schema';
import { computeFootprint, type PlacementValidation } from '../DeploymentEditorController.js';
import {
  computeSelectionPivot,
  computeSetPreview,
  rotateFormationsAroundPivot,
  translateFormations,
} from './geometry.js';
import type {
  BatchFormationPatch,
  DeploymentSetHost,
  GroupPlacementPreview,
  SetMutationResult,
  SetPivot,
  SetPlacementValidation,
  SetSelectionChange,
} from './types.js';
import { validateFormationSetPlacement } from './validateSet.js';

/**
 * Coordinates same-side multi-selection (keyed by stable formation IDs) and
 * atomic multi-group transforms committed as one history step.
 */
export class DeploymentSetController {
  private selectedIds: string[] = [];
  private primaryId: string | null = null;
  private multiSelectMode = false;
  private lastSetRejection: SetPlacementValidation | null = null;

  constructor(private readonly host: DeploymentSetHost) {
    this.reconcileSelection();
  }

  getSelectedIds(): readonly string[] {
    return this.selectedIds;
  }

  getSelectedIndices(): number[] {
    const placements = this.host.getPlacements();
    const idToIndex = new Map<string, number>();
    for (let i = 0; i < placements.length; i++) idToIndex.set(placements[i].id, i);
    const out: number[] = [];
    for (const id of this.selectedIds) {
      const idx = idToIndex.get(id);
      if (idx !== undefined) out.push(idx);
    }
    return out;
  }

  getSelectedSide(): 0 | 1 | null {
    const placements = this.host.getPlacements();
    const id = this.primaryId ?? this.selectedIds[0];
    if (!id) return null;
    const found = placements.find((f) => f.id === id);
    return found ? found.armyId : null;
  }

  getPrimaryId(): string | null {
    return this.primaryId;
  }

  getPrimaryIndex(): number {
    const placements = this.host.getPlacements();
    if (this.primaryId) {
      const idx = placements.findIndex((f) => f.id === this.primaryId);
      if (idx >= 0) return idx;
    }
    return placements.length ? Math.min(Math.max(0, this.host.selected), placements.length - 1) : -1;
  }

  get isMultiSelected(): boolean {
    return this.selectedIds.length > 1;
  }

  get isMultiSelectMode(): boolean {
    return this.multiSelectMode;
  }

  setMultiSelectMode(on: boolean): void {
    this.multiSelectMode = on;
  }

  get lastRejection(): SetPlacementValidation | null {
    return this.lastSetRejection;
  }

  getPivot(): SetPivot | null {
    const placements = this.host.getPlacements();
    const members = this.selectedIds
      .map((id) => placements.find((f) => f.id === id))
      .filter((f): f is FormationPlacement => Boolean(f));
    return computeSelectionPivot(members);
  }

  /** Keep selected IDs valid after undo, redo, reset, or draft changes. */
  reconcileSelection(): void {
    const placements = this.host.getPlacements();
    if (!placements.length) {
      this.selectedIds = [];
      this.primaryId = null;
      return;
    }
    const validIds = new Set(placements.map((f) => f.id));
    this.selectedIds = this.selectedIds.filter((id) => validIds.has(id));
    if (!this.selectedIds.length) {
      const fallbackIdx = Math.min(Math.max(0, this.host.selected), placements.length - 1);
      const fallback = placements[fallbackIdx];
      this.selectedIds = [fallback.id];
      this.primaryId = fallback.id;
    } else if (!this.primaryId || !this.selectedIds.includes(this.primaryId)) {
      this.primaryId = this.selectedIds[0];
    }
    const side = this.getSelectedSide();
    if (side !== null) {
      this.selectedIds = this.selectedIds.filter((id) => {
        const f = placements.find((p) => p.id === id);
        return f !== undefined && f.armyId === side;
      });
      if (!this.selectedIds.length) {
        const fallback = placements[Math.min(Math.max(0, this.host.selected), placements.length - 1)];
        this.selectedIds = [fallback.id];
        this.primaryId = fallback.id;
      } else if (!this.primaryId || !this.selectedIds.includes(this.primaryId)) {
        this.primaryId = this.selectedIds[0];
      }
    }
    const primaryIdx = this.getPrimaryIndex();
    if (primaryIdx >= 0) this.host.selectGroup(primaryIdx);
  }

  private resolveTarget(idOrIndex: string | number): { index: number; formation: FormationPlacement } | null {
    const placements = this.host.getPlacements();
    if (typeof idOrIndex === 'number') {
      if (!Number.isInteger(idOrIndex) || idOrIndex < 0 || idOrIndex >= placements.length) return null;
      return { index: idOrIndex, formation: placements[idOrIndex] };
    }
    const idx = placements.findIndex((f) => f.id === idOrIndex);
    if (idx < 0) return null;
    return { index: idx, formation: placements[idx] };
  }

  selectSingle(idOrIndex: string | number): SetSelectionChange {
    const target = this.resolveTarget(idOrIndex);
    if (!target) {
      return {
        ok: false,
        reason: 'not-found',
        message: 'Formation not found.',
        selectedIds: this.selectedIds,
        primaryId: this.primaryId,
      };
    }
    this.selectedIds = [target.formation.id];
    this.primaryId = target.formation.id;
    this.host.selectGroup(target.index);
    return {
      ok: true,
      selectedIds: this.selectedIds,
      primaryId: this.primaryId,
    };
  }

  toggleMember(idOrIndex: string | number): SetSelectionChange {
    this.reconcileSelection();
    const target = this.resolveTarget(idOrIndex);
    if (!target) {
      return {
        ok: false,
        reason: 'not-found',
        message: 'Formation not found.',
        selectedIds: this.selectedIds,
        primaryId: this.primaryId,
      };
    }

    const currentSide = this.getSelectedSide();
    if (currentSide !== null && target.formation.armyId !== currentSide) {
      const armyName = this.host.getDraftSnapshot().armies[currentSide].name;
      return {
        ok: false,
        reason: 'different-side',
        message: `Multi-select stays on ${armyName}. Switch to single select to pick the other side.`,
        selectedIds: this.selectedIds,
        primaryId: this.primaryId,
      };
    }

    const existing = this.selectedIds.indexOf(target.formation.id);
    if (existing >= 0) {
      if (this.selectedIds.length === 1) {
        return {
          ok: false,
          reason: 'last-selected',
          message: 'Keep at least one group selected.',
          selectedIds: this.selectedIds,
          primaryId: this.primaryId,
        };
      }
      this.selectedIds = this.selectedIds.filter((id) => id !== target.formation.id);
      if (this.primaryId === target.formation.id) {
        this.primaryId = this.selectedIds[0];
        this.host.selectGroup(this.getPrimaryIndex());
      }
      return {
        ok: true,
        selectedIds: this.selectedIds,
        primaryId: this.primaryId,
      };
    }

    this.selectedIds = [...this.selectedIds, target.formation.id];
    if (!this.primaryId) {
      this.primaryId = target.formation.id;
      this.host.selectGroup(target.index);
    }
    return {
      ok: true,
      selectedIds: this.selectedIds,
      primaryId: this.primaryId,
    };
  }

  selectAllOnSide(side?: 0 | 1): SetSelectionChange {
    this.reconcileSelection();
    const targetSide = side ?? this.getSelectedSide() ?? 0;
    const placements = this.host.getPlacements();
    const matching = placements.filter((f) => f.armyId === targetSide);
    if (!matching.length) {
      return {
        ok: false,
        reason: 'not-found',
        message: 'No formations found on that side.',
        selectedIds: this.selectedIds,
        primaryId: this.primaryId,
      };
    }
    this.selectedIds = matching.map((f) => f.id);
    if (!this.primaryId || !this.selectedIds.includes(this.primaryId)) {
      this.primaryId = this.selectedIds[0];
    }
    const primaryIdx = this.getPrimaryIndex();
    if (primaryIdx >= 0) this.host.selectGroup(primaryIdx);
    return {
      ok: true,
      selectedIds: this.selectedIds,
      primaryId: this.primaryId,
    };
  }

  clearToPrimary(): SetSelectionChange {
    this.reconcileSelection();
    this.multiSelectMode = false;
    if (this.primaryId) {
      this.selectedIds = [this.primaryId];
      const primaryIdx = this.getPrimaryIndex();
      if (primaryIdx >= 0) this.host.selectGroup(primaryIdx);
    }
    return {
      ok: true,
      selectedIds: this.selectedIds,
      primaryId: this.primaryId,
    };
  }

  previewTranslate(dx: number, dz: number): GroupPlacementPreview[] {
    return computeSetPreview(this.host.getPlacements(), this.selectedIds, { dx, dz });
  }

  previewRotate(deltaRad: number): GroupPlacementPreview[] {
    return computeSetPreview(this.host.getPlacements(), this.selectedIds, {
      deltaRad,
      pivot: this.getPivot() ?? undefined,
    });
  }

  private toHostValidation(validation: SetPlacementValidation): PlacementValidation {
    const primaryIdx = this.getPrimaryIndex();
    const primaryFootprint =
      validation.footprints.find((fp) => fp.index === primaryIdx) ??
      validation.footprints[0] ??
      computeFootprint(this.host.getPlacements()[Math.max(0, primaryIdx)], Math.max(0, primaryIdx));
    return {
      valid: validation.valid,
      issues: validation.issues.map(({ code, message }) => ({ code, message })),
      footprint: primaryFootprint,
    };
  }

  private commitPatches(patches: BatchFormationPatch[]): SetMutationResult {
    const placements = this.host.getPlacements();
    const scenario = this.host.getDraftSnapshot();
    const terrain = this.host.getTerrain();
    const offsets = this.host.getSpawnOffsets();

    if (!patches.length) {
      const emptyValidation: SetPlacementValidation = {
        valid: true,
        issues: [],
        footprints: [],
        pivot: null,
      };
      return { ok: true, changed: false, affectedIds: [], validation: emptyValidation };
    }

    const validation = validateFormationSetPlacement(scenario, terrain, patches, offsets, placements);
    const affectedIds = patches
      .filter((p) => {
        const cur = placements[p.index];
        return (
          cur !== undefined &&
          (p.candidate.x !== cur.x ||
            p.candidate.z !== cur.z ||
            p.candidate.facing !== cur.facing ||
            p.candidate.spacing !== cur.spacing ||
            p.candidate.shape !== cur.shape)
        );
      })
      .map((p) => p.id);

    const hostResult = this.host.applyBatchEdit(
      patches.map(({ index, candidate }) => ({ index, candidate })),
      this.toHostValidation(validation),
    );

    if (!hostResult.ok) {
      this.lastSetRejection = validation;
      return { ok: false, changed: false, affectedIds: [], validation };
    }

    this.lastSetRejection = null;
    return {
      ok: true,
      changed: hostResult.changed,
      affectedIds: hostResult.changed ? affectedIds : [],
      validation,
    };
  }

  translateSelection(dx: number, dz: number): SetMutationResult {
    this.reconcileSelection();
    return this.commitPatches(translateFormations(this.host.getPlacements(), this.selectedIds, dx, dz));
  }

  moveSelectionTo(pivotX: number, pivotZ: number): SetMutationResult {
    this.reconcileSelection();
    const pivot = this.getPivot();
    if (!pivot || !Number.isFinite(pivotX) || !Number.isFinite(pivotZ)) {
      return this.commitPatches(translateFormations(this.host.getPlacements(), this.selectedIds, NaN, NaN));
    }
    return this.translateSelection(pivotX - pivot.x, pivotZ - pivot.z);
  }

  nudgeSelection(dx: number, dz: number): SetMutationResult {
    return this.translateSelection(dx, dz);
  }

  rotateSelection(deltaRad: number): SetMutationResult {
    this.reconcileSelection();
    const pivot = this.getPivot() ?? undefined;
    return this.commitPatches(
      rotateFormationsAroundPivot(this.host.getPlacements(), this.selectedIds, deltaRad, pivot),
    );
  }
}
