import { describe, it, expect } from 'vitest';
import { COMMAND_STYLES, createMission, getDefaultScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  SHELF_STORAGE_KEY,
  MAX_SHELF_RECIPES,
  SetupShelfStore,
  compareSetups,
  safeRecipeFilename,
  type ShelfStorageBackend,
} from '../apps/web/src/shelf/SetupShelfStore.js';

function memoryBackend(throwOnSet = false): ShelfStorageBackend {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (throwOnSet) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
  };
}

describe('Custom Setup Shelf — save, reload, compare & fault tolerance (Issue #66)', () => {
  it('compares traits, point rules and precise manual placement by group identity', () => {
    const before = createMission('district'),
      after = structuredClone(before);
    after.commanders = { version: 1, sides: [COMMAND_STYLES.Cautious, null] };
    after.mission!.generals = ['fair', 'fair'];
    after.mission!.scoring = 'cumulative';
    after.mission!.sustain = 453;
    after.formations[1].x += 0.001;
    after.formations[1].pinned = true;
    after.formations[2].protection = 'reinforced';
    after.formations.reverse();
    const diffs = compareSetups(before, after);
    expect(diffs.filter((d) => d.field === 'placement')).toHaveLength(1);
    expect(diffs.some((d) => d.right.includes('discipline'))).toBe(true);
    expect(diffs.some((d) => d.right.includes('453 points'))).toBe(true);
    expect(diffs.some((d) => d.right.includes('reinforced'))).toBe(true);
    expect(compareSetups(before, structuredClone(before))).toEqual([]);
  });

  it('keeps earlier files when full and resolves undo conflicts without overwriting', () => {
    const store = new SetupShelfStore(memoryBackend());
    const game = createMission('bellstone');
    const first = store.saveRecipe('First', game).entry!;
    const other = store.saveRecipe('Variant', game).entry!;
    expect(store.renameRecipe(other.id, 'first').ok).toBe(false);
    store.removeRecipe(other.id);
    store.saveRecipe('Variant', game);
    expect(store.undoLastRemove()?.name).toBe('Variant (2)');
    for (let i = 3; i < MAX_SHELF_RECIPES; i++) expect(store.saveRecipe('Setup ' + i, game).ok).toBe(true);
    expect(store.saveRecipe('No room', game)).toMatchObject({
      ok: false,
      persistedToStorage: false,
      downloadFallbackJson: expect.any(String),
    });
    expect(store.list()).toHaveLength(MAX_SHELF_RECIPES);
    expect(store.loadScenario(first.id).ok).toBe(true);
  });

  it('protects a damaged root and edits saved in another tab', () => {
    const backend = memoryBackend();
    const a = new SetupShelfStore(backend),
      b = new SetupShelfStore(backend);
    const game = createMission('ridge');
    a.saveRecipe('From tab A', game);
    expect(b.saveRecipe('From tab B', game).persistedToStorage).toBe(false);
    expect(new SetupShelfStore(backend).list().map((e) => e.name)).toEqual(['From tab A']);
    for (const raw of ['bad', '{"version":2}', '[null,{}]broken']) {
      backend.setItem(SHELF_STORAGE_KEY, raw);
      const store = new SetupShelfStore(backend);
      expect(store.saveRecipe('Keep me', game).downloadFallbackJson).toBeTruthy();
      expect(backend.getItem(SHELF_STORAGE_KEY)).toBe(raw);
    }
  });

  it('saves a named custom setup, reloads cleanly, launches bit-identical match, and compares side by side', () => {
    const backend = memoryBackend();
    const store1 = new SetupShelfStore(backend);

    const scA = createMission('bellstone');
    scA.seed = 4242;
    scA.mission!.orders.push({ tick: 20, group: scA.formations[0].id, order: 'hold' });

    const savedA = store1.saveRecipe('Bellstone Watch · Custom', scA);
    expect(savedA.ok).toBe(true);
    expect(savedA.persistedToStorage).toBe(true);
    // Clean start strips live orders and explains what was excluded
    expect(savedA.entry!.excludedNotes.length).toBe(1);

    // Reload into a fresh store instance (simulating full app reload)
    const store2 = new SetupShelfStore(backend);
    expect(store2.list().length).toBe(1);
    const loadedA = store2.loadScenario(savedA.entry!.id);
    expect(loadedA.ok).toBe(true);
    expect(loadedA.scenario!.mission!.orders).toEqual([]);

    // Deterministic first run vs reloaded copy matches bit-for-bit
    const cleanOrig = structuredClone(scA);
    cleanOrig.mission!.orders = [];
    const simOrig = new BattleSimulation(cleanOrig, false);
    const simReloaded = new BattleSimulation(loadedA.scenario!, false);
    for (let i = 0; i < 40; i++) {
      simOrig.step(0.05);
      simReloaded.step(0.05);
    }
    expect(simReloaded.getStateDigest()).toBe(simOrig.getStateDigest());

    // Duplicate & modify copy, then compare semantically
    const dup = store2.duplicateRecipe(savedA.entry!.id);
    expect(dup.ok).toBe(true);
    const scB = store2.loadScenario(dup.entry!.id).scenario!;
    scB.seed = 9001;
    scB.formations[0].x += 10;
    const diffs = compareSetups(loadedA.scenario!, scB);
    expect(diffs.some((d) => d.field === 'seed')).toBe(true);
    expect(diffs.some((d) => d.field === 'placement')).toBe(true);
  });

  it('supports rename, search, remove with undo, conflict policies, special characters, and legacy V2.1 setups', () => {
    const backend = memoryBackend();
    const store = new SetupShelfStore(backend);
    const sc = createMission('ridge');

    // Special characters stay inert and produce safe filenames
    const weirdName = '<script>alert("x")</script> / Ridge #1';
    const r1 = store.saveRecipe(weirdName, sc);
    expect(r1.ok).toBe(true);
    expect(safeRecipeFilename(weirdName)).not.toContain('<');
    expect(safeRecipeFilename(weirdName)).not.toContain('/');

    // Duplicate conflict policy: rename vs error
    const dupErr = store.saveRecipe(weirdName, sc, 'error');
    expect(dupErr.ok).toBe(false);
    const dupRename = store.saveRecipe(weirdName, sc, 'rename');
    expect(dupRename.ok).toBe(true);
    expect(dupRename.entry!.name).toContain('(2)');

    // Rename & search
    expect(store.renameRecipe(dupRename.entry!.id, 'Ridge Flank Variant').ok).toBe(true);
    expect(store.search('flank').length).toBe(1);

    // Remove & undo
    expect(store.removeRecipe(dupRename.entry!.id)).toBe(true);
    expect(store.canUndoRemove).toBe(true);
    expect(store.search('flank').length).toBe(0);
    expect(store.undoLastRemove()?.name).toBe('Ridge Flank Variant');
    expect(store.search('flank').length).toBe(1);

    // Legacy V2.1 setup imports cleanly without silent upgrade
    const legacy = getDefaultScenario();
    const imp = store.importRecipeJson(JSON.stringify(legacy));
    expect(imp.ok).toBe(true);
    expect(imp.detectedKind).toBe('legacy-v2');
  });

  it('handles full/missing storage with download fallback, isolates corrupt entries, and rejects invalid imports', () => {
    // Full/throwing storage falls back cleanly with downloadable JSON
    const fullStore = new SetupShelfStore(memoryBackend(true));
    const saved = fullStore.saveRecipe('Fallback Test', createMission('bellstone'));
    expect(saved.ok).toBe(true);
    expect(saved.persistedToStorage).toBe(false);
    expect(fullStore.isStorageUnavailable).toBe(true);
    expect(saved.downloadFallbackJson).toBeDefined();

    // Missing storage backend
    const noStorage = new SetupShelfStore(null);
    expect(noStorage.isStorageUnavailable).toBe(true);

    // Corrupt entry in storage is isolated without breaking valid entries
    const backend = memoryBackend();
    const valid = createMission('ridge');
    backend.setItem(
      SHELF_STORAGE_KEY,
      JSON.stringify([
        { id: 'bad-1', name: 'Broken Entry', createdAt: 1, updatedAt: 1, scenarioJson: '{not json' },
        { id: 'good-1', name: 'Good Entry', createdAt: 2, updatedAt: 2, scenarioJson: JSON.stringify(valid) },
      ]),
    );
    const recovered = new SetupShelfStore(backend);
    expect(recovered.list().length).toBe(2);
    expect(recovered.loadScenario('bad-1').ok).toBe(false);
    expect(recovered.loadScenario('good-1').ok).toBe(true);

    // Invalid import is rejected without altering existing recipes
    expect(recovered.importRecipeJson('{"broken":true}').ok).toBe(false);
    expect(recovered.list().length).toBe(2);
  });
});
