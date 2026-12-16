import {
  UNIT_CATALOG,
  serializeScenario,
  validateScenario,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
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
const MAX_SAMPLE_POINTS = 64;
const TWO_PI = Math.PI * 2;

export function normalizeAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  return Number(a.toFixed(4));
}

export function computeFootprint(f: FormationPlacement, index: number): FootprintGeometry {
  const unit = UNIT_CATALOG[f.unitType];
  const baseSpacing = unit?.visual.isMounted ? 2.4 : 1.45;
  const spacing = Math.max(0.8, Math.min(4.0, f.spacing ?? baseSpacing));
  const aspect = f.shape === 'column' ? 0.45 : f.shape === 'square' ? 1.0 : f.shape === 'loose' ? 2.2 : 1.8;
  const frontage = Math.max(1, Math.min(f.count, Math.round(Math.sqrt(f.count * aspect))));
  const rows = Math.max(1, Math.ceil(f.count / frontage));
  const width = Math.max(2, (frontage - 1) * spacing + spacing);
  const depth = Math.max(2, (rows - 1) * spacing + spacing);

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
    x: Number((f.x + lx * cos - lz * sin).toFixed(2)),
    z: Number((f.z + lx * sin + lz * cos).toFixed(2)),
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

/** Sample actual spawned member coordinates in O(min(count, 64)) so even 10k
 * footprints validate smoothly with zero quadratic per-frame work. */
function sampleMemberCoords(f: FormationPlacement, fp: FootprintGeometry): Array<{ x: number; z: number }> {
  const unit = UNIT_CATALOG[f.unitType];
  const spacing = Math.max(0.8, Math.min(4.0, f.spacing ?? (unit?.visual.isMounted ? 2.4 : 1.45)));
  const cos = Math.cos(f.facing);
  const sin = Math.sin(f.facing);
  const pts: Array<{ x: number; z: number }> = [{ x: f.x, z: f.z }];

  const total = f.count;
  const stride = Math.max(1, Math.ceil(total / MAX_SAMPLE_POINTS));
  for (let i = 0; i < total; i += stride) {
    const col = i % fp.frontage;
    const row = Math.floor(i / fp.frontage);
    const lx = (col - (fp.frontage - 1) * 0.5) * spacing;
    const lz = (row - (fp.rows - 1) * 0.5) * spacing;
    pts.push({
      x: f.x + lx * cos - lz * sin,
      z: f.z + lx * sin + lz * cos,
    });
  }
  for (const c of fp.corners) pts.push(c);
  return pts;
}

export function validateFormationPlacement(
  scenario: ScenarioV1,
  terrain: BattlefieldTerrain,
  index: number,
  candidate: FormationPlacement,
): PlacementValidation {
  const fp = computeFootprint(candidate, index);
  const issues: PlacementIssue[] = [];
  const pts = sampleMemberCoords(candidate, fp);
  const margin = 2;

  let outOfBounds = false;
  let inBuilding = false;
  let inDeepWater = false;
  let hitsWall = false;

  for (const pt of pts) {
    if (Math.abs(pt.x) > terrain.halfW - margin || Math.abs(pt.z) > terrain.halfD - margin) {
      outOfBounds = true;
    }
    if (terrain.getSurfaceAt(pt.x, pt.z) === SurfaceType.DEEP_WATER) {
      inDeepWater = true;
    }
    if (terrain.blocks.length && blockAt(terrain.blocks, pt.x, pt.z, 0.8)) {
      inBuilding = true;
    }
    if (terrain.enclosure) {
      const enc = terrain.enclosure;
      const onFrontWall =
        Math.abs(pt.z - terrain.fortLineZ) < 2.2 &&
        Math.abs(pt.x) <= enc.halfSpan + 1.5 &&
        Math.abs(pt.x) > 8;
      const onSideWall =
        Math.abs(Math.abs(pt.x) - enc.halfSpan) < 2.2 &&
        pt.z >= enc.rearZ - 1.5 &&
        pt.z <= terrain.fortLineZ + 1.5;
      const onRearWall =
        Math.abs(pt.z - enc.rearZ) < 2.2 && Math.abs(pt.x) <= enc.halfSpan + 1.5;
      if (onFrontWall || onSideWall || onRearWall) hitsWall = true;
    }
  }

  if (outOfBounds) {
    issues.push({
      code: 'out-of-bounds',
      message: `${candidate.name} extends outside the playable board (${terrain.width}×${terrain.depth}m).`,
    });
  }
  if (inBuilding) {
    issues.push({
      code: 'building',
      message: `${candidate.name} overlaps a street block or building footprint.`,
    });
  }
  if (inDeepWater) {
    issues.push({
      code: 'deep-water',
      message: `${candidate.name} cannot deploy in impassable deep water.`,
    });
  }
  if (hitsWall) {
    issues.push({
      code: 'wall',
      message: `${candidate.name} intersects a fortress wall; place inside the courtyard or clear of the wall line.`,
    });
  }

  // Inter-formation clearance check against other formations
  const rSelf = Math.max(2, Math.min(fp.width, fp.depth) * 0.4);
  for (let j = 0; j < scenario.formations.length; j++) {
    if (j === index) continue;
    const other = scenario.formations[j];
    const otherFp = computeFootprint(other, j);
    const rOther = Math.max(2, Math.min(otherFp.width, otherFp.depth) * 0.4);
    const dist = Math.hypot(candidate.x - other.x, candidate.z - other.z);
    if (dist < (rSelf + rOther) * 0.65) {
      issues.push({
        code: 'overlap',
        message: `${candidate.name} overlaps ${other.name}; increase spacing before launching.`,
      });
      break;
    }
  }

  return { valid: issues.length === 0, issues, footprint: fp };
}

/** Typed draft / commit / cancel deployment editor controller for Astra's Customize flow.
 * Never mutates the original scenario until commit(). */
export class DeploymentEditorController {
  private original: ScenarioV1;
  private draft: ScenarioV1;
  private terrain: BattlefieldTerrain;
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
    this.terrain = new BattlefieldTerrain(this.draft.terrain, m?.district, m?.expanded);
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

  getFootprints(): FootprintGeometry[] {
    return this.draft.formations.map((f, i) => computeFootprint(f, i));
  }

  selectGroup(index: number): boolean {
    if (index < 0 || index >= this.draft.formations.length) return false;
    this.selectedIndex = index;
    return true;
  }

  private applyFormationEdit(
    index: number,
    mutator: (f: FormationPlacement) => void,
  ): DeploymentMutationResult {
    const current = this.draft.formations[index];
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

    const validation = validateFormationPlacement(this.draft, this.terrain, index, candidate);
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
    this.draft.formations[index] = candidate;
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
    const cur = this.draft.formations[index];
    return this.moveGroup(index, (cur?.x ?? 0) + dx, (cur?.z ?? 0) + dz);
  }

  rotateGroup(index: number, deltaRad: number): DeploymentMutationResult {
    return this.applyFormationEdit(index, (f) => {
      f.facing = normalizeAngle(f.facing + deltaRad);
    });
  }

  resizeFrontage(index: number, nextSpacing: number, nextShape?: FormationPlacement['shape']): DeploymentMutationResult {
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
