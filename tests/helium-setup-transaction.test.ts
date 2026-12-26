import { describe, expect, it } from 'vitest';
import {
  getPresetById,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, spawnOffsets, visitPlacement } from '@battlelab/simulation-core';
import { boards, newGame } from '../apps/web/src/battleSetup.js';
import { DeploymentEditorController } from '../apps/web/src/deployment/DeploymentEditorController.js';
import {
  cancelPendingSetupChange,
  commitDeploymentDraft,
  confirmPendingSetupChange,
  hasSavedRoster,
  createSetupTransactionState,
  requestSetupChange,
  resetToFreshStart,
  syncFromCustomizedScenario,
} from '../apps/web/src/setupChanges/index.js';

import { transferSavedSide } from '../apps/web/src/shelf/sides/index.js';

function assertTickZeroParity(scenario: ScenarioV1) {
  const checked = validateScenario(scenario);
  expect(checked.ok, checked.errors.join('; ')).toBe(true);
  const savedJson = serializeScenario(checked.value!);
  const reloaded = parseScenarioJson(savedJson);
  expect(reloaded.ok, reloaded.errors.join('; ')).toBe(true);
  expect(serializeScenario(reloaded.value!)).toBe(savedJson);

  const liveSim = new BattleSimulation(checked.value!, false);
  const savedSim = new BattleSimulation(reloaded.value!, false);
  expect(liveSim.getStateDigest()).toBe(savedSim.getStateDigest());
  expect(liveSim.agentCount).toBe(savedSim.agentCount);
  expect(liveSim.formations.map((f) => [f.id, f.armyId, f.initialCount])).toEqual(
    savedSim.formations.map((f) => [f.id, f.armyId, f.initialCount]),
  );

  // Verify every pinned formation spawns its agents at the exact previewed coordinates.
  const offsets = spawnOffsets(checked.value!);
  for (let idx = 0; idx < checked.value!.formations.length; idx++) {
    const f = checked.value!.formations[idx];
    if (!f.pinned) continue;
    const expected: number[] = [];
    visitPlacement(f, offsets[idx], (x, z) => {
      expected.push(Math.fround(x), Math.fround(z));
    });
    const actual: number[] = [];
    const simForm = liveSim.formations[idx];
    for (let i = 0; i < simForm.initialCount; i++) {
      const k = 4 * (simForm.startAgentIdx + i);
      actual.push(liveSim.kinematicsA[k], liveSim.kinematicsA[k + 1]);
    }
    expect(actual, `tick-0 spawn mismatch for pinned ${f.id}`).toEqual(expected);
  }
  return { liveSim, savedJson };
}

describe('Setup-change transaction (Issue #97)', () => {
  it('preserves a transferred army and opposing pin through general changes, cancel and reset', () => {
    const start = createSetupTransactionState('neon_salt_plain_standard');
    const editor = new DeploymentEditorController(start.draft);
    const idx = start.draft.formations.findIndex(f => f.id === 'sp_b1');
    expect(editor.nudgeGroup(idx, -14, -8).ok).toBe(true);
    const deployed = commitDeploymentDraft(start, editor.commit().scenario!).state;
    const pinned = deployed.draft.formations.find(f => f.id === 'sp_b1');
    const incoming = structuredClone(start.draft);
    incoming.armies[0].name = 'Custom Guard';
    const applied = transferSavedSide(deployed.draft, 0, incoming, 0);
    expect(applied.ok, applied.reasons.join(' ')).toBe(true);
    const synced = syncFromCustomizedScenario(deployed, applied.scenario!);
    expect(synced.synced).toBe(true);
    const swapped = requestSetupChange(synced.state, { kind: 'swap-generals' }).state;
    const edited = requestSetupChange(swapped, { kind: 'general', side: 0, general: 'disciplined-v1' }).state;
    expect(hasSavedRoster(edited.draft, 0)).toBe(true);
    expect(edited.draft.armies[0].name).toBe('Custom Guard');
    expect(edited.draft.formations.find(f => f.id === 'sp_b1')).toEqual(pinned);
    const reset = requestSetupChange(edited, { kind: 'reset-sides' });
    expect(reset.status).toBe('confirm-required');
    expect(cancelPendingSetupChange(reset.state)).toEqual(edited);
    const confirmed = confirmPendingSetupChange(reset.state);
    expect(confirmed.status).toBe('applied');
    expect(hasSavedRoster(confirmed.state.draft, 0)).toBe(false);
    expect(confirmed.state.draft.formations.find(f => f.id === 'sp_b1')).toEqual(pinned);
    assertTickZeroParity(confirmed.state.draft);
  });

  it('reproduces why array indices break on side replacement and preserves edits by stable ID across Deploy -> change -> Customize -> back -> Go', () => {
    const saltPlain = boards.find((b) => b.id === 'neon_salt_plain_standard')!;
    const defaultGame = newGame(saltPlain, ['default', 'default'], 'deathmatch');
    const side0Replaced = newGame(saltPlain, ['han', 'default'], 'deathmatch');

    // Proof of the real index-shift bug: Side 1's sp_b1 starts at index 4 in default,
    // but replaceSide(game, 0, 'han') shifts sp_b1 to index 0 while index 4 becomes Side 0's custom_0_0!
    expect(defaultGame.formations.findIndex((f) => f.id === 'sp_b1')).toBe(4);
    expect(side0Replaced.formations.findIndex((f) => f.id === 'sp_b1')).toBe(0);
    expect(side0Replaced.formations[4].id).toBe('custom_0_0');

    // Now run the full transaction flow: Deploy Side B -> change Side A -> change General -> Customize -> back -> Go.
    let state = createSetupTransactionState('neon_salt_plain_standard');
    const editor = new DeploymentEditorController(state.draft);
    const b1Idx = state.draft.formations.findIndex((f) => f.id === 'sp_b1');
    expect(b1Idx).toBe(4);
    expect(editor.nudgeGroup(b1Idx, -14, -8).ok).toBe(true);
    expect(editor.rotateGroup(b1Idx, Math.PI / 6).ok).toBe(true);
    expect(editor.resizeFrontage(b1Idx, 1.22, 'column').ok).toBe(true);
    const deployed = editor.commit();
    expect(deployed.ok).toBe(true);

    const committed = commitDeploymentDraft(state, deployed.scenario!);
    expect(committed.ok).toBe(true);
    state = committed.state;
    const editedB1 = state.draft.formations.find((f) => f.id === 'sp_b1')!;
    expect(editedB1.pinned).toBe(true);

    // Change Side A (the OTHER side) to Han companies — no warning, Side B sp_b1 preserved despite shifting from index 4 -> 0!
    const sideRes = requestSetupChange(state, { kind: 'side', side: 0, roster: 'han' });
    expect(sideRes.status).toBe('applied');
    if (sideRes.status !== 'applied') return;
    state = sideRes.state;
    expect(sideRes.preservedIds).toEqual(['sp_b1']);
    expect(sideRes.preservedPinnedCount).toBe(1);
    expect(state.draft.formations.findIndex((f) => f.id === 'sp_b1')).toBe(0);
    expect(state.draft.formations.find((f) => f.id === 'sp_b1')).toEqual(editedB1);
    expect(state.draft.armies[0].factionId).toBe('han_dynasty');

    // Change General on Side A — Side B sp_b1 and Side A Han roster stay intact!
    const genRes = requestSetupChange(state, { kind: 'general', side: 0, general: 'daring-v1' });
    expect(genRes.status).toBe('applied');
    if (genRes.status !== 'applied') return;
    state = genRes.state;
    expect(state.draft.mission?.generals).toEqual(['daring-v1', 'fair']);
    expect(state.draft.formations.find((f) => f.id === 'sp_b1')).toEqual(editedB1);

    // Customize: player enters the main editor, edits sp_b1 stance/count and pins sp_b2, then goes back to Setup.
    const customized = structuredClone(state.draft);
    const customB1 = customized.formations.find((f) => f.id === 'sp_b1')!;
    customB1.stance = 'hold';
    customB1.count = 14;
    const customB2 = customized.formations.find((f) => f.id === 'sp_b2')!;
    customB2.pinned = true;
    customB2.z = -92;

    const synced = syncFromCustomizedScenario(state, customized);
    expect(synced.synced).toBe(true);
    state = synced.state;
    expect(state.editedFormationIds).toEqual(expect.arrayContaining(['sp_b1', 'sp_b2']));

    // Back in Setup: change Objective to authored (Salt Plain's control circle), then Hold, and Swap Generals, then Go!
    const authoredRes = requestSetupChange(state, { kind: 'mode', mode: 'authored' });
    expect(authoredRes.status).toBe('applied');
    if (authoredRes.status !== 'applied') return;
    state = authoredRes.state;
    expect(state.draft.mission?.kind).toBe('control');

    const modeRes = requestSetupChange(state, { kind: 'mode', mode: 'hold' });
    expect(modeRes.status).toBe('applied');
    if (modeRes.status !== 'applied') return;
    state = modeRes.state;
    expect(state.draft.mission?.kind).toBe('hold');

    const swapRes = requestSetupChange(state, { kind: 'swap-generals' });
    expect(swapRes.status).toBe('applied');
    if (swapRes.status !== 'applied') return;
    state = swapRes.state;
    expect(state.draft.mission?.generals).toEqual(['fair', 'daring-v1']);

    // Final validated Go setup retains Deploy + Side A Han + Customize edits + Control + Swap Generals,
    // and played tick-zero BattleSimulation matches saved JSON identically!
    const finalB1 = state.draft.formations.find((f) => f.id === 'sp_b1')!;
    const finalB2 = state.draft.formations.find((f) => f.id === 'sp_b2')!;
    expect(finalB1).toEqual(customB1);
    expect(finalB2).toEqual(customB2);
    expect(state.draft.armies[0].factionId).toBe('han_dynasty');
    assertTickZeroParity(state.draft);
  });

  it('keeps ordinary unedited starts short with zero warnings and byte-identical to newGame', () => {
    let state = createSetupTransactionState('neon_salt_plain_standard');
    const r1 = requestSetupChange(state, { kind: 'side', side: 0, roster: 'han' });
    expect(r1.status).toBe('applied');
    if (r1.status !== 'applied') return;
    state = r1.state;

    const r2 = requestSetupChange(state, { kind: 'side', side: 1, roster: 'riders' });
    expect(r2.status).toBe('applied');
    if (r2.status !== 'applied') return;
    state = r2.state;

    const r3 = requestSetupChange(state, { kind: 'map', map: 'v3_bellstone' });
    expect(r3.status).toBe('applied');
    if (r3.status !== 'applied') return;
    state = r3.state;

    const expected = newGame(
      boards.find((b) => b.id === 'v3_bellstone')!,
      ['default', 'default'],
      'deathmatch',
    );
    expect(serializeScenario(state.draft)).toBe(serializeScenario(expected));
  });

  it('previews exact lost edits on genuinely conflicting changes, retains everything on cancel, and leaves no stale roster on confirm', () => {
    let state = createSetupTransactionState('neon_salt_plain_standard');
    const editor = new DeploymentEditorController(state.draft);
    // Move Side A sp_a1 and Side B sp_b1.
    const a1Idx = state.draft.formations.findIndex((f) => f.id === 'sp_a1');
    const b1Idx = state.draft.formations.findIndex((f) => f.id === 'sp_b1');
    expect(editor.nudgeGroup(a1Idx, -18, 6).ok).toBe(true);
    expect(editor.nudgeGroup(b1Idx, 18, -6).ok).toBe(true);
    state = commitDeploymentDraft(state, editor.commit().scenario!).state;

    const snapshotBeforeConflict = structuredClone(state);
    const historyLenBefore = state.history.length;

    // 1. Replacing Side B (which HAS an edit) requires confirmation, previews sp_b1, and notes Side A is kept.
    const conflict = requestSetupChange(state, { kind: 'side', side: 1, roster: 'riders' });
    expect(conflict.status).toBe('confirm-required');
    if (conflict.status !== 'confirm-required') return;
    expect(conflict.pending.canConfirm).toBe(true);
    expect(conflict.pending.lostEdits).toHaveLength(1);
    expect(conflict.pending.lostEdits[0].id).toBe('sp_b1');
    expect(conflict.pending.lostEdits[0].pinned).toBe(true);
    expect(conflict.pending.preservedSummary).toMatch(/Side A edits \(1 group, 1 pinned\) will be kept/);

    // Cancel retains exact draft, chosen controls, pins, history, and setup availability.
    const afterCancel = cancelPendingSetupChange(conflict.state);
    expect(afterCancel.pending).toBeNull();
    expect(afterCancel.selection).toEqual(snapshotBeforeConflict.selection);
    expect(afterCancel.draft).toEqual(snapshotBeforeConflict.draft);
    expect(afterCancel.editedFormationIds).toEqual(snapshotBeforeConflict.editedFormationIds);
    expect(afterCancel.history).toHaveLength(historyLenBefore);
    expect(afterCancel.available).toBe(true);

    // Re-request and Confirm: Side B cleanly becomes riders (no stale sp_b1!), while Side A sp_a1 stays pinned!
    const retry = requestSetupChange(afterCancel, { kind: 'side', side: 1, roster: 'riders' });
    expect(retry.status).toBe('confirm-required');
    if (retry.status !== 'confirm-required') return;
    const confirmed = confirmPendingSetupChange(retry.state);
    expect(confirmed.status).toBe('applied');
    if (confirmed.status !== 'applied') return;
    state = confirmed.state;
    expect(state.selection.sides).toEqual(['default', 'riders']);
    expect(state.draft.formations.some((f) => f.id === 'sp_b1')).toBe(false);
    expect(state.draft.formations.filter((f) => f.armyId === 1).every((f) => f.unitType === 'cavalry')).toBe(true);
    expect(state.draft.formations.find((f) => f.id === 'sp_a1')).toEqual(
      snapshotBeforeConflict.draft.formations.find((f) => f.id === 'sp_a1'),
    );

    // 2. Reset sides when ONLY Side B is non-default: since Side B riders is unedited, resets Side B back to default
    // with ZERO warning while keeping Side A sp_a1 intact!
    const resetRes = requestSetupChange(state, { kind: 'reset-sides' });
    expect(resetRes.status).toBe('applied');
    if (resetRes.status !== 'applied') return;
    state = resetRes.state;
    expect(state.selection.sides).toEqual(['default', 'default']);
    expect(state.draft.formations.find((f) => f.id === 'sp_a1')?.pinned).toBe(true);

    // 3. Map change genuinely discards Side A sp_a1 -> confirm-required -> Cancel retains -> Confirm clears stale roster.
    const beforeMap = structuredClone(state);
    const mapConflict = requestSetupChange(state, { kind: 'map', map: 'v3_bellstone' });
    expect(mapConflict.status).toBe('confirm-required');
    if (mapConflict.status !== 'confirm-required') return;
    expect(mapConflict.pending.lostEdits.some((e) => e.id === 'sp_a1' && e.pinned)).toBe(true);

    const cancelledMap = cancelPendingSetupChange(mapConflict.state);
    expect(cancelledMap.selection).toEqual(beforeMap.selection);
    expect(cancelledMap.draft).toEqual(beforeMap.draft);
    expect(cancelledMap.history).toHaveLength(beforeMap.history.length);

    const confirmedMap = confirmPendingSetupChange(mapConflict.state);
    expect(confirmedMap.status).toBe('applied');
    if (confirmedMap.status !== 'applied') return;
    expect(confirmedMap.state.selection.map).toBe('v3_bellstone');
    expect(confirmedMap.state.draft.formations.some((f) => f.id === 'sp_a1')).toBe(false);
    expect(confirmedMap.state.editedFormationIds).toEqual([]);
    assertTickZeroParity(confirmedMap.state.draft);
  });

  it('catches cross-side spawn overlap and dependent mission reference conflicts instead of silently dropping or breaking validation', () => {
    // A. Cross-side overlap: move Side A sp_a1 onto Side B Mongol riders' starting coordinate (-39, -80),
    // while keeping sp_a2 safely pinned on Side A's side.
    let state = createSetupTransactionState('neon_salt_plain_standard');
    const editor = new DeploymentEditorController(state.draft);
    expect(editor.moveGroup(0, -39, -80).ok).toBe(true);
    expect(editor.nudgeGroup(1, -12, 10).ok).toBe(true);
    state = commitDeploymentDraft(state, editor.commit().scenario!).state;

    const overlapRes = requestSetupChange(state, { kind: 'side', side: 1, roster: 'riders' });
    expect(overlapRes.status).toBe('confirm-required');
    if (overlapRes.status !== 'confirm-required') return;
    expect(overlapRes.pending.lostEdits).toHaveLength(1);
    expect(overlapRes.pending.lostEdits[0].id).toBe('sp_a1');
    expect(overlapRes.pending.lostEdits[0].detail).toMatch(/overlaps/i);
    expect(overlapRes.pending.preservedSummary).toMatch(/Side A edits \(1 group, 1 pinned\) will be kept/);

    // Confirming resets ONLY the colliding sp_a1 while preserving non-colliding sp_a2!
    const resolved = confirmPendingSetupChange(overlapRes.state);
    expect(resolved.status).toBe('applied');
    if (resolved.status !== 'applied') return;
    expect(resolved.state.draft.formations.find((f) => f.id === 'sp_a2')?.pinned).toBe(true);
    expect(resolved.state.draft.formations.find((f) => f.id === 'sp_a1')?.pinned).not.toBe(true);
    assertTickZeroParity(resolved.state.draft);

    // B. Dependent reference conflict: dated plaza-a order on Market District when switching from plazas -> control.
    let districtState = createSetupTransactionState('v3_district');
    const plazasRes = requestSetupChange(districtState, { kind: 'mode', mode: 'authored' });
    expect(plazasRes.status).toBe('applied');
    if (plazasRes.status !== 'applied') return;
    districtState = plazasRes.state;
    const withOrder = structuredClone(districtState.draft);
    withOrder.mission!.orders = [
      { tick: 20, group: withOrder.formations[0].id, order: 'plaza-a' },
    ];
    districtState = syncFromCustomizedScenario(districtState, withOrder).state;

    const modeConflict = requestSetupChange(districtState, { kind: 'mode', mode: 'control' });
    expect(modeConflict.status).toBe('confirm-required');
    if (modeConflict.status !== 'confirm-required') return;
    expect(modeConflict.pending.lostEdits.some((e) => e.scope === 'orders')).toBe(true);
    const modeConfirmed = confirmPendingSetupChange(modeConflict.state);
    expect(modeConfirmed.status).toBe('applied');
    if (modeConfirmed.status !== 'applied') return;
    expect(modeConfirmed.state.draft.mission?.orders).toEqual([]);
    assertTickZeroParity(modeConfirmed.state.draft);
  });

  it('treats no-op changes and invalid requests safely without mutating draft, pins, or history', () => {
    let state = createSetupTransactionState('neon_salt_plain_standard');
    const editor = new DeploymentEditorController(state.draft);
    expect(editor.nudgeGroup(0, -10, 4).ok).toBe(true);
    state = commitDeploymentDraft(state, editor.commit().scenario!).state;
    const before = structuredClone(state);

    // No-op requests
    expect(requestSetupChange(state, { kind: 'map', map: 'neon_salt_plain_standard' }).status).toBe('noop');
    expect(requestSetupChange(state, { kind: 'side', side: 0, roster: 'default' }).status).toBe('noop');
    expect(requestSetupChange(state, { kind: 'mode', mode: 'deathmatch' }).status).toBe('noop');
    expect(requestSetupChange(state, { kind: 'general', side: 0, general: 'fair' }).status).toBe('noop');
    expect(requestSetupChange(state, { kind: 'swap-generals' }).status).toBe('noop');
    expect(requestSetupChange(state, { kind: 'reset-sides' }).status).toBe('noop');
    expect(requestSetupChange(state, { kind: 'role', role: 'watch' }).status).toBe('noop');
    expect(state).toEqual(before);

    // Invalid requests cannot be confirmed and cancelling retains everything
    const badMap = requestSetupChange(state, { kind: 'map', map: 'nonexistent_board' });
    expect(badMap.status).toBe('invalid');
    if (badMap.status === 'invalid') {
      expect(badMap.pending.canConfirm).toBe(false);
      expect(cancelPendingSetupChange(badMap.state)).toEqual(before);
    }

    const badRoster = requestSetupChange(state, { kind: 'side', side: 0, roster: 'invalid_roster' });
    expect(badRoster.status).toBe('invalid');
    if (badRoster.status === 'invalid') {
      expect(cancelPendingSetupChange(badRoster.state)).toEqual(before);
    }
  });

  it('handles canceled navigation and a clean fresh start after an imported JSON or V2.1 legacy scenario', () => {
    // 1. User makes edits in launcher, then cancels an in-progress Deploy draft -> applied draft stays intact.
    let state = createSetupTransactionState('neon_salt_plain_standard');
    const ed1 = new DeploymentEditorController(state.draft);
    expect(ed1.nudgeGroup(0, -16, 8).ok).toBe(true);
    state = commitDeploymentDraft(state, ed1.commit().scenario!).state;
    const appliedJson = serializeScenario(state.draft);

    const ed2 = new DeploymentEditorController(state.draft);
    expect(ed2.nudgeGroup(0, 40, -20).ok).toBe(true);
    expect(ed2.requestCancel(() => true).cancelled).toBe(true);
    expect(serializeScenario(state.draft)).toBe(appliedJson);

    // 2. Imported custom scenario (with custom pinned groups and legacy V2.1 without mission)
    const importedCustom = structuredClone(state.draft);
    importedCustom.id = 'imported_ambush';
    importedCustom.name = 'Imported Custom Ambush';
    importedCustom.formations[0].name = 'Imported Scout';
    const parsedCustom = parseScenarioJson(serializeScenario(importedCustom));
    expect(parsedCustom.ok).toBe(true);

    // Legacy V2.1 scenario without mission cannot be falsely hydrated behind a V3 command board label.
    const legacyV21 = getPresetById('granicus_river')!;
    expect(legacyV21.mission).toBeUndefined();
    const legacySync = syncFromCustomizedScenario(state, legacyV21);
    expect(legacySync.synced).toBe(false);

    // Fresh start after import clears every stale pre-import edit and imported formation cleanly!
    const fresh = resetToFreshStart('v3_contested_ridge');
    expect(fresh.selection.map).toBe('v3_contested_ridge');
    expect(fresh.selection.sides).toEqual(['default', 'default']);
    expect(fresh.editedFormationIds).toEqual([]);
    expect(fresh.removedFormationIds).toEqual([]);
    expect(fresh.pending).toBeNull();
    expect(fresh.draft.formations.some((f) => f.id === 'sp_a1' || f.name === 'Imported Scout')).toBe(false);
    expect(fresh.draft.formations.every((f) => !f.pinned)).toBe(true);
    assertTickZeroParity(fresh.draft);
  });

  it('preserves pinned groups on 20-group Contested Ridge across Side A replacement (index 10..19 -> 0..9), generals, and mode toggles', () => {
    let state = createSetupTransactionState('v3_contested_ridge');
    const side1Formations = state.draft.formations.filter((f) => f.armyId === 1);
    expect(side1Formations).toHaveLength(10);
    const targetA = side1Formations[0];
    const targetB = side1Formations[9];
    const idxA = state.draft.formations.findIndex((f) => f.id === targetA.id);
    const idxB = state.draft.formations.findIndex((f) => f.id === targetB.id);
    expect(idxA).toBeGreaterThanOrEqual(10);

    const editor = new DeploymentEditorController(state.draft);
    expect(editor.nudgeGroup(idxA, -8, -6).ok).toBe(true);
    expect(editor.nudgeGroup(idxB, 6, -6).ok).toBe(true);
    state = commitDeploymentDraft(state, editor.commit().scenario!).state;
    const pinnedA = structuredClone(state.draft.formations.find((f) => f.id === targetA.id)!);
    const pinnedB = structuredClone(state.draft.formations.find((f) => f.id === targetB.id)!);

    // Replace Side 0 (10 groups -> 4 groups Han): Side 1 shifts from indices 10..19 to 0..9!
    const side0Res = requestSetupChange(state, { kind: 'side', side: 0, roster: 'han' });
    expect(side0Res.status).toBe('applied');
    if (side0Res.status !== 'applied') return;
    state = side0Res.state;
    expect(state.draft.formations.findIndex((f) => f.id === targetA.id)).toBe(0);
    expect(state.draft.formations.find((f) => f.id === targetA.id)).toEqual(pinnedA);
    expect(state.draft.formations.find((f) => f.id === targetB.id)).toEqual(pinnedB);

    // Toggle objective deathmatch -> authored and change generals
    const dmRes = requestSetupChange(state, { kind: 'mode', mode: 'deathmatch' });
    expect(dmRes.status).toBe('applied');
    if (dmRes.status !== 'applied') return;
    state = dmRes.state;

    const genRes = requestSetupChange(state, { kind: 'general', side: 1, general: 'maneuvering-v1' });
    expect(genRes.status).toBe('applied');
    if (genRes.status !== 'applied') return;
    state = genRes.state;

    expect(state.draft.formations.find((f) => f.id === targetA.id)).toEqual(pinnedA);
    expect(state.draft.formations.find((f) => f.id === targetB.id)).toEqual(pinnedB);
    assertTickZeroParity(state.draft);
  });

  it('previews mission prerequisite conflicts on Bellstone when Customize removes groups required for Town occupation', () => {
    let state = createSetupTransactionState('v3_bellstone');
    expect(state.selection.mode).toBe('deathmatch');

    // In Customize, remove two Side 0 groups so only 2 visiting groups remain (valid for deathmatch, invalid for occupation).
    const customized = structuredClone(state.draft);
    const side0 = customized.formations.filter((f) => f.armyId === 0);
    const removedIds = new Set(side0.slice(2).map((f) => f.id));
    customized.formations = customized.formations.filter((f) => !removedIds.has(f.id));
    const synced = syncFromCustomizedScenario(state, customized);
    expect(synced.synced).toBe(true);
    state = synced.state;
    expect(state.removedFormationIds.length).toBeGreaterThanOrEqual(2);

    // Requesting authored (Town occupation) requires >= 3 visiting groups -> confirm-required with exact lost edits!
    const before = structuredClone(state);
    const conflict = requestSetupChange(state, { kind: 'mode', mode: 'authored' });
    expect(conflict.status).toBe('confirm-required');
    if (conflict.status !== 'confirm-required') return;
    expect(conflict.pending.summary).toMatch(/three visiting groups/i);
    expect(conflict.pending.lostEdits.some((e) => e.detail.includes('removed'))).toBe(true);

    // Cancel retains the 2-group draft untouched.
    expect(cancelPendingSetupChange(conflict.state)).toEqual(before);

    // Confirm cleanly restores valid Bellstone Town occupation with tick-0 parity.
    const confirmed = confirmPendingSetupChange(conflict.state);
    expect(confirmed.status).toBe('applied');
    if (confirmed.status !== 'applied') return;
    expect(confirmed.state.draft.mission?.kind).toBe('occupation');
    expect(confirmed.state.draft.formations.filter((f) => f.armyId === 0).length).toBeGreaterThanOrEqual(3);
    assertTickZeroParity(confirmed.state.draft);
  });
});
