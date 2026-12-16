import { describe, it, expect } from 'vitest';
import {
  createMission,
  getDefaultScenario,
  type MissionId,
  type MissionOptions,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  MatchContinuityAdapter,
  MAX_RETAINED_BRANCHES,
  REENTRY_DESCRIPTORS,
} from '../apps/web/src/continuity/MatchContinuityAdapter.js';

function makeCmd(id: MissionId, opts?: MissionOptions) {
  const s = createMission(id, opts);
  s.mission!.engine = 'command-v1';
  return s;
}

function step(sim: BattleSimulation, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    if (sim.winnerArmyId >= 0) break;
    sim.step(0.05);
  }
}

describe('Match Continuity Adapter — unified live orders, replay & recovery (Issue #60)', () => {
  it('pauses, issues a live order, resumes, saves checkpoint on tab-hide, reloads, and continues bit-identically', () => {
    const adapter = new MatchContinuityAdapter();
    const sim = new BattleSimulation(makeCmd('bellstone'), true);

    // Pause, select a group, issue a legal ward order, resume
    step(sim, 20);
    adapter.setUiState({ paused: true, layout: 'compact' });
    const g0 = sim.formations.find((f) => f.armyId === 0)!;
    const ord = adapter.issueOrder(sim, g0.id, 'plaza-d');
    expect(ord.ok).toBe(true);
    adapter.setUiState({ paused: false });

    // Resume past delivery tick, then simulate tab hide -> save checkpoint
    step(sim, 40);
    const saved = adapter.saveCheckpoint(sim);
    expect(saved.ok).toBe(true);
    expect(saved.value!.mode).toBe('checkpoint');
    expect(REENTRY_DESCRIPTORS.checkpoint.label).toBe('Continue');
    expect(REENTRY_DESCRIPTORS.replay.label).toBe('Replay');
    expect(REENTRY_DESCRIPTORS.recording.label).toBe('Watch recording');

    // Advance original uninterrupted
    step(sim, 80);
    const digestOrig = sim.getStateDigest();
    const scoreOrig = structuredClone(sim.mission!.current.score);

    // Reload from checkpoint and advance the exact same 80 ticks
    const resumed = adapter.continueFromCheckpoint(saved.value!);
    expect(resumed.ok).toBe(true);
    expect(resumed.value!.ui.selectedSide).toBe(0);
    expect(resumed.value!.ui.selectedGroupId).toBe(g0.id);
    expect(resumed.value!.sim.mission!.spec.orders.length).toBe(1);
    step(resumed.value!.sim, 80);

    expect(resumed.value!.sim.getStateDigest()).toBe(digestOrig);
    expect(resumed.value!.sim.mission!.current.score).toEqual(scoreOrig);

    // Replay from portable JSON from tick 0 matches the exact same digest
    const json = adapter.exportPortableReplayJson(sim);
    const replayed = adapter.openReplayFromJson(json);
    expect(replayed.ok).toBe(true);
    expect(replayed.value!.mode).toBe('replay');
    expect(replayed.value!.isLegacyV2).toBe(false);
    step(replayed.value!.sim, 140);
    expect(replayed.value!.sim.getStateDigest()).toBe(digestOrig);
  });

  it('keeps review scrubbing non-destructive, forks deliberately with divergenceTick, and bounds retained branches', () => {
    const adapter = new MatchContinuityAdapter();
    const sim = new BattleSimulation(makeCmd('bellstone'), true);

    // Step to tick 80, issue order at tick 80, step to tick 160
    step(sim, 80);
    const g0 = sim.formations.find((f) => f.armyId === 0)!;
    expect(adapter.issueOrder(sim, g0.id, 'hold').ok).toBe(true);
    step(sim, 80);
    expect(sim.mission!.spec.orders.length).toBe(1);

    // Scrub BEFORE the player order (non-destructive: order tape stays intact)
    const scrubBefore = adapter.scrubToTick(sim, 40);
    expect(scrubBefore.ok).toBe(true);
    expect(sim.tick).toBe(40);
    expect(sim.mission!.spec.orders.length).toBe(1);

    // Scrub AFTER the player order (non-destructive)
    const scrubAfter = adapter.scrubToTick(sim, 120);
    expect(scrubAfter.ok).toBe(true);
    expect(sim.tick).toBe(120);
    expect(sim.mission!.spec.orders.length).toBe(1);

    // Scrub back to tick 40 and deliberately fork
    expect(adapter.scrubToTick(sim, 40).ok).toBe(true);
    const forked = adapter.forkAtCurrentTick(sim, 'Original Bellstone branch');
    expect(forked.ok).toBe(true);
    expect(forked.value!.divergenceTick).toBe(40);
    expect(forked.value!.orders.length).toBe(1);
    // Active sim's future order after tick 40 is now cleanly trimmed
    expect(sim.mission!.spec.orders.length).toBe(0);

    // Verify bounded branch memory
    for (let k = 0; k < MAX_RETAINED_BRANCHES + 4; k++) {
      step(sim, 40);
      expect(adapter.scrubToTick(sim, sim.tick - 20).ok).toBe(true);
      expect(adapter.forkAtCurrentTick(sim, 'Branch ' + k).ok).toBe(true);
    }
    expect(adapter.getArchivedBranches().length).toBeLessThanOrEqual(MAX_RETAINED_BRANCHES);
  });

  it('protects running game on corrupt import, quota refusal, graphics loss, duplicate inputs, empty selection, and withdrawn groups', () => {
    const adapter = new MatchContinuityAdapter();
    const sim = new BattleSimulation(makeCmd('ridge', { outriders: true }), true);
    step(sim, 30);

    // Save a valid checkpoint first
    expect(adapter.saveCheckpoint(sim).ok).toBe(true);
    const beforeDigest = sim.getStateDigest();

    // Corrupt JSON and incompatible future revision fail safely without touching running sim
    expect(adapter.openReplayFromJson('{bad json').ok).toBe(false);
    const badRev = makeCmd('ridge');
    badRev.mission!.revision = 9999;
    expect(adapter.openReplayFromJson(JSON.stringify(badRev)).ok).toBe(false);
    expect(sim.getStateDigest()).toBe(beforeDigest);
    expect(adapter.getLastValidSession()).not.toBeNull();

    // Empty selection, duplicate input, and withdrawn/zero-alive group
    expect(adapter.issueOrder(sim, null, 'hold').ok).toBe(false);
    const g0 = sim.formations.find((f) => f.armyId === 0)!;
    expect(adapter.issueOrder(sim, g0.id, 'hold').ok).toBe(true);
    expect(adapter.issueOrder(sim, g0.id, 'hold').ok).toBe(false); // duplicate on same tick+1
    const g1 = sim.formations.filter((f) => f.armyId === 0)[1];
    g1.aliveCount = 0;
    expect(adapter.issueOrder(sim, g1.id, 'hold').ok).toBe(false);

    // Graphics loss pauses and checkpoints safely
    const gl = adapter.onGraphicsContextLost(sim);
    expect(gl.ok).toBe(true);
    expect(adapter.isGraphicsContextLost()).toBe(true);
    expect(adapter.getUiState().paused).toBe(true);
    adapter.onGraphicsContextRestored();
    expect(adapter.isGraphicsContextLost()).toBe(false);

    // Storage quota refusal degrades cleanly to in-memory portable fallback
    const orig = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('QuotaExceededError');
      },
    });
    try {
      expect(adapter.safeWriteStorage('k', 'portable-payload')).toBe(false);
      expect(adapter.safeReadStorage('k')).toBe('portable-payload');
    } finally {
      if (orig) Object.defineProperty(globalThis, 'localStorage', orig);
      else delete (globalThis as Record<string, unknown>).localStorage;
    }
  });

  it('covers Bellstone, Ridge, Relay Peer, Grand Siege 10k, and negative controls (legacy V2.1 save & non-command fixture)', () => {
    const adapter = new MatchContinuityAdapter();

    // Active V3 maps
    for (const cfg of [
      { id: 'bellstone' as const, opts: undefined, ticks: 25 },
      { id: 'ridge' as const, opts: { outriders: true }, ticks: 25 },
      { id: 'relay' as const, opts: { opponent: 'peer' as const }, ticks: 25 },
      { id: 'grand' as const, opts: undefined, ticks: 15 },
    ]) {
      const sim = new BattleSimulation(makeCmd(cfg.id, cfg.opts), true);
      const caps = adapter.describeCapabilities(sim);
      expect(caps.isV3).toBe(true);
      expect(caps.isCommandTrial).toBe(true);
      expect(caps.canIssueOrders.available).toBe(true);
      step(sim, cfg.ticks);
      const cp = adapter.saveCheckpoint(sim);
      expect(cp.ok).toBe(true);
      const res = adapter.continueFromCheckpoint(cp.value!);
      expect(res.ok).toBe(true);
      expect(res.value!.sim.getStateDigest()).toBe(sim.getStateDigest());
    }

    // Negative control 1: non-command marker fixture (engine omitted)
    const markerSc = createMission('ridge');
    delete markerSc.mission!.engine;
    const markerSim = new BattleSimulation(markerSc, true);
    const markerCaps = adapter.describeCapabilities(markerSim);
    expect(markerCaps.isV3).toBe(true);
    expect(markerCaps.isCommandTrial).toBe(false);
    expect(markerCaps.directiveReasons['plaza-a']).toContain('Unavailable');

    // Negative control 2: legacy V2.1 save — never silently upgraded
    const legacyV2 = getDefaultScenario();
    const legacyImport = adapter.openReplayFromJson(JSON.stringify(legacyV2));
    expect(legacyImport.ok).toBe(true);
    expect(legacyImport.value!.isLegacyV2).toBe(true);
    const legacyCaps = adapter.describeCapabilities(legacyImport.value!.sim);
    expect(legacyCaps.isV3).toBe(false);
    expect(legacyCaps.canIssueOrders.available).toBe(false);
    expect(legacyCaps.canCheckpoint.available).toBe(false);
  });
});
