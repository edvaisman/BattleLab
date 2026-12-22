import {
  UNIT_CATALOG,
  serializeScenario,
  validateScenario,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { placementSlots, resolveDeployment, spawnOffsets, visitPlacement } from '@battlelab/simulation-core';
import { BattlefieldTerrain, SurfaceType, blockAt } from '@battlelab/terrain';

export interface FootprintGeometry {
  index: number;
  id: string;
  name: string;
  armyId: 0 | 1;
  x: number;
  z: number;
  facing: number;
  width: number;
  depth: number;
  frontage: number;
  rows: number;
  corners: Array<{ x: number; z: number }>;
}

export interface PlacementIssue {
  code: 'out-of-bounds' | 'building' | 'deep-water' | 'wall' | 'overlap';
  message: string;
}

export interface PlacementValidation {
  valid: boolean;
  issues: PlacementIssue[];
  footprint: FootprintGeometry;
}

export interface DeploymentCommitResult {
  ok: boolean;
  scenario?: ScenarioV1;
  errors?: string[];
}

export interface DeploymentMutationResult {
  ok: boolean;
  changed: boolean;
  validation: PlacementValidation;
}

export interface DeploymentEditorHooks {
  onCommit?: (scenario: ScenarioV1) => void;
  onCancel?: () => void;
  onChange?: (draft: ScenarioV1, dirty: boolean) => void;
}

const MAX_UNDO_STEPS = 40;
const TWO_PI = Math.PI * 2;

export function normalizeAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  return Number(a.toFixed(4));
}

export function computeFootprint(f: FormationPlacement, index: number): FootprintGeometry {
  const { width, depth, rows, cols: frontage } = placementSlots(f);
  const cos = Math.cos(f.facing);
  const sin = Math.sin(f.facing);
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const local: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  const corners = local.map(([lx, lz]) => ({
    x: Number((f.x + lx * cos + lz * sin).toFixed(2)),
    z: Number((f.z - lx * sin + lz * cos).toFixed(2)),
  }));

  return {
    index,
    id: f.id,
    name: f.name,
    armyId: f.armyId,
    x: f.x,
    z: f.z,
    facing: f.facing,
    width,
    depth,
    frontage,
    rows,
    corners,
  };
}

/** Validate on release. A transient spatial grid checks the selected group's
 * exact seeded slots against other formations, including their commander
 * adjustments. Pointer motion only redraws the outline. */
export function validateFormationPlacement(
  scenario: ScenarioV1,
  terrain: BattlefieldTerrain,
  index: number,
  candidate: FormationPlacement,
  offsets = spawnOffsets(scenario),
): PlacementValidation {
  const fp = computeFootprint(candidate, index);
  const issues: PlacementIssue[] = [];
  const flag = (code: PlacementIssue['code'], message: string) => {
    if (!issues.some((i) => i.code === code)) issues.push({ code, message: candidate.name + ' ' + message });
  };
  if (![candidate.x, candidate.z, candidate.facing, candidate.spacing ?? 1].every(Number.isFinite)) {
    flag('out-of-bounds', 'needs a valid position, spacing and facing.');
    return { valid: false, issues, footprint: fp };
  }
  const formations = [...scenario.formations];
  formations[index] = { ...candidate, pinned: true };
  const deployment = resolveDeployment({ ...scenario, formations }, terrain);
  if (deployment.edgeAdjusted.includes(candidate.id))
    flag('out-of-bounds', 'needs more space to turn at the edge of the map.');

  const radius = UNIT_CATALOG[candidate.unitType].radius;
  const cell = 2 * Math.max(...formations.map((f) => UNIT_CATALOG[f.unitType].radius)) + 0.001;
  const stride = Math.ceil(terrain.width / cell) + 4;
  const key = (x: number, z: number) =>
    Math.floor((x + terrain.halfW) / cell) + Math.floor((z + terrain.halfD) / cell) * stride;
  const selected = new Map<number, number[]>();
  visitPlacement(candidate, offsets[index], (x, z) => {
    const p = terrain.resolveObstacles(x, z, radius, candidate.z, candidate.x);
    if (p.hitObstacle) {
      if (Math.abs(x) > terrain.halfW - 8 - radius || Math.abs(z) > terrain.halfD - 8 - radius)
        flag('out-of-bounds', 'extends outside the playable area.');
      else if (blockAt(terrain.blocks, x, z, radius)) flag('building', 'overlaps a building.');
      else if (terrain.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER)
        flag('deep-water', 'extends into deep water.');
      else flag('wall', 'intersects a fortress wall.');
    }
    const k = key(x, z);
    let list = selected.get(k);
    if (!list) selected.set(k, (list = []));
    list.push(Math.fround(x), Math.fround(z));
  });
  if (issues.length) return { valid: false, issues, footprint: fp };
  for (const [j, other] of deployment.formations.entries()) {
    if (j === index) continue;
    const r = UNIT_CATALOG[other.unitType].radius;
    const close = (radius + r + 0.001) ** 2;
    const clear = visitPlacement(other, offsets[j], (x, z) => {
      const pt = terrain.resolveObstacles(x, z, r, other.z, other.x);
      const px = Math.fround(pt.x),
        pz = Math.fround(pt.z);
      const k = key(px, pz);
      for (let row = -1; row <= 1; row++)
        for (let col = -1; col <= 1; col++) {
          const list = selected.get(k + row * stride + col);
          if (!list) continue;
          for (let a = 0; a < list.length; a += 2)
            if ((px - list[a]) ** 2 + (pz - list[a + 1]) ** 2 < close) return false;
        }
    });
    if (!clear) {
      flag('overlap', 'overlaps ' + other.name + '. Leave more space between groups.');
      break;
    }
  }
  return { valid: issues.length === 0, issues, footprint: fp };
}

/** All edits stay in a private draft until the user commits. */
export class DeploymentEditorController {
  private original: ScenarioV1;
  private draft: ScenarioV1;
  private readonly terrain: BattlefieldTerrain;
  private readonly offsets: Float64Array[];
  private selectedIndex = 0;
  private undoStack: FormationPlacement[][] = [];
  private redoStack: FormationPlacement[][] = [];
  private lastRejectedValidation: PlacementValidation | null = null;

  constructor(
    scenario: ScenarioV1,
    private readonly hooks: DeploymentEditorHooks = {},
  ) {
    this.original = structuredClone(scenario);
    this.draft = structuredClone(scenario);
    const m = this.draft.mission;
    this.terrain = new BattlefieldTerrain(this.draft.terrain, m?.district, m?.expanded, m?.streets);
    this.offsets = spawnOffsets(scenario);
  }

  get selected(): number {
    return this.selectedIndex;
  }

  get isDirty(): boolean {
    return JSON.stringify(this.draft.formations) !== JSON.stringify(this.original.formations);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get lastRejection(): PlacementValidation | null {
    return this.lastRejectedValidation;
  }

  getTerrain(): BattlefieldTerrain {
    return this.terrain;
  }

  getDraftSnapshot(): ScenarioV1 {
    return structuredClone(this.draft);
  }

  getPlacements() {
    return resolveDeployment(this.draft, this.terrain).formations;
  }

  getFootprints(): FootprintGeometry[] {
    return this.getPlacements().map((f, i) => computeFootprint(f, i));
  }

  selectGroup(index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this.draft.formations.length) return false;
    this.selectedIndex = index;
    return true;
  }

  getSpawnOffsets(): Float64Array[] {
    return this.offsets;
  }

  /** Atomically apply a pre-validated batch of formation edits as one undo step. */
  applyBatchEdit(
    patches: readonly { index: number; candidate: FormationPlacement }[],
    validation: PlacementValidation,
  ): DeploymentMutationResult {
    const current = this.getPlacements();
    for (const patch of patches) {
      if (!Number.isInteger(patch.index) || !current[patch.index]) {
        throw new RangeError(`Formation index ${patch.index} out of range`);
      }
    }
    const changedPatches = patches.filter((patch) => {
      const cur = current[patch.index];
      const c = patch.candidate;
      return (
        c.x !== cur.x ||
        c.z !== cur.z ||
        c.facing !== cur.facing ||
        c.spacing !== cur.spacing ||
        c.shape !== cur.shape
      );
    });
    if (!changedPatches.length) {
      this.lastRejectedValidation = null;
      return { ok: validation.valid, changed: false, validation };
    }
    if (!validation.valid) {
      this.lastRejectedValidation = validation;
      return { ok: false, changed: false, validation };
    }

    this.undoStack.push(structuredClone(this.draft.formations));
    if (this.undoStack.length > MAX_UNDO_STEPS) this.undoStack.shift();
    this.redoStack.length = 0;
    for (const patch of changedPatches) {
      this.draft.formations[patch.index] = { ...patch.candidate, pinned: true };
    }
    this.lastRejectedValidation = null;
    this.hooks.onChange?.(this.getDraftSnapshot(), this.isDirty);
    return { ok: true, changed: true, validation };
  }

  private applyFormationEdit(
    index: number,
    mutator: (f: FormationPlacement) => void,
  ): DeploymentMutationResult {
    const current = this.getPlacements()[index];
    if (!current) {
      throw new RangeError(`Formation index ${index} out of range`);
    }
    const candidate = structuredClone(current);
    mutator(candidate);

    const noOp =
      candidate.x === current.x &&
      candidate.z === current.z &&
      candidate.facing === current.facing &&
      candidate.spacing === current.spacing &&
      candidate.shape === current.shape;

    const validation = validateFormationPlacement(this.draft, this.terrain, index, candidate, this.offsets);
    if (noOp) {
      this.lastRejectedValidation = null;
      return { ok: validation.valid, changed: false, validation };
    }
    if (!validation.valid) {
      this.lastRejectedValidation = validation;
      return { ok: false, changed: false, validation };
    }

    this.undoStack.push(structuredClone(this.draft.formations));
    if (this.undoStack.length > MAX_UNDO_STEPS) this.undoStack.shift();
    this.redoStack.length = 0;
    // Retain the position the player chose when a general changes style.
    this.draft.formations[index] = { ...candidate, pinned: true };
    this.lastRejectedValidation = null;
    this.hooks.onChange?.(this.getDraftSnapshot(), this.isDirty);
    return { ok: true, changed: true, validation };
  }

  moveGroup(index: number, x: number, z: number): DeploymentMutationResult {
    return this.applyFormationEdit(index, (f) => {
      f.x = Number(x.toFixed(2));
      f.z = Number(z.toFixed(2));
    });
  }

  nudgeGroup(index: number, dx: number, dz: number): DeploymentMutationResult {
    const cur = this.getPlacements()[index];
    return this.moveGroup(index, (cur?.x ?? 0) + dx, (cur?.z ?? 0) + dz);
  }

  rotateGroup(index: number, deltaRad: number): DeploymentMutationResult {
    return this.applyFormationEdit(index, (f) => {
      f.facing = normalizeAngle(f.facing + deltaRad);
    });
  }

  resizeFrontage(
    index: number,
    nextSpacing: number,
    nextShape?: FormationPlacement['shape'],
  ): DeploymentMutationResult {
    return this.applyFormationEdit(index, (f) => {
      f.spacing = Number(Math.max(0.9, Math.min(1.5, nextSpacing)).toFixed(2));
      if (nextShape) f.shape = nextShape;
    });
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(structuredClone(this.draft.formations));
    this.draft.formations = prev;
    this.lastRejectedValidation = null;
    this.hooks.onChange?.(this.getDraftSnapshot(), this.isDirty);
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(structuredClone(this.draft.formations));
    this.draft.formations = next;
    this.lastRejectedValidation = null;
    this.hooks.onChange?.(this.getDraftSnapshot(), this.isDirty);
    return true;
  }

  resetToUnedited(): boolean {
    if (!this.isDirty) return false;
    this.undoStack.push(structuredClone(this.draft.formations));
    this.redoStack.length = 0;
    this.draft.formations = structuredClone(this.original.formations);
    this.lastRejectedValidation = null;
    this.hooks.onChange?.(this.getDraftSnapshot(), false);
    return true;
  }

  exportDraftJson(): string {
    return serializeScenario(this.draft);
  }

  commit(): DeploymentCommitResult {
    const checked = validateScenario(this.draft);
    if (!checked.ok || !checked.value) {
      return { ok: false, errors: checked.errors };
    }
    const committed = structuredClone(checked.value);
    this.original = structuredClone(committed);
    this.draft = structuredClone(committed);
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.hooks.onCommit?.(committed);
    return { ok: true, scenario: committed };
  }

  requestCancel(confirmDiscard?: () => boolean): { cancelled: boolean; needsConfirmation: boolean } {
    if (this.isDirty) {
      const ok = confirmDiscard ? confirmDiscard() : false;
      if (!ok) return { cancelled: false, needsConfirmation: true };
    }
    this.draft = structuredClone(this.original);
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.lastRejectedValidation = null;
    this.hooks.onCancel?.();
    return { cancelled: true, needsConfirmation: false };
  }
}
