import { describe, it, expect } from 'vitest';
import {
  createMission,
  getDefaultScenario,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';
import { runRuntimeParityCase } from '../tools/parity/runtime-parity-harness.js';

describe('Runtime Parity Suite — Worker, Local Fallback & Replay (Issue #67)', () => {
  it('proves bit-identical Worker, local fallback, scrub, and replay parity on a goal-based V3 match (Bellstone)', () => {
    const sc = createMission('bellstone');
    sc.mission!.engine = 'command-v1';

    const report = runRuntimeParityCase(sc, 80, [{ atTick: 20, groupIndex: 0, order: 'hold' }], 40);

    expect(report.passed).toBe(true);
    expect(report.firstMismatchTick).toBeNull();
    expect(report.workerDigest).toBe(report.localDigest);
    expect(report.workerDigest).toBe(report.replayDigest);
    expect(report.workerOrdersCount).toBe(1);
    expect(report.localOrdersCount).toBe(1);
    expect(report.replayOrdersCount).toBe(1);
    expect(report.observerMutatedState).toBe(false);
    // Browser-only checks are honestly labeled rather than falsely claimed passed
    expect(report.unsupportedInNode.every((u) => u.status === 'unsupported-in-node')).toBe(true);
  });

  it('proves parity on an untimed deathmatch setup with no scored objective', () => {
    const dm = createMission('ridge');
    dm.mission!.kind = 'deathmatch';
    dm.mission!.engine = 'command-v1';
    dm.mission!.seconds = 1800;
    dm.mission!.sustain = 1;

    const report = runRuntimeParityCase(dm, 60, [{ atTick: 15, groupIndex: 0, order: 'join' }], 30);
    expect(report.passed).toBe(true);
    expect(report.workerDigest).toBe(report.localDigest);
    expect(report.workerDigest).toBe(report.replayDigest);
    expect(report.workerOrdersCount).toBe(1);
    expect(report.accepted).toBe(true);
    expect(report.checkpointMatchesReplay).toBe(true);
  });

  it('fails when all three paths would agree only because the requested action was rejected', () => {
    const game = createMission('ridge');
    const report = runRuntimeParityCase(game, 3, [{ atTick: 1, groupIndex: 9999, order: 'hold' }]);
    expect(report.workerOrdersCount).toBe(0);
    expect(report.accepted).toBe(false);
    expect(report.passed).toBe(false);
  });

  it('proves parity on a custom JSON import and a classic V2.1 archive entry', () => {
    // Custom import round-trip
    const custom = createMission('ridge');
    custom.seed = 7777;
    const imported = parseScenarioJson(serializeScenario(custom));
    expect(imported.ok).toBe(true);
    const customReport = runRuntimeParityCase(imported.value!, 50);
    expect(customReport.passed).toBe(true);

    // Classic V2.1 archive entry (Cannae)
    const classic = getDefaultScenario();
    const classicReport = runRuntimeParityCase(classic, 40);
    expect(classicReport.passed).toBe(true);
    expect(classicReport.workerDigest).toBe(classicReport.localDigest);
    expect(classicReport.workerDigest).toBe(classicReport.replayDigest);
  });

  it('proves Worker vs Local Fallback parity on 10k Grand Siege and rejects tampered checkpoints cleanly', () => {
    const grand = createMission('grand');
    const report = runRuntimeParityCase(grand, 12);
    expect(report.passed).toBe(true);
    expect(report.workerDigest).toBe(report.localDigest);
    expect(report.workerDigest).toBe(report.replayDigest);

    // Tampered checkpoint is rejected by validCheckpoint without corrupting running state
    const sim = new BattleSimulation(createMission('bellstone'), true);
    for (let i = 0; i < 20; i++) sim.step(0.05);
    const cp = checkpoint(sim);
    expect(validCheckpoint(cp)).toBe(true);
    const tampered = { ...cp, fingerprint: '0000deadbeef' };
    expect(validCheckpoint(tampered)).toBe(false);
  });

  it('proves Worker, local fallback, and replay parity with #54 AI generals (full-board vs fair) and #61 rally rules active', () => {
    const sc = createMission('bellstone');
    sc.mission!.engine = 'command-v1';
    sc.mission!.generals = ['full-board', 'fair'];
    const report = runRuntimeParityCase(sc, 90, [{ atTick: 25, groupIndex: 0, order: 'hold' }], 45);
    expect(report.passed).toBe(true);
    expect(report.workerDigest).toBe(report.localDigest);
    expect(report.workerDigest).toBe(report.replayDigest);
    expect(report.workerOrdersCount).toBe(1);
    expect(report.observerMutatedState).toBe(false);
  });
});
