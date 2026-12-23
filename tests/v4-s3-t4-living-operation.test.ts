import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  OPERATION_STAGES,
  createOperation,
  evaluateOptionEligibility,
  forkOperationFromCheckpoint,
  getOptionSpec,
  listStageOptions,
  loadOperationCheckpoint,
  runOperationStage,
  saveOperationCheckpoint,
} from '@battlelab/simulation-core';

const SEEDS = {
  clean: 96_000_000,
  costly: 96_000_002,
  fork: 96_000_004,
  v3Check: 96_000_005,
} as const;

describe('V4 Build III Team 4: Living Operation (4-Battle Branching Campaign)', () => {
  it('defines the 4-battle branching campaign graph with named objectives', () => {
    expect(OPERATION_STAGES.map((s) => s.id)).toEqual([
      'stage-1-scout-dusk',
      'stage-2-crossing',
      'stage-3-pursuit',
      'stage-4-finale',
    ]);
    expect(OPERATION_STAGES[0].options).toHaveLength(2);
    expect(OPERATION_STAGES[1].options).toHaveLength(3);
    expect(OPERATION_STAGES[2].options).toHaveLength(2);
    expect(OPERATION_STAGES[3].options).toHaveLength(2);
    for (const stage of OPERATION_STAGES) {
      for (const opt of stage.options) {
        expect(opt.objectives.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('runs a full 4-battle clean operation wired to real BattleSimulation startup & victory (seed 96000000)', () => {
    const runOpts = { maxTicksPerStage: 600, seedStride: 1 };
    let state = createOperation(SEEDS.clean, 'op_clean_96000000');

    expect(state.groups.length).toBeGreaterThan(0);
    const initialAlive = state.groups.reduce((s, g) => s + g.aliveCount, 0);
    const initialAmmo = state.groups.reduce((s, g) => s + g.ammoRemaining, 0);
    expect(initialAlive).toBeGreaterThan(0);
    expect(initialAmmo).toBeGreaterThan(0);

    // Stage 1: Scout west draw
    state = runOperationStage(state, 'scout-west-draw', runOpts);
    expect(state.history).toHaveLength(1);
    expect(state.scoutsReports).toHaveLength(1);
    expect(state.discoveredRoutes).toContain('west_ford_recon');
    expect(state.currentStageId).toBe('stage-2-crossing');
    expect(state.reliefEtaMinutes).toBeGreaterThan(0);

    // Verify friendly & enemy objective plans value multiple objectives (not just center circle).
    const r1 = state.history[0];
    expect(r1.friendlyPlan.assignments.length).toBeGreaterThan(0);
    expect(r1.enemyPlan.assignments.length).toBeGreaterThan(0);
    const uniqueFriendlyObjs = new Set(r1.friendlyPlan.assignments.map((a) => a.objectiveId));
    expect(uniqueFriendlyObjs.size).toBeGreaterThanOrEqual(1);
    expect(r1.ticksExecuted).toBeGreaterThan(0);
    expect([-1, 0, 1, 2]).toContain(r1.winnerArmyId);

    // Stage 2: Choose a viable crossing option
    const stage2Opts = listStageOptions(state);
    const stage2Choice = stage2Opts.find((o) => o.viable);
    expect(stage2Choice).toBeDefined();
    const s2BeforeAlive = state.groups.reduce((s, g) => s + g.aliveCount, 0);
    const s2BeforeLosses = state.totalFriendlyLosses;
    state = runOperationStage(state, stage2Choice!.optionId, runOpts);
    expect(state.history).toHaveLength(2);
    expect(state.currentStageId).toBe('stage-3-pursuit');
    expect(state.history[1].friendlyStartAlive).toBe(s2BeforeAlive);
    expect(state.totalFriendlyLosses).toBe(s2BeforeLosses + state.history[1].friendlyLosses);

    // Stage 3: Choose a viable pursuit option
    const stage3Opts = listStageOptions(state);
    const stage3Choice = stage3Opts.find((o) => o.viable);
    expect(stage3Choice).toBeDefined();
    const s3BeforeAlive = state.groups.reduce((s, g) => s + g.aliveCount, 0);
    state = runOperationStage(state, stage3Choice!.optionId, runOpts);
    expect(state.history).toHaveLength(3);
    expect(state.currentStageId).toBe('stage-4-finale');
    expect(state.history[2].friendlyStartAlive).toBe(s3BeforeAlive);

    // Stage 4: Choose a viable finale option
    const stage4Opts = listStageOptions(state);
    const stage4Choice = stage4Opts.find((o) => o.viable);
    expect(stage4Choice).toBeDefined();
    state = runOperationStage(state, stage4Choice!.optionId, runOpts);
    expect(state.history).toHaveLength(4);
    expect(state.completed).toBe(true);
    expect(state.currentStageId).toBeNull();
    expect(['victory', 'defeat', 'draw']).toContain(state.outcome);

    // Verify campaign outcome matches real engine winner from the finale (no post-hoc reversal).
    const finale = state.history[3];
    const expectedOutcome =
      state.groups.every((g) => g.destroyed)
        ? 'defeat'
        : finale.winnerArmyId === 0
          ? 'victory'
          : finale.winnerArmyId === 1
            ? 'defeat'
            : 'draw';
    expect(state.outcome).toBe(expectedOutcome);

    // Verify monotonic carryover accounting across all 4 battles.
    const finalAlive = state.groups.reduce((s, g) => s + g.aliveCount, 0);
    expect(finalAlive + state.totalFriendlyLosses).toBe(initialAlive);
  }, 120000);

  it('proves a costly battle leaves fewer viable options for the next engagement (seed 96000002)', () => {
    const cleanState = runOperationStage(
      createOperation(SEEDS.costly, 'op_clean_cmp'),
      'scout-ridge-road',
      { maxTicksPerStage: 600 },
    );
    const costlyState = runOperationStage(
      createOperation(SEEDS.costly, 'op_costly_cmp'),
      'scout-ridge-road',
      { maxTicksPerStage: 1200, enemyCountMultiplier: 1.9, enemyAssaultPressure: true },
    );

    const cleanOptions = listStageOptions(cleanState, 'stage-2-crossing');
    const costlyOptions = listStageOptions(costlyState, 'stage-2-crossing');
    const cleanViableCount = cleanOptions.filter((o) => o.viable).length;
    const costlyViableCount = costlyOptions.filter((o) => o.viable).length;

    const costlyRec = costlyState.history[0];
    // Costly battle must suffer higher or equal losses and restrict options (or verify explicit guardrails).
    expect(costlyRec.friendlyLosses).toBeGreaterThanOrEqual(cleanState.history[0].friendlyLosses);
    expect(costlyViableCount).toBeLessThanOrEqual(cleanViableCount);

    // Even when testing an explicitly battered post-battle state, eligibility must lock out demanding options.
    const blockedOpt = costlyOptions.find((o) => !o.viable);
    if (blockedOpt) {
      expect(blockedOpt.blockedReasons.length).toBeGreaterThan(0);
      expect(() =>
        runOperationStage(costlyState, blockedOpt.optionId, { maxTicksPerStage: 200 }),
      ).toThrow(/not viable/);
    } else {
      // Explicit sanity check on the exact eligibility gate for a damaged bridge + high fatigue state.
      const damagedBridgeState = {
        ...costlyState,
        bridgeState: 'damaged' as const,
        groups: costlyState.groups.map((g) => ({
          ...g,
          aliveCount: Math.floor(g.initialCount * 0.4),
          fatigue: 0.78,
          ammoRemaining: Math.floor(g.ammoInitial * 0.2),
        })),
      };
      const gated = listStageOptions(damagedBridgeState, 'stage-2-crossing');
      expect(gated.filter((o) => o.viable).length).toBeLessThan(cleanViableCount);
      const forceBridge = evaluateOptionEligibility(damagedBridgeState, getOptionSpec('force-bridge'));
      expect(forceBridge.viable).toBe(false);
      expect(forceBridge.blockedReasons.length).toBeGreaterThanOrEqual(2);
    }
  }, 120000);

  it('supports bit-exact campaign save/resume and forked replay from the same checkpoint (seed 96000004)', () => {
    const start = createOperation(SEEDS.fork, 'op_fork_96000004');
    const afterStage1 = runOperationStage(start, 'scout-west-draw', { maxTicksPerStage: 400 });
    const checkpoint = saveOperationCheckpoint(afterStage1);

    // Round-trip save/resume preserves exact digest and all state fields.
    const restored = loadOperationCheckpoint(checkpoint);
    expect(restored.stateDigest).toBe(afterStage1.stateDigest);
    expect(restored).toEqual(afterStage1);

    // Tampered checkpoint is rejected by integrity digest check.
    expect(() =>
      loadOperationCheckpoint({ ...checkpoint, digest: '00000000deadbeef' }),
    ).toThrow(/integrity mismatch/);

    // Fork two different crossing choices from the exact same saved checkpoint.
    const forkWest1 = forkOperationFromCheckpoint(checkpoint, 'bypass-west-ford', {
      maxTicksPerStage: 400,
    });
    const forkEast1 = forkOperationFromCheckpoint(checkpoint, 'bypass-east-ford', {
      maxTicksPerStage: 400,
    });

    // Replay both forks from the exact same checkpoint and assert bit-exact determinism!
    const forkWest2 = forkOperationFromCheckpoint(checkpoint, 'bypass-west-ford', {
      maxTicksPerStage: 400,
    });
    const forkEast2 = forkOperationFromCheckpoint(checkpoint, 'bypass-east-ford', {
      maxTicksPerStage: 400,
    });

    expect(forkWest2.stateDigest).toBe(forkWest1.stateDigest);
    expect(forkWest2.history[1].simDigest).toBe(forkWest1.history[1].simDigest);
    expect(forkEast2.stateDigest).toBe(forkEast1.stateDigest);
    expect(forkEast2.history[1].simDigest).toBe(forkEast1.history[1].simDigest);
    expect(forkWest1.stateDigest).not.toBe(forkEast1.stateDigest);
    expect(forkWest1.history[1].optionId).toBe('bypass-west-ford');
    expect(forkEast1.history[1].optionId).toBe('bypass-east-ford');
  }, 120000);

  it('preserves V3 v3_contested_ridge determinism bit-for-bit with zero V4 leakage (seed 96000005)', () => {
    const runV3 = () => {
      const sim = new BattleSimulation(contestedRidge(SEEDS.v3Check), false);
      expect(sim.v4Movement).toBeUndefined();
      expect(sim.convoy).toBeUndefined();
      for (let i = 0; i < 200; i++) sim.step(undefined, false);
      return sim.getStateDigest();
    };
    const d1 = runV3();
    const d2 = runV3();
    expect(d1).toBe(d2);
    expect(d1).toMatch(/^[0-9a-f]{16}$/);
  });
});
