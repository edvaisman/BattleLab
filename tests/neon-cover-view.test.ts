import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { CoverTruthView, createOpenControlPair } from '../packages/renderer/src/CoverTruthView.js';

describe('CoverTruthView spectator overlay (Issue #43)', () => {
  it('draws authoritative footprints for 24-block, 48-block expanded, pinch blocks, open control, and no-cover patches without mutating state', () => {
    const normal = createMission('district');
    const expanded = createMission('district', { district: 'expanded' });
    expect(() => createOpenControlPair(normal)).toThrow(/both maps/);
    expect(() => createOpenControlPair(createMission('bellstone'))).toThrow(/both maps/);
    const trial = createMission('district');
    trial.mission!.kind = 'control';
    const pair = createOpenControlPair(trial);

    expect(pair.seed).toBe(normal.seed);
    expect(pair.districtScenario.mission!.district).toBe(true);
    expect(pair.openControlScenario.mission!.district).toBe(false);
    expect(pair.openControlScenario.mission!.expanded).toBeUndefined();

    const simNormal = new BattleSimulation(normal);
    const simNormalRef = new BattleSimulation(normal);
    const simExpanded = new BattleSimulation(expanded);
    const simOpen = new BattleSimulation(pair.openControlScenario);

    const view = new CoverTruthView();
    expect(view.isEnabled()).toBe(false);

    // 24-block district with 2 central pinch blocks
    view.setEnabled(true, simNormal);
    expect(view.getStats().blockFootprints).toBe(24);
    expect(view.getStats().pinchBlocks).toBe(2);
    expect(view.getStats().isOpenControl).toBe(false);

    // 48-block expanded district with 2 central pinch blocks
    view.rebuild(simExpanded);
    expect(view.getStats().blockFootprints).toBe(48);
    expect(view.getStats().pinchBlocks).toBe(2);

    // Open control has ZERO ghost buildings and zero cover hatches on open plains
    view.rebuild(simOpen);
    expect(view.getStats().blockFootprints).toBe(0);
    expect(view.getStats().pinchBlocks).toBe(0);
    expect(view.getStats().isOpenControl).toBe(true);
    expect(view.getStats().forestCoverCells).toBe(0);

    // Verify hiding/showing changes zero simulation state across replay
    view.setEnabled(true, simNormal);
    for (let t = 0; t < 120; t++) {
      simNormal.step();
      simNormalRef.step();
    }
    const obs = view.inspectGroup(simNormal, 0);
    expect(obs.hasObservation).toBe(false);
    expect(obs.status).toBe('missing_observation');
    expect(obs.sceneryGameplayEffect).toBe('none');
    expect(simNormal.getStateDigest()).toBe(simNormalRef.getStateDigest());

    view.setEnabled(false);
    expect(view.group.children).toHaveLength(0);
    view.dispose();
  });

  it('distinguishes real terrain forest cover patches from no-cover patches', () => {
    const wooded = createMission('relay', { opponent: 'peer' });
    wooded.terrain.forestDensity = 0.65;
    const simWooded = new BattleSimulation(wooded);
    const view = new CoverTruthView();
    view.setEnabled(true, simWooded);
    expect(view.getStats().blockFootprints).toBe(0);
    expect(view.getStats().forestCoverCells).toBeGreaterThan(0);
    view.dispose();
  });
});
