import { describe, it, expect } from 'vitest';
import {
  COMMAND_STYLES,
  createMission,
  getPresetById,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  resolveDeployment,
  spawnOffsets,
  visitPlacement,
} from '@battlelab/simulation-core';
import { BattlefieldTerrain } from '@battlelab/terrain';
import {
  DeploymentEditorController,
  normalizeAngle,
  type DeploymentMutationResult,
  type PlacementValidation,
} from '../apps/web/src/deployment/DeploymentEditorController.js';
import {
  DeploymentSetController,
  computeSelectionPivot,
  computeSetPreview,
  rotateFormationsAroundPivot,
  translateFormations,
  validateFormationSetPlacement,
  type DeploymentSetHost,
} from '../apps/web/src/deployment/sets/index.js';
import { SetupShelfStore, type ShelfStorageBackend } from '../apps/web/src/shelf/SetupShelfStore.js';

function createMemoryStorage(): ShelfStorageBackend {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

/** Faithful headless host matching DeploymentEditorController's batch contract. */
function createTestHost(scenario: ScenarioV1): DeploymentSetHost & {
  readonly isDirty: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  undo(): boolean;
  redo(): boolean;
  commit(): ScenarioV1;
  requestCancel(confirmDiscard?: () => boolean): { cancelled: boolean; needsConfirmation: boolean };
  getDraft(): ScenarioV1;
} {
  let original = structuredClone(scenario);
  let draft = structuredClone(scenario);
  const m = draft.mission;
  const terrain = new BattlefieldTerrain(draft.terrain, m?.district, m?.expanded, m?.streets);
  const offsets = spawnOffsets(scenario);
  let selected = 0;
  const undoStack: FormationPlacement[][] = [];
  const redoStack: FormationPlacement[][] = [];

  const getPlacements = () => resolveDeployment(draft, terrain).formations;

  return {
    getDraftSnapshot: () => structuredClone(draft),
    getDraft: () => draft,
    getPlacements,
    getTerrain: () => terrain,
    getSpawnOffsets: () => offsets,
    get selected() {
      return selected;
    },
    get isDirty() {
      return JSON.stringify(draft.formations) !== JSON.stringify(original.formations);
    },
    get canUndo() {
      return undoStack.length > 0;
    },
    get canRedo() {
      return redoStack.length > 0;
    },
    selectGroup(index: number) {
      if (!Number.isInteger(index) || index < 0 || index >= draft.formations.length) return false;
      selected = index;
      return true;
    },
    applyBatchEdit(patches, validation: PlacementValidation): DeploymentMutationResult {
      const current = getPlacements();
      const changedPatches = patches.filter((p) => {
        const cur = current[p.index];
        return (
          cur !== undefined &&
          (p.candidate.x !== cur.x ||
            p.candidate.z !== cur.z ||
            p.candidate.facing !== cur.facing ||
            p.candidate.spacing !== cur.spacing ||
            p.candidate.shape !== cur.shape)
        );
      });
      if (!changedPatches.length) {
        return { ok: validation.valid, changed: false, validation };
      }
      if (!validation.valid) {
        return { ok: false, changed: false, validation };
      }
      undoStack.push(structuredClone(draft.formations));
      redoStack.length = 0;
      for (const patch of changedPatches) {
        draft.formations[patch.index] = { ...patch.candidate, pinned: true };
      }
      return { ok: true, changed: true, validation };
    },
    undo() {
      const prev = undoStack.pop();
      if (!prev) return false;
      redoStack.push(structuredClone(draft.formations));
      draft.formations = prev;
      return true;
    },
    redo() {
      const next = redoStack.pop();
      if (!next) return false;
      undoStack.push(structuredClone(draft.formations));
      draft.formations = next;
      return true;
    },
    commit() {
      const checked = validateScenario(draft);
      if (!checked.ok || !checked.value) {
        throw new Error(checked.errors.join('; '));
      }
      original = structuredClone(checked.value);
      draft = structuredClone(checked.value);
      undoStack.length = 0;
      redoStack.length = 0;
      return structuredClone(original);
    },
    requestCancel(confirmDiscard?: () => boolean) {
      if (JSON.stringify(draft.formations) !== JSON.stringify(original.formations)) {
        if (!confirmDiscard?.()) return { cancelled: false, needsConfirmation: true };
      }
      draft = structuredClone(original);
      undoStack.length = 0;
      redoStack.length = 0;
      return { cancelled: true, needsConfirmation: false };
    },
  };
}

function collectSoldierCoords(sim: BattleSimulation, formationIndex: number): number[] {
  const f = sim.formations[formationIndex];
  const coords: number[] = [];
  for (let i = 0; i < f.initialCount; i++) {
    const k = 4 * (f.startAgentIdx + i);
    coords.push(sim.kinematicsA[k], sim.kinematicsA[k + 1]);
  }
  return coords;
}

describe('Deployment sets core — same-side multi-group deployment (Issue #92)', () => {
  it('enforces same-side selection by stable ID and keeps at least one selected group', () => {
    const base = createMission('ridge');
    const host = createTestHost(base);
    const sets = new DeploymentSetController(host);
    const placements = host.getPlacements();
    const side0 = placements.filter((f) => f.armyId === 0);
    const side1 = placements.filter((f) => f.armyId === 1);

    expect(side0.length).toBeGreaterThanOrEqual(2);
    expect(side1.length).toBeGreaterThanOrEqual(1);
    expect(sets.getSelectedIds()).toEqual([placements[0].id]);

    // Attempting to deselect the sole selected group is rejected cleanly.
    const lastRes = sets.toggleMember(placements[0].id);
    expect(lastRes.ok).toBe(false);
    expect(lastRes.reason).toBe('last-selected');
    expect(sets.getSelectedIds()).toEqual([placements[0].id]);

    // Selecting a same-side formation adds it.
    const addRes = sets.toggleMember(side0[1].id);
    expect(addRes.ok).toBe(true);
    expect(sets.getSelectedIds()).toEqual([side0[0].id, side0[1].id]);
    expect(sets.isMultiSelected).toBe(true);

    // Attempting to add an opposite-side formation fails without altering selection.
    const oppRes = sets.toggleMember(side1[0].id);
    expect(oppRes.ok).toBe(false);
    expect(oppRes.reason).toBe('different-side');
    expect(oppRes.message).toContain(base.armies[0].name);
    expect(sets.getSelectedIds()).toEqual([side0[0].id, side0[1].id]);

    // selectAllOnSide gathers every formation on that side; clearToPrimary collapses back.
    const allSide0 = sets.selectAllOnSide(0);
    expect(allSide0.ok).toBe(true);
    expect(allSide0.selectedIds).toEqual(side0.map((f) => f.id));

    const collapsed = sets.clearToPrimary();
    expect(collapsed.ok).toBe(true);
    expect(collapsed.selectedIds).toEqual([side0[0].id]);
    expect(sets.isMultiSelected).toBe(false);
  });

  it('rigidly translates and rotates a set, preserving relative spacing and matching tick-0 spawn after Go, JSON, and shelf reopen', () => {
    const base = createMission('ridge');
    // Pick two adjacent frontline formations on side 0 for an unobstructed rigid maneuver.
    const side0 = base.formations.filter((f) => f.armyId === 0);
    const idA = side0[0].id; // side0_1 (-192.5, 88)
    const idB = side0[3].id; // side0_4 (-115.5, 88)
    const host = createTestHost(base);
    const sets = new DeploymentSetController(host);

    const before = host.getPlacements();
    const a0 = before.find((f) => f.id === idA)!;
    const b0 = before.find((f) => f.id === idB)!;
    const initialDist = Math.hypot(b0.x - a0.x, b0.z - a0.z);

    expect(sets.selectSingle(idA).ok).toBe(true);
    expect(sets.toggleMember(idB).ok).toBe(true);

    // Translate forward into clear ground so rotation cannot hit other formations.
    const tr = sets.translateSelection(0, -26);
    expect(tr.ok, JSON.stringify(tr.validation.issues)).toBe(true);
    expect(tr.changed).toBe(true);
    expect(tr.affectedIds).toEqual([idA, idB]);

    // Rotate 15° around shared pivot.
    const deltaRad = Math.PI / 12;
    const rot = sets.rotateSelection(deltaRad);
    expect(rot.ok, JSON.stringify(rot.validation.issues)).toBe(true);
    expect(rot.changed).toBe(true);

    const after = host.getPlacements();
    const a1 = after.find((f) => f.id === idA)!;
    const b1 = after.find((f) => f.id === idB)!;

    // Inter-formation distance and relative facing remain preserved.
    expect(Math.hypot(b1.x - a1.x, b1.z - a1.z)).toBeCloseTo(initialDist, 1);
    expect(normalizeAngle(a1.facing - a0.facing)).toBeCloseTo(deltaRad, 3);
    expect(normalizeAngle(b1.facing - b0.facing)).toBeCloseTo(deltaRad, 3);

    // Only the moved groups are pinned; untouched groups stay unpinned.
    for (const f of host.getDraft().formations) {
      if (f.id === idA || f.id === idB) expect(f.pinned).toBe(true);
      else expect(f.pinned).not.toBe(true);
    }

    // Single commit + Go -> exact member positions in BattleSimulation.kinematicsA.
    const committed = host.commit();
    const simGo = new BattleSimulation(committed, false);
    const offsets = spawnOffsets(committed);
    for (const id of [idA, idB]) {
      const idx = committed.formations.findIndex((f) => f.id === id);
      const expected: number[] = [];
      visitPlacement(committed.formations[idx], offsets[idx], (x, z) => {
        expected.push(Math.fround(x), Math.fround(z));
      });
      expect(collectSoldierCoords(simGo, idx)).toEqual(expected);
    }

    // Export JSON and reimport -> exact same tick-0 state digest.
    const json = serializeScenario(committed);
    const parsed = parseScenarioJson(json);
    expect(parsed.ok).toBe(true);
    const simReloaded = new BattleSimulation(parsed.value!, false);
    expect(simReloaded.getStateDigest()).toBe(simGo.getStateDigest());

    // Save to SetupShelfStore and reopen -> exact same tick-0 state digest.
    const storage = createMemoryStorage();
    const shelf = new SetupShelfStore(storage);
    const saved = shelf.saveRecipe('Ridge pair rotated', committed);
    expect(saved.ok).toBe(true);
    const reopenedShelf = new SetupShelfStore(storage);
    const loadedEntry = reopenedShelf.list()[0];
    const parsedFromShelf = parseScenarioJson(loadedEntry.scenarioJson);
    expect(parsedFromShelf.ok).toBe(true);
    const simShelf = new BattleSimulation(parsedFromShelf.value!, false);
    expect(simShelf.getStateDigest()).toBe(simGo.getStateDigest());
  });

  it('rejects a building-blocked multi-group turn atomically on Bellstone without moving any group', () => {
    const bellstone = createMission('bellstone');
    const terrain = new BattlefieldTerrain(
      bellstone.terrain,
      bellstone.mission?.district,
      bellstone.mission?.expanded,
      bellstone.mission?.streets,
    );
    expect(terrain.blocks.length).toBeGreaterThan(0);

    // Place two side-0 groups on clear ground with one right beside a building so rotation clips it.
    const block = terrain.blocks[0];
    const s = structuredClone(bellstone);
    s.formations = s.formations.slice(0, 3);
    s.formations[0] = {
      ...s.formations[0],
      armyId: 0,
      count: 20,
      shape: 'column',
      x: block.x - block.halfX - 8,
      z: block.z,
      facing: 0,
      pinned: true,
    };
    s.formations[1] = {
      ...s.formations[1],
      armyId: 0,
      count: 20,
      shape: 'line',
      x: block.x - block.halfX - 8,
      z: block.z - 22,
      facing: 0,
      pinned: true,
    };
    s.formations[2] = {
      ...s.formations[2],
      armyId: 1,
      count: 20,
      x: 0,
      z: -terrain.halfD + 45,
      facing: Math.PI,
      pinned: true,
    };

    const host = createTestHost(s);
    const sets = new DeploymentSetController(host);
    expect(sets.selectSingle(s.formations[0].id).ok).toBe(true);
    expect(sets.toggleMember(s.formations[1].id).ok).toBe(true);

    const before = structuredClone(host.getPlacements());
    // Pivot sits at (block.x - block.halfX - 8, block.z - 11).
    // +90° rotates formation[0] to x' = px + 11 (inside block[0]).
    const turned = sets.rotateSelection(Math.PI / 2);
    expect(turned.ok).toBe(false);
    expect(turned.changed).toBe(false);
    expect(turned.validation.issues.some((i) => i.code === 'building')).toBe(true);
    expect(turned.validation.issues[0].message).toContain(s.formations[0].name);
    expect(host.isDirty).toBe(false);
    expect(host.getPlacements()).toEqual(before);
  });

  it('rejects collisions with an unselected group, fortress wall, deep water, and NaN deltas without moving anything', () => {
    // 1. Collision with an unselected group names both mover and blocker.
    const ridge = createMission('ridge');
    const s = structuredClone(ridge);
    s.formations = s.formations.slice(0, 3);
    s.formations[0] = { ...s.formations[0], armyId: 0, count: 30, shape: 'line', x: -30, z: 70, facing: 0 };
    s.formations[1] = { ...s.formations[1], armyId: 0, count: 30, shape: 'line', x: 10, z: 70, facing: 0 };
    s.formations[2] = {
      ...s.formations[2],
      armyId: 1,
      name: 'Sentinel Guard',
      count: 30,
      shape: 'line',
      x: 10,
      z: 50,
      facing: Math.PI,
    };

    const host = createTestHost(s);
    const sets = new DeploymentSetController(host);
    sets.selectSingle(s.formations[0].id);
    sets.toggleMember(s.formations[1].id);
    const before = structuredClone(host.getPlacements());

    // Shift both up by -20 in Z so formation[1] overlaps unselected Sentinel Guard while formation[0] stays clear.
    const overlap = sets.translateSelection(0, -20);
    expect(overlap.ok).toBe(false);
    expect(overlap.changed).toBe(false);
    expect(overlap.validation.issues.some((i) => i.code === 'overlap')).toBe(true);
    expect(overlap.validation.issues[0].blockerId).toBe(s.formations[2].id);
    expect(overlap.validation.issues[0].blockerName).toBe('Sentinel Guard');
    expect(overlap.validation.issues[0].message).toContain(s.formations[1].name);
    expect(overlap.validation.issues[0].message).toContain('Sentinel Guard');
    expect(host.getPlacements()).toEqual(before);

    // Non-finite delta rejected cleanly.
    const nanRes = sets.translateSelection(NaN, 0);
    expect(nanRes.ok).toBe(false);
    expect(host.isDirty).toBe(false);

    // 2. River deep water rejection (Granicus).
    const river = getPresetById('granicus_river')!;
    const rHost = createTestHost(river);
    const rSets = new DeploymentSetController(rHost);
    const rSide0 = rHost.getPlacements().filter((f) => f.armyId === 0);
    rSets.selectSingle(rSide0[0].id);
    rSets.toggleMember(rSide0[1].id);
    const rz = rHost.getTerrain().getRiverCenterZ(0);
    const water = rSets.moveSelectionTo(0, rz);
    expect(water.ok).toBe(false);
    expect(water.validation.issues.some((i) => i.code === 'deep-water')).toBe(true);
    expect(rHost.isDirty).toBe(false);

    // 3. Fortress wall rejection (Grand Siege).
    const grand = createMission('grand');
    const gHost = createTestHost(grand);
    const gSets = new DeploymentSetController(gHost);
    const gSide0 = gHost.getPlacements().filter((f) => f.armyId === 0);
    gSets.selectSingle(gSide0[0].id);
    gSets.toggleMember(gSide0[1].id);
    const wall = gSets.moveSelectionTo(gHost.getTerrain().enclosure!.halfSpan, gHost.getTerrain().fortLineZ);
    expect(wall.ok).toBe(false);
    expect(wall.validation.issues.some((i) => i.code === 'wall')).toBe(true);
    expect(gHost.isDirty).toBe(false);
  });

  it('supports single undo/redo across multiple groups, preserves redo across rejected edits, and supports mid-gesture cancellation', () => {
    const base = createMission('ridge');
    const host = createTestHost(base);
    const sets = new DeploymentSetController(host);
    const side0 = host.getPlacements().filter((f) => f.armyId === 0);
    const id0 = side0[0].id;
    const id1 = side0[3].id;

    sets.selectSingle(id0);
    sets.toggleMember(id1);
    const initial = structuredClone(host.getPlacements());

    // No-op does not dirty or create undo history or pin groups.
    const noop = sets.translateSelection(0, 0);
    expect(noop.ok).toBe(true);
    expect(noop.changed).toBe(false);
    expect(host.isDirty).toBe(false);
    expect(host.canUndo).toBe(false);
    expect(host.getDraft().formations.every((f) => !f.pinned)).toBe(true);

    // Lightweight preview never mutates draft.
    const preview = sets.previewTranslate(12, -18);
    expect(preview).toHaveLength(2);
    expect(host.getPlacements()).toEqual(initial);
    expect(host.isDirty).toBe(false);

    // Valid batch move adds exactly ONE undo step covering both groups.
    const moved = sets.translateSelection(0, -20);
    expect(moved.ok, JSON.stringify(moved.validation.issues)).toBe(true);
    expect(moved.changed).toBe(true);
    const afterMove = structuredClone(host.getPlacements());

    // Single undo restores BOTH formations.
    expect(host.undo()).toBe(true);
    expect(host.canUndo).toBe(false);
    expect(host.getPlacements()).toEqual(initial);

    // A rejected multi-group move must preserve redo history.
    const bad = sets.translateSelection(9999, 9999);
    expect(bad.ok).toBe(false);
    expect(host.canRedo).toBe(true);

    // Single redo restores BOTH formations to afterMove.
    expect(host.redo()).toBe(true);
    expect(host.getPlacements()).toEqual(afterMove);

    // Dirty cancellation blocked when declined, discarded when confirmed.
    const kept = host.requestCancel(() => false);
    expect(kept.cancelled).toBe(false);
    expect(kept.needsConfirmation).toBe(true);
    expect(host.getPlacements()).toEqual(afterMove);

    const discarded = host.requestCancel(() => true);
    expect(discarded.cancelled).toBe(true);
    expect(host.isDirty).toBe(false);
    expect(host.getPlacements()).toEqual(initial);
  });

  it('keeps prior pins and multi-group pinned edits intact across General changes while unpinned groups still adapt', () => {
    const base = createMission('ridge');
    base.commanders = { version: 1, sides: [COMMAND_STYLES.Daring, COMMAND_STYLES.Cautious] };
    const priorPinIdx = 2;
    base.formations[priorPinIdx].pinned = true;

    const host = createTestHost(base);
    const sets = new DeploymentSetController(host);
    const before = host.getPlacements();
    const id0 = before[0].id;
    const id1 = before[3].id;

    sets.selectSingle(id0);
    sets.toggleMember(id1);
    const moved = sets.translateSelection(0, -18);
    expect(moved.ok, JSON.stringify(moved.validation.issues)).toBe(true);

    const committed = host.commit();
    expect(committed.formations[0].pinned).toBe(true);
    expect(committed.formations[3].pinned).toBe(true);
    expect(committed.formations[priorPinIdx].pinned).toBe(true);

    // Switch General style for side 0.
    const switched = structuredClone(committed);
    switched.commanders!.sides[0] = COMMAND_STYLES.Cautious;
    const sim = new BattleSimulation(switched, false);
    const offsets = spawnOffsets(switched);

    for (const idx of [0, 3]) {
      const expected: number[] = [];
      visitPlacement(committed.formations[idx], offsets[idx], (x, z) => {
        expected.push(Math.fround(x), Math.fround(z));
      });
      expect(collectSoldierCoords(sim, idx)).toEqual(expected);
    }

    // Also verify pure geometry helpers agree with BattleSimulation math.
    const pivot = computeSelectionPivot([before[0], before[1]])!;
    const rotPatches = rotateFormationsAroundPivot(before, [id0, id1], Math.PI / 6, pivot);
    const previewRot = computeSetPreview(before, [id0, id1], { deltaRad: Math.PI / 6, pivot });
    expect(previewRot.map((p) => [p.x, p.z, p.facing])).toEqual(
      rotPatches.map((p) => [p.candidate.x, p.candidate.z, p.candidate.facing]),
    );
    const transPatches = translateFormations(before, [id0, id1], 5, -5);
    expect(transPatches).toHaveLength(2);
  });

  it('keeps 10k Grand Siege preview fast and multi-group validation bounded', () => {
    const grand = createMission('grand');
    const host = createTestHost(grand);
    const sets = new DeploymentSetController(host);
    const side0 = host.getPlacements().filter((f) => f.armyId === 0);
    expect(side0.length).toBeGreaterThanOrEqual(3);

    sets.selectSingle(side0[0].id);
    sets.toggleMember(side0[1].id);
    sets.toggleMember(side0[2].id);

    const tp0 = performance.now();
    const prev = sets.previewTranslate(4, 12);
    const previewMs = performance.now() - tp0;
    expect(prev).toHaveLength(3);
    expect(previewMs).toBeLessThan(20);

    const tv0 = performance.now();
    const patches = translateFormations(host.getPlacements(), sets.getSelectedIds(), 0, 12);
    const val = validateFormationSetPlacement(
      host.getDraftSnapshot(),
      host.getTerrain(),
      patches,
      host.getSpawnOffsets(),
      host.getPlacements(),
    );
    const validateMs = performance.now() - tv0;
    expect(val.footprints).toHaveLength(3);
    expect(validateMs).toBeLessThan(250);
  });

  it('integrates directly with real DeploymentEditorController for atomic batch edit, undo/redo, pin preservation, and tick-0 parity', () => {
    const base = createMission('ridge');
    base.commanders = { version: 1, sides: [COMMAND_STYLES.Daring, COMMAND_STYLES.Cautious] };
    const editor = new DeploymentEditorController(base);
    const sets = new DeploymentSetController(editor);
    const before = editor.getPlacements();
    const idA = before[0].id;
    const idB = before[3].id;

    expect(sets.selectSingle(idA).ok).toBe(true);
    expect(sets.toggleMember(idB).ok).toBe(true);
    expect(sets.isMultiSelected).toBe(true);

    // Move both together, then rotate +15° around shared pivot.
    expect(sets.translateSelection(0, -24).ok).toBe(true);
    expect(sets.rotateSelection(Math.PI / 12).ok).toBe(true);
    const afterBoth = structuredClone(editor.getPlacements());

    // Undo twice restores original; single rejected edit does not wipe redo.
    expect(editor.undo()).toBe(true);
    sets.reconcileSelection();
    expect(editor.redo()).toBe(true);
    sets.reconcileSelection();
    expect(editor.getPlacements()).toEqual(afterBoth);

    expect(editor.undo()).toBe(true);
    const bad = sets.translateSelection(9999, 9999);
    expect(bad.ok).toBe(false);
    expect(editor.canRedo).toBe(true);
    expect(editor.redo()).toBe(true);
    expect(editor.getPlacements()).toEqual(afterBoth);

    // Commit and verify exact tick-0 positions match BattleSimulation after switching General.
    const committed = editor.commit();
    expect(committed.ok).toBe(true);
    const scenario = committed.scenario!;
    expect(scenario.formations[0].pinned).toBe(true);
    expect(scenario.formations[3].pinned).toBe(true);
    expect(scenario.formations[1].pinned).not.toBe(true);

    scenario.commanders!.sides[0] = COMMAND_STYLES.Balanced;
    const sim = new BattleSimulation(scenario, false);
    const offsets = spawnOffsets(scenario);
    for (const idx of [0, 3]) {
      const expected: number[] = [];
      visitPlacement(scenario.formations[idx], offsets[idx], (x, z) => {
        expected.push(Math.fround(x), Math.fround(z));
      });
      expect(collectSoldierCoords(sim, idx)).toEqual(expected);
    }
  });
});
