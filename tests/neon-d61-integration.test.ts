import { describe, expect, it } from 'vitest';
import { profileGame } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  FIXED_DT,
  GuardedV4S3SessionAdapter,
  buildMovingArmyScenario,
  deserializeWithLegacyMigration,
  guardedLoanSubformation,
  restoreWithLegacyMigration,
  runMovingArmySimulation,
  runReliefStudyGame,
  verifyAndGuardReliefHandover,
  verifyPhysicalReplacement,
} from '@battlelab/simulation-core';
import {
  deserializeCheckpoint,
  serializeCheckpoint,
} from '../packages/simulation-core/src/v4/s3/reliability/crashRecovery.js';
import {
  createV4DeputiesState,
  registerCommanderMandate,
  splitSubformation,
} from '../packages/simulation-core/src/v4/s3/deputies/index.js';

function makeRidgeV4(seed: number) {
  const cfg = profileGame('v3_contested_ridge', seed)!;
  cfg.mission!.commandRules = 'profiles-v4';
  return new BattleSimulation(cfg, false);
}

describe('Neon #164 Delivery 61 — Core Repair Integration & Early-Abandonment Fix', () => {
  it('exports D46, D47, D48, and D61 symbols together from simulation-core barrel', () => {
    expect(typeof verifyPhysicalReplacement).toBe('function');
    expect(typeof runReliefStudyGame).toBe('function');
    expect(typeof runMovingArmySimulation).toBe('function');
    expect(typeof buildMovingArmyScenario).toBe('function');
    expect(typeof deserializeWithLegacyMigration).toBe('function');
    expect(typeof restoreWithLegacyMigration).toBe('function');
    expect(typeof verifyAndGuardReliefHandover).toBe('function');
    expect(typeof guardedLoanSubformation).toBe('function');
    expect(typeof GuardedV4S3SessionAdapter).toBe('function');
  });

  it('Gap 1: migrates legacy v3-ckpt-1 saves cleanly and preserves digest parity', () => {
    const seed = 129000001;
    const scenario = profileGame('v3_contested_ridge', seed)!;
    const baseline = new BattleSimulation(scenario, false);
    for (let t = 0; t < 30; t++) baseline.step(FIXED_DT, false);
    const baselineDigest = baseline.getStateDigest();

    const mid = new BattleSimulation(scenario, false);
    for (let t = 0; t < 15; t++) mid.step(FIXED_DT, false);
    const currentRaw = serializeCheckpoint(mid);
    const parsed = JSON.parse(currentRaw) as Record<string, unknown>;
    const legacyPayload = { ...(parsed.payload as Record<string, unknown>) };
    legacyPayload.orders = null;
    legacyPayload.v4Movement = null;
    const legacyRaw = JSON.stringify({
      version: 'v3-ckpt-1',
      scenarioId: parsed.scenarioId,
      seed: parsed.seed,
      agentCount: parsed.agentCount,
      payload: legacyPayload,
    });

    // Core deserializer rejects legacy v3-ckpt-1 envelope
    expect(deserializeCheckpoint(legacyRaw).ok).toBe(false);

    // D61 adapter migrates and deserializes cleanly
    const deser = deserializeWithLegacyMigration(legacyRaw);
    expect(deser.result.ok).toBe(true);
    expect(deser.migrated).toBe(true);

    // D61 adapter restores and matches continuous baseline digest bit-for-bit
    const restored = new BattleSimulation(scenario, false);
    const res = restoreWithLegacyMigration(restored, legacyRaw);
    expect(res.ok).toBe(true);
    expect(res.migrated).toBe(true);
    if (res.ok) expect(res.tick).toBe(15);

    for (let t = 15; t < 30; t++) restored.step(FIXED_DT, false);
    expect(restored.getStateDigest()).toBe(baselineDigest);

    // Current-version checkpoint restores directly without migration
    const directSim = new BattleSimulation(scenario, false);
    const directRes = restoreWithLegacyMigration(directSim, currentRaw);
    expect(directRes.ok).toBe(true);
    expect(directRes.migrated).toBe(false);

    // Unknown version / corrupt JSON still rejected safely
    const badRes = restoreWithLegacyMigration(new BattleSimulation(scenario, false), '{"version":"v99-bad"}');
    expect(badRes.ok).toBe(false);
    expect(badRes.migrated).toBe(false);
  });

  it('Gap 2: eliminates the 11400002 seat-1 mid-step early abandonment race with guardEarlyAbandonment', () => {
    const guarded = runReliefStudyGame(makeRidgeV4(11400002), 1, 'relief_choice', 2400, 8400, {
      guardEarlyAbandonment: true,
    });
    expect(guarded.metrics.earlyAbandonments).toBe(0);
    expect(guarded.finishTick).toBeGreaterThan(0);
  }, 180_000);

  it('Gap 2: enforces combined verifyPhysicalReplacement + guardPostAbandonment on D61 dev seed', () => {
    const seed = 129000002;
    const w = makeRidgeV4(seed);
    const depState = createV4DeputiesState(true);

    const cmdrLeft = registerCommanderMandate(w, depState, {
      id: 'cmdr_left',
      name: 'Lt. Brooks',
      armyId: 0,
      sectorId: 'left_post',
      formationIndices: [1],
      mission: 'Guard left post',
      geographicLimit: { minX: -60, maxX: 10, minZ: -60, maxZ: -10 },
      deadlineTick: 600,
      initialReserveCount: 0,
      contingency: {
        id: 'ctg_left_deadline',
        trigger: 'deadline_pressure',
        threshold: 0.8,
        action: 'hold',
        fallbackX: -28,
        fallbackZ: -34,
      },
      officer: { id: 'off_brooks', name: 'Lt. Brooks', rank: 'Lieutenant' },
      deputyPool: [{ id: 'dep_kane', name: 'Sgt. Kane', rank: 'Sergeant' }],
    });
    registerCommanderMandate(w, depState, {
      id: 'cmdr_center',
      name: 'Capt. Hale',
      armyId: 0,
      sectorId: 'ridge_center',
      formationIndices: [0],
      mission: 'Hold center ridge',
      geographicLimit: { minX: -60, maxX: 10, minZ: -25, maxZ: 25 },
      deadlineTick: 600,
      initialReserveCount: 10,
      contingency: {
        id: 'ctg_center_deadline',
        trigger: 'deadline_pressure',
        threshold: 0.8,
        action: 'hold',
        fallbackX: -24,
        fallbackZ: 0,
      },
      officer: { id: 'off_hale', name: 'Capt. Hale', rank: 'Captain' },
      deputyPool: [{ id: 'dep_ward', name: 'Lt. Ward', rank: 'Lieutenant' }],
    });

    const parentCount = w.formations[1].aliveCount;
    const { subformation } = splitSubformation(w, depState, {
      parentFormationIdx: 1,
      commanderId: cmdrLeft.id,
      count: parentCount,
      orderKind: 'reinforce',
      goalX: -24,
      goalZ: -20,
      deadlineTick: 400,
    });

    const loanRes = guardedLoanSubformation(w, depState, {
      fromCommanderId: cmdrLeft.id,
      toCommanderId: 'cmdr_center',
      subformationId: subformation.id,
      returnByTick: 400,
      reason: 'Emergency center reinforcement',
      newGoalX: -24,
      newGoalZ: 0,
    });
    expect(loanRes.ok).toBe(false);
    expect(loanRes.guard.code).toBe('POST_ABANDONED_BLOCKED');

    // Also verify premature mid-step handedOver flip is reverted on profiles-v4 world
    const rw = makeRidgeV4(129000003);
    const rs = rw.mission!.current;
    const incIdx = 1;
    const repIdx = 8;
    rs.groups[incIdx].field!.inside = 25;
    rs.groups[incIdx].field!.handedOver = true;
    rw.formations[repIdx].centroidX = 200;
    rw.formations[repIdx].centroidZ = 200;

    const combined = verifyAndGuardReliefHandover(rw, rs, incIdx, repIdx, {
      deputiesState: depState,
      fromCommanderId: cmdrLeft.id,
      subformationId: subformation.id,
    });
    expect(combined.allowed).toBe(false);
    expect(combined.revertedPrematureHandover).toBe(true);
    expect(rs.groups[incIdx].field!.handedOver).toBe(false);
    expect(combined.postGuard?.code).toBe('POST_ABANDONED_BLOCKED');
  });

  it('Gap 3: GuardedV4S3SessionAdapter rejects invalid orders without mutating state', () => {
    const seed = 129000004;
    const sim = makeRidgeV4(seed);
    const adapter = new GuardedV4S3SessionAdapter(sim, { controlledArmyId: 0 });
    const validFormationId = sim.formations.find((f) => f.armyId === 0)!.id;

    const digestBefore = sim.getStateDigest();

    const nanRes = adapter.submitValidatedOrder(
      { formationId: validFormationId, targetX: Number.NaN, targetZ: 0, stance: 'hold' },
      'hold',
    );
    expect(nanRes.accepted).toBe(false);
    expect(nanRes.validation.code).toBe('NON_FINITE_COORDS');
    expect(nanRes.receipt.status).toBe('REJECTED');

    const oobRes = adapter.submitValidatedOrder(
      { formationId: validFormationId, targetX: 999999, targetZ: 0, stance: 'hold' },
      'hold',
    );
    expect(oobRes.accepted).toBe(false);
    expect(oobRes.validation.code).toBe('OUT_OF_BOUNDS');
    expect(oobRes.receipt.status).toBe('REJECTED');

    const stanceRes = adapter.submitValidatedOrder(
      { formationId: validFormationId, targetX: 0, targetZ: 0, stance: 'teleport_bad' },
      'hold',
    );
    expect(stanceRes.accepted).toBe(false);
    expect(stanceRes.validation.code).toBe('INVALID_STANCE');
    expect(stanceRes.receipt.status).toBe('REJECTED');

    const unknownRes = adapter.submitValidatedOrder(
      { formationId: 'does_not_exist_formation', targetX: 0, targetZ: 0, stance: 'hold' },
      'hold',
    );
    expect(unknownRes.accepted).toBe(false);
    expect(unknownRes.validation.code).toBe('UNKNOWN_FORMATION');
    expect(unknownRes.receipt.status).toBe('REJECTED');

    expect(adapter.getValidationRejections()).toHaveLength(4);
    expect(sim.getStateDigest()).toBe(digestBefore);

    // Valid order passes validation and queues cleanly
    const okRes = adapter.submitValidatedOrder(
      { formationId: validFormationId, targetX: 0, targetZ: 0, stance: 'hold' },
      'hold',
    );
    expect(okRes.accepted).toBe(true);
    expect(okRes.validation.code).toBe('OK');
    expect(okRes.receipt.status).toBe('QUEUED');
  });

  it('preserves V3 determinism across identical runs on D61 dev seed 129000005', () => {
    const seed = 129000005;
    const cfgA = profileGame('v3_contested_ridge', seed)!;
    const cfgB = profileGame('v3_contested_ridge', seed)!;
    const simA = new BattleSimulation(cfgA, false);
    const simB = new BattleSimulation(cfgB, false);
    for (let t = 0; t < 120; t++) {
      simA.step(FIXED_DT, false);
      simB.step(FIXED_DT, false);
    }
    expect(simA.getStateDigest()).toBe(simB.getStateDigest());
  });
});
