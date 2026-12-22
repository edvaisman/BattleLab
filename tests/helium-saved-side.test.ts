import { describe, expect, it } from 'vitest';
import {
  COMMAND_STYLES,
  createMission,
  getDefaultScenario,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, resolveDeployment } from '@battlelab/simulation-core';
import { BattlefieldTerrain } from '@battlelab/terrain';
import {
  SHELF_STORAGE_KEY,
  SetupShelfStore,
  type ShelfStorageBackend,
} from '../apps/web/src/shelf/SetupShelfStore.js';
import {
  checkSavedSideCompatibility,
  formatSavedSideOption,
  listSavedSides,
  rebaseSideFormationIds,
  transferSavedSide,
} from '../apps/web/src/shelf/sides/index.js';
import { boards, newGame } from '../apps/web/src/battleSetup.js';
import { validateFormationPlacement } from '../apps/web/src/deployment/DeploymentEditorController.js';

function memoryBackend(options?: { throwOnSet?: boolean; initial?: Record<string, string> }): ShelfStorageBackend {
  const map = new Map<string, string>(Object.entries(options?.initial ?? {}));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (options?.throwOnSet) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
  };
}

function makeRichSource(): ScenarioV1 {
  const src = createMission('ridge');
  src.mission!.engine = 'command-v1';
  src.mission!.generals = ['full-board', 'fair'];
  src.commanders = {
    version: 1,
    sides: [COMMAND_STYLES.Disciplined, COMMAND_STYLES.Daring],
  };
  src.armies[0] = {
    id: 0,
    name: 'Iron Vanguard',
    factionId: 'high_medieval',
    primaryColor: '#3355aa',
    secondaryColor: '#e5c158',
  };
  src.formations = [
    {
      id: 'shared_1',
      name: 'Shield Front',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 60,
      x: -20,
      z: 90,
      facing: Math.PI,
      shape: 'shieldwall',
      stance: 'hold',
      drill: 'patient',
      duty: 'line',
      protection: 'reinforced',
      model: 'medieval_foot_guard',
      tempo: 0.92,
      spacing: 1.15,
      pinned: true,
    },
    {
      id: 'shared_2',
      name: 'Outrider Wing',
      armyId: 0,
      unitType: 'cavalry',
      count: 24,
      x: 40,
      z: 95,
      facing: Math.PI,
      shape: 'wedge',
      stance: 'flank_right',
      drill: 'bold',
      duty: 'wing',
      rider: 'outrider',
    },
    {
      id: 'shared_3',
      name: 'Longbow Reserve',
      armyId: 0,
      unitType: 'archers',
      count: 40,
      x: 0,
      z: 120,
      facing: Math.PI,
      shape: 'line',
      stance: 'skirmish',
      drill: 'flexible',
      duty: 'reserve',
      model: 'medieval_archer',
      platforms: 2,
    },
    {
      id: 'enemy_1',
      name: 'Opposing Host',
      armyId: 1,
      unitType: 'spear_phalanx',
      count: 50,
      x: 0,
      z: -90,
      facing: 0,
      shape: 'phalanx',
      stance: 'advance',
    },
  ];
  src.mission!.orders = [
    { tick: 40, group: 'shared_1', order: 'hold' },
    { tick: 80, group: 'shared_3', order: 'join' },
  ];
  return src;
}

describe('Saved-side cross-board transfer (#94)', () => {
  it('carries a profile into an ordinary command game under the destination rules', () => {
    const source = makeRichSource();
    source.mission!.commandRules = 'profiles-v8';
    source.mission!.generals = ['maneuvering-v1', 'fair'];
    const target = newGame(boards.find((b) => b.id === 'neon_salt_plain_standard')!,
      ['default', 'default'], 'authored');
    target.mission!.generals = ['neural-v2', 'fair'];
    expect(target.mission!.commandRules).toBeUndefined();
    const imported = transferSavedSide(target, 1, source, 0);
    expect(imported.ok, imported.reasons.join(', ')).toBe(true);
    const game = imported.scenario!;
    expect(game.mission!.generals).toEqual(['neural-v2', 'maneuvering-v1']);
    expect(game.mission!.commandRules).toBeTruthy();
    expect(validateScenario(game).ok).toBe(true);
    const w = new BattleSimulation(game, false);
    while (w.tick < 20) w.step();
    const sides = w.mission!.current.generalDecision!.sides;
    expect(sides.map(s => s.mode)).toEqual(['neural-v2', 'maneuvering-v1']);
    expect(sides.every(s => s.vision === 'fair-reports')).toBe(true);
    expect(sides[0].neuralFallback).toBe(false);
  });

  it('transfers a saved side across boards preserving traits, equipment, duties, names, and excluding old orders', () => {
    const store = new SetupShelfStore(memoryBackend());
    const source = makeRichSource();
    const saved = store.saveRecipe('Ridge Custom', source);
    expect(saved.ok).toBe(true);

    const catalog = listSavedSides(store);
    expect(catalog.storageUnavailable).toBe(false);
    expect(catalog.skippedCorrupt).toBe(0);
    expect(catalog.entries).toHaveLength(2);
    expect(catalog.entries[0].unitSummary).toContain('60 melee');
    expect(catalog.entries[0].unitSummary).toContain('24 cavalry');
    expect(catalog.entries[0].unitSummary).toContain('40 ranged');
    expect(formatSavedSideOption(catalog.entries[0])).toContain('Iron Vanguard');

    const loaded = store.loadScenario(saved.entry!.id).scenario!;
    const target = newGame(
      boards.find((b) => b.id === 'neon_salt_plain_standard')!,
      ['default', 'roman'],
      'authored',
    );
    const targetKind = target.mission!.kind;
    const targetSnapshot = structuredClone(target);
    const origTargetSide1 = structuredClone(target.formations.filter((f) => f.armyId === 1));
    const origTargetArmy1 = structuredClone(target.armies[1]);

    const res = transferSavedSide(target, 0, loaded, 0, {
      recipeId: saved.entry!.id,
      recipeName: saved.entry!.name,
    });
    expect(res.ok, res.reasons.join('; ')).toBe(true);
    const next = res.scenario!;

    // Caller's draft was never mutated
    expect(target).toEqual(targetSnapshot);
    // Board, seed, objective, and opposing army stay intact
    expect(next.terrain).toEqual(target.terrain);
    expect(next.seed).toBe(target.seed);
    expect(next.mission!.kind).toBe(targetKind);
    expect(next.mission!.scoring).toBe(target.mission!.scoring);
    expect(next.mission!.sustain).toBe(target.mission!.sustain);
    expect(next.mission!.orders).toEqual([]);
    expect(next.armies[1]).toEqual(origTargetArmy1);
    expect(next.formations.filter((f) => f.armyId === 1)).toEqual(origTargetSide1);

    // Transferred side preserves army metadata, traits, counts, duties, drill, protection, model, platforms, rider
    expect(next.armies[0].name).toBe('Iron Vanguard');
    expect(next.armies[0].factionId).toBe('high_medieval');
    expect(next.armies[0].primaryColor).toBe('#3355aa');
    expect(next.commanders?.sides[0]).toEqual(COMMAND_STYLES.Disciplined);
    expect(next.mission?.generals?.[0]).toBe('full-board');
    expect(next.mission?.generals?.[1]).toBe(target.mission!.generals![1]);

    const transferred = next.formations.filter((f) => f.armyId === 0);
    expect(transferred).toHaveLength(3);
    expect(transferred.reduce((s, f) => s + f.count, 0)).toBe(124);
    const front = transferred.find((f) => f.name === 'Shield Front')!;
    expect(front).toMatchObject({
      unitType: 'heavy_infantry',
      count: 60,
      drill: 'patient',
      duty: 'line',
      protection: 'reinforced',
      model: 'medieval_foot_guard',
      tempo: 0.92,
      spacing: 1.15,
    });
    expect(front.pinned).toBeUndefined();
    expect(front.facing).toBe(Math.PI);

    const wing = transferred.find((f) => f.name === 'Outrider Wing')!;
    expect(wing).toMatchObject({ rider: 'outrider', duty: 'wing', drill: 'bold' });
    const bow = transferred.find((f) => f.name === 'Longbow Reserve')!;
    expect(bow).toMatchObject({ platforms: 2, duty: 'reserve', model: 'medieval_archer' });

    // Every transferred formation validates cleanly on the receiving terrain
    const terrain = new BattlefieldTerrain(next.terrain, next.mission?.district, next.mission?.expanded, next.mission?.streets);
    next.formations.forEach((f, idx) => {
      if (f.armyId === 0) {
        expect(validateFormationPlacement(next, terrain, idx, f).valid).toBe(true);
      }
    });

    // Export -> reimport -> BattleSimulation matches bit-for-bit on counts, positions, and digest
    const reimported = parseScenarioJson(serializeScenario(next));
    expect(reimported.ok).toBe(true);
    const simA = new BattleSimulation(next, false);
    const simB = new BattleSimulation(reimported.value!, false);
    expect(simB.formations.map((f) => ({ id: f.id, count: f.initialCount, x: f.anchorX, z: f.anchorZ }))).toEqual(
      simA.formations.map((f) => ({ id: f.id, count: f.initialCount, x: f.anchorX, z: f.anchorZ })),
    );
    for (let i = 0; i < 10; i++) {
      simA.step(0.05);
      simB.step(0.05);
    }
    expect(simB.getStateDigest()).toBe(simA.getStateDigest());
  });

  it('transfers to the opposite side (Side A -> Side B) with facing flipped and zero overlap', () => {
    const source = makeRichSource();
    const target = newGame(boards.find((b) => b.id === 'v3_bellstone')!, ['marines', 'default'], 'deathmatch');
    const res = transferSavedSide(target, 1, source, 0, { recipeId: 'opp-test', recipeName: 'Opp' });
    expect(res.ok, res.reasons.join('; ')).toBe(true);
    const next = res.scenario!;
    expect(next.armies[1].name).toBe('Iron Vanguard');
    expect(next.commanders?.sides[1]).toEqual(COMMAND_STYLES.Disciplined);
    const placed = next.formations.filter((f) => f.armyId === 1);
    expect(placed).toHaveLength(3);
    expect(placed.every((f) => f.facing === 0 && f.z < 0)).toBe(true);

    const terrain = new BattlefieldTerrain(next.terrain, next.mission?.district, next.mission?.expanded, next.mission?.streets);
    next.formations.forEach((f, idx) => {
      if (f.armyId === 1) {
        expect(validateFormationPlacement(next, terrain, idx, f).valid).toBe(true);
      }
    });
  });

  it('preserves markup and Unicode in army/group names as plain text and deterministically rebases colliding IDs', () => {
    const source = makeRichSource();
    source.armies[0].name = '<img src=x onerror=alert(1)> · 鐵軍';
    source.formations[0].id = 'collide_0';
    source.formations[0].name = '</script><svg onload=1>';
    source.formations[1].id = 'collide_1';
    source.formations[2].id = 'constructor';

    const target = newGame(boards.find((b) => b.id === 'neon_salt_plain_standard')!, ['default', 'default'], 'deathmatch');
    target.formations.filter((f) => f.armyId === 1)[0].id = 'collide_0';
    const existing = new Set(['collide_0', 'collide_1']);

    const run1 = rebaseSideFormationIds('rec-1', 0, 0, source.formations.filter((f) => f.armyId === 0), existing);
    const run2 = rebaseSideFormationIds('rec-1', 0, 0, source.formations.filter((f) => f.armyId === 0), existing);
    expect(run1.rebasedIds).toEqual(run2.rebasedIds);
    for (const f of run1.formations) {
      expect(existing.has(f.id)).toBe(false);
      expect(f.id.length).toBeLessThanOrEqual(64);
      expect(['__proto__', 'constructor', 'prototype']).not.toContain(f.id);
    }

    const res = transferSavedSide(target, 0, source, 0, { recipeId: 'rec-1', recipeName: '<b>Bad</b>' });
    expect(res.ok, res.reasons.join('; ')).toBe(true);
    expect(res.scenario!.armies[0].name).toBe('<img src=x onerror=alert(1)> · 鐵軍');
    expect(res.scenario!.formations.find((f) => f.name === '</script><svg onload=1>')).toBeTruthy();
    expect(new Set(res.scenario!.formations.map((f) => f.id)).size).toBe(res.scenario!.formations.length);
  });

  it('keeps manual pins on the opposing side intact while clearing source pins', () => {
    const source = makeRichSource();
    const target = newGame(boards.find((b) => b.id === 'neon_salt_plain_standard')!, ['default', 'roman'], 'deathmatch');
    const pinIdx = target.formations.findIndex((f) => f.armyId === 1);
    target.formations[pinIdx] = { ...target.formations[pinIdx], x: -60, z: -105, pinned: true };
    const pinnedSnapshot = structuredClone(target.formations[pinIdx]);

    const res = transferSavedSide(target, 0, source, 0, { recipeId: 'pin-check', recipeName: 'Pin Source' });
    expect(res.ok, res.reasons.join('; ')).toBe(true);
    expect(res.excluded.some((e) => e.toLowerCase().includes('pin'))).toBe(true);
    const keptPinned = res.scenario!.formations.find((f) => f.id === pinnedSnapshot.id)!;
    expect(keptPinned).toEqual(pinnedSnapshot);
    const terrain = new BattlefieldTerrain(res.scenario!.terrain);
    const resolved = resolveDeployment(res.scenario!, terrain);
    expect(resolved.formations.find((f) => f.id === pinnedSnapshot.id)).toMatchObject({ x: -60, z: -105, pinned: true });
    expect(res.scenario!.formations.filter((f) => f.armyId === 0).every((f) => !f.pinned)).toBe(true);
  });

  it('handles unavailable storage and corrupt entries without crashing', () => {
    const unavailableStore = new SetupShelfStore(null);
    expect(listSavedSides(unavailableStore)).toEqual({
      entries: [],
      skippedCorrupt: 0,
      storageUnavailable: true,
    });

    const corruptBackend = memoryBackend({
      initial: {
        [SHELF_STORAGE_KEY]: JSON.stringify([
          { id: 'bad1', kind: 'setup-recipe', name: 'Broken', createdAt: 1, updatedAt: 1, scenarioJson: '{not json' },
        ]),
      },
    });
    const corruptStore = new SetupShelfStore(corruptBackend);
    const catalog = listSavedSides(corruptStore);
    expect(catalog.entries).toHaveLength(0);
    expect(catalog.skippedCorrupt).toBe(1);
    expect(catalog.storageUnavailable).toBe(false);

    const memStore = new SetupShelfStore(memoryBackend({ throwOnSet: true }));
    const saved = memStore.saveRecipe('Tab only', makeRichSource());
    expect(saved.ok).toBe(true);
    expect(saved.persistedToStorage).toBe(false);
    expect(listSavedSides(memStore).storageUnavailable).toBe(true);
    expect(listSavedSides(memStore).entries).toHaveLength(2);
  });

  it('rejects incompatible objectives, missing V3 engine, oversized rosters, and impossible spatial fits without mutating draft', () => {
    const source = makeRichSource();

    // Classic V2.1 target lacks mission engine
    const classic = getDefaultScenario();
    const classicBefore = structuredClone(classic);
    const classicRes = transferSavedSide(classic, 0, source, 0);
    expect(classicRes.ok).toBe(false);
    expect(classicRes.reasons.some((r) => r.includes('V3') || r.includes('command engine'))).toBe(true);
    expect(classic).toEqual(classicBefore);

    // Occupation requires >= 3 Side A groups with count >= 3
    const smallSide = structuredClone(source);
    smallSide.formations = smallSide.formations.filter((f) => f.armyId !== 0 || f.id === 'shared_1');
    const occupationTarget = newGame(boards.find((b) => b.id === 'v3_district')!, ['default', 'default'], 'occupation');
    expect(checkSavedSideCompatibility(occupationTarget, 0, smallSide, 0).compatible).toBe(false);

    // Reinforce requires Side A to have a reserve and >= 2 groups
    const reinforceTarget = newGame(boards.find((b) => b.id === 'neon_salt_plain_standard')!, ['roman', 'default'], 'reinforce');
    expect(checkSavedSideCompatibility(reinforceTarget, 0, smallSide, 0).compatible).toBe(false);

    // Escort requires platforms on Side A
    const noCart = structuredClone(source);
    delete noCart.formations.find((f) => f.id === 'shared_3')!.platforms;
    const bellstone = createMission('bellstone');
    if (bellstone.mission!.kind === 'escort') {
      expect(checkSavedSideCompatibility(bellstone, 0, noCart, 0).compatible).toBe(false);
    }

    // Combined army size limit rejection
    const oversized = structuredClone(source);
    oversized.formations = Array.from({ length: 8 }, (_, idx) => ({
      ...source.formations[0],
      id: `huge_${idx}`,
      count: 4000,
    }));
    oversized.formations.push(source.formations[3]);
    expect(checkSavedSideCompatibility(reinforceTarget, 0, oversized, 0).compatible).toBe(false);

    // Impossible spatial fit: huge single line that cannot fit on a small map
    const giant = structuredClone(source);
    giant.formations = [
      {
        id: 'giant_line',
        name: 'Impossible Line',
        armyId: 0,
        unitType: 'cavalry',
        count: 4000,
        x: 0,
        z: 100,
        facing: Math.PI,
        shape: 'line',
        stance: 'advance',
      },
      source.formations.find((f) => f.armyId === 1)!,
    ];
    const smallTarget = createMission('court');
    const smallBefore = structuredClone(smallTarget);
    const fitRes = transferSavedSide(smallTarget, 0, giant, 0);
    expect(fitRes.ok).toBe(false);
    expect(fitRes.reasons[0]).toMatch(/Impossible Line|too large|Could not place/i);
    expect(smallTarget).toEqual(smallBefore);

    // Validate default no-customization path remains valid
    const plain = newGame(boards.find((b) => b.id === 'neon_salt_plain_standard')!, ['default', 'default'], 'deathmatch');
    expect(validateScenario(plain).ok).toBe(true);
  });
});
