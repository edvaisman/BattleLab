import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SquadFollowView } from '../packages/renderer/src/SquadFollowView.js';

describe('SquadFollowView inspector (Issue #44)', () => {
  it('lists squads dynamically, tracks per-member paths and real pairs, exits follow cleanly, and matches stock replay digest', () => {
    const peer = createMission('relay', { opponent: 'peer' });
    const simStock = new BattleSimulation(peer);
    const simView = new BattleSimulation(peer);
    const sf = new SquadFollowView();

    // Dynamic chips with zero hard-coded IDs/names
    const defenderChips = sf.getSquadChips(simView, 1);
    expect(defenderChips).toHaveLength(4);
    expect(defenderChips.every((c) => c.isPairedDrill && c.aliveCount === 10)).toBe(true);

    // Select squad 0 with opt-in follow
    sf.selectGroup(0, true);
    for (let t = 0; t < 160; t++) {
      simStock.step();
      simView.step();
      sf.sample(simView);
    }

    const st = sf.getStats();
    expect(st.selectedGroup).toBe(0);
    expect(st.followCamera).toBe(true);
    expect(st.trackedMembers).toBe(10);
    expect(st.activePairLinks).toBe(5);
    expect(st.renderedTrackSegments).toBeGreaterThan(0);
    expect(sf.getFollowTarget()).not.toBeNull();

    // Manual pan exits opt-in camera follow without losing selection
    sf.exitFollowOnManualPan();
    expect(sf.getStats().followCamera).toBe(false);
    expect(sf.getStats().selectedGroup).toBe(0);
    expect(sf.getFollowTarget()).toBeNull();

    // Bit-identical replay ON vs OFF
    expect(simView.getStateDigest()).toBe(simStock.getStateDigest());

    // Deselect & dispose cleanly
    sf.selectGroup(null);
    expect(sf.group.children).toHaveLength(0);
    sf.dispose();
  });

  it('works on unrelated mixed mission without pair drill and handles 0 living members + reset cleanly', () => {
    const mixed = createMission('district', { district: 'village' });
    const sim = new BattleSimulation(mixed);
    const sf = new SquadFollowView();

    const chips = sf.getSquadChips(sim);
    expect(chips.length).toBeGreaterThan(0);
    sf.selectGroup(0, false);
    for (let t = 0; t < 40; t++) {
      sim.step();
      sf.sample(sim);
    }
    expect(sf.getStats().livingMembers).toBeGreaterThan(0);

    // Rewind / reset on fresh sim
    const fresh = new BattleSimulation(mixed);
    sf.sample(fresh);
    expect(sf.getStats().lastTick).toBe(0);

    // Out-of-range group index / 0 living members safety
    sf.selectGroup(999, true);
    sf.sample(fresh);
    expect(sf.getFollowTarget()).toBeNull();
    sf.dispose();
  });
});
