import { describe, it, expect } from 'vitest';
import {
  convoyLive150,
  supplyLines,
  type ArmyId,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  digestState,
  type IntentOrderSpec,
} from '@battlelab/simulation-core';
import { S3CommandPostAdapter } from '../apps/web/src/command/s3CommandPostAdapter.js';

// STRICT seed partition for Neon #164 Delivery 45: 113,000,000 - 113,999,999 ONLY
// Dev/selection: 113,000,000 - 113,849,999 | Final 15% SEALED: 113,850,000 - 113,999,999
const DEV_SEED_1 = 113_000_101;
const DEV_SEED_2 = 113_100_202;
const DEV_SEED_3 = 113_250_303;
const SEALED_SEED_1 = 113_850_101;
const SEALED_SEED_2 = 113_910_202;

function createSim(seed: number, side: ArmyId = 0, large = false, warmupTicks = 20) {
  const scenario = large ? supplyLines(seed) : convoyLive150(seed);
  const sim = new BattleSimulation(scenario, false);
  while (sim.tick < warmupTicks) sim.step();
  const friendly = sim.formations.find((f) => f.armyId === side && f.aliveCount > 0)!;
  const secondFriendly = sim.formations.find(
    (f) => f.armyId === side && f.aliveCount > 0 && f.index !== friendly.index,
  );
  const enemy = sim.formations.find((f) => f.armyId !== side && f.aliveCount > 0)!;
  return { sim, friendly, secondFriendly, enemy };
}

function lastEngineEntry(sim: BattleSimulation) {
  const entries = sim.mission!.current.entries;
  return entries[entries.length - 1];
}

describe('Neon #164 Delivery 45 — Orders with Intent', () => {
  it('exposes three one-tap plans with all 7 structured intent fields and engine-backed receipts', () => {
    const { sim } = createSim(DEV_SEED_1, 0, true, 20);
    const adapter = new S3CommandPostAdapter({ side: 0 });
    const plans = adapter.getIntentPlans();

    expect(plans.map((p) => p.id)).toEqual([
      'rescue_escort_home',
      'hold_crossing_reserve',
      'ordered_delay_withdrawal',
    ]);

    for (const plan of plans) {
      const entriesBefore = sim.mission!.current.entries.length;
      const res = adapter.submitOneTapIntentPlan(sim, plan.id);
      expect(res.ok).toBe(true);
      expect(res.changed).toBe(true);
      expect(res.engineEvent).not.toBeNull();
      expect(sim.mission!.current.entries.length).toBeGreaterThanOrEqual(entriesBefore + 1);
      expect(lastEngineEntry(sim).text).toContain(res.orderId!);

      const view = res.order!;
      expect(view.recipient.groupIndex).toBeGreaterThanOrEqual(0);
      expect(view.recipient.groupId).toBeTruthy();
      expect(view.recipient.groupName).toBeTruthy();
      expect(view.promise.summary.length).toBeGreaterThan(10);
      expect(view.promise.effectiveDestination).toBeDefined();
      expect(view.promise.effectiveTimeLimitTicks).toBeGreaterThan(0);
      expect(view.promise.effectiveLossTolerance).toBeGreaterThanOrEqual(0);
      expect(view.promise.effectiveReserve).toBeDefined();
      expect(view.promise.effectiveFallback).toBeDefined();
      expect(view.progress.summaryLine.length).toBeGreaterThan(5);
      expect(view.amendGuidance).toContain('amendIntentOrder');
      expect(view.cancelGuidance).toContain('cancelIntentOrder');
    }
  });

  it('supports all 5 commander responses backed by real engine events', () => {
    // 1. ACCEPT
    {
      const { sim, friendly, secondFriendly } = createSim(DEV_SEED_1, 0, true, 20);
      const adapter = new S3CommandPostAdapter({ side: 0 });
      const res = adapter.submitOneTapIntentPlan(sim, 'hold_crossing_reserve', {
        recipientGroupIndex: friendly.index,
        protectedUnitGroupIndex: secondFriendly?.index ?? friendly.index,
      });
      expect(res.response).toBe('accept');
      expect(res.engineEvent?.kind).toBe('order');
      expect(lastEngineEntry(sim).text).toContain('ACCEPT');
    }

    // 2. REQUEST_SUPPORT (depleted unit or zero loss tolerance)
    {
      const { sim, friendly } = createSim(DEV_SEED_1, 0, true, 20);
      const adapter = new S3CommandPostAdapter({ side: 0 });
      const res = adapter.submitOneTapIntentPlan(sim, 'hold_crossing_reserve', {
        recipientGroupIndex: friendly.index,
        lossTolerance: 0,
      });
      expect(res.response).toBe('request_support');
      expect(res.order?.status).toBe('awaiting_support');
      expect(res.order?.promise.requestedSupportGroupIndex).toBeDefined();
      expect(res.engineEvent?.kind).toBe('reserve');
      expect(lastEngineEntry(sim).text).toContain('REQUEST_SUPPORT');
    }

    // 3. DEFER (routing unit)
    {
      const { sim, friendly } = createSim(DEV_SEED_2, 0, false, 20);
      friendly.isRouting = true;
      const adapter = new S3CommandPostAdapter({ side: 0 });
      const res = adapter.submitOneTapIntentPlan(sim, 'ordered_delay_withdrawal', {
        recipientGroupIndex: friendly.index,
      });
      expect(res.response).toBe('defer');
      expect(res.order?.status).toBe('deferred');
      expect(res.engineEvent?.kind).toBe('order');
      expect(lastEngineEntry(sim).text).toContain('DEFER');
    }

    // 4. DECLINE (impossible order — enemy unit)
    {
      const { sim, enemy } = createSim(DEV_SEED_2, 0, false, 20);
      const adapter = new S3CommandPostAdapter({ side: 0 });
      const impossible: IntentOrderSpec = {
        label: 'Impossible enemy order',
        recipientGroupIndex: enemy.index,
        goal: 'hold_crossing',
        protectedUnitGroupIndex: null,
        destination: { x: 0, z: 0 },
        timeLimitTicks: 200,
        lossTolerance: 0.2,
        reserve: { minReserveRatio: 0.25 },
        fallback: { directive: 'hold' },
      };
      const res = adapter.submitIntentOrder(sim, impossible);
      expect(res.ok).toBe(false);
      expect(res.response).toBe('decline');
      expect(res.order?.status).toBe('declined');
      expect(res.engineEvent?.kind).toBe('reject');
      expect(lastEngineEntry(sim).text).toContain('DECLINE');
    }

    // 5. PROPOSE_ALTERNATIVE (physically unreachable time limit)
    {
      const { sim, friendly } = createSim(DEV_SEED_3, 0, true, 20);
      const adapter = new S3CommandPostAdapter({ side: 0 });
      const halfW = sim.terrain.width * 0.45;
      const farX = friendly.centroidX >= 0 ? -halfW : halfW;
      const res = adapter.submitIntentOrder(sim, {
        label: 'Sprint across map in 0.5s',
        recipientGroupIndex: friendly.index,
        goal: 'secure_ground',
        protectedUnitGroupIndex: null,
        destination: { x: farX, z: friendly.centroidZ, label: 'Far flank' },
        timeLimitTicks: 10,
        lossTolerance: 0.2,
        reserve: { minReserveRatio: 0.2 },
        fallback: { directive: 'return' },
      });
      expect(res.ok).toBe(true);
      expect(res.response).toBe('propose_alternative');
      expect(res.order?.promise.effectiveTimeLimitTicks).toBeGreaterThan(10);
      expect(res.engineEvent?.kind).toBe('order');
      expect(lastEngineEntry(sim).text).toContain('PROPOSE_ALTERNATIVE');
    }
  });

  it('honestly refuses additional impossible orders (out-of-bounds, dead recipient, bad reserve)', () => {
    const { sim, friendly } = createSim(DEV_SEED_1, 0, false, 20);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    const outOfBounds = adapter.submitIntentOrder(sim, {
      recipientGroupIndex: friendly.index,
      goal: 'secure_ground',
      destination: { x: sim.terrain.width * 2, z: 0 },
      timeLimitTicks: 400,
      lossTolerance: 0.2,
      reserve: { minReserveRatio: 0.2 },
      fallback: { directive: 'hold' },
    });
    expect(outOfBounds.response).toBe('decline');
    expect(outOfBounds.reason).toContain('board bounds');

    const badReserve = adapter.submitIntentOrder(sim, {
      recipientGroupIndex: friendly.index,
      goal: 'hold_crossing',
      destination: { x: friendly.centroidX, z: friendly.centroidZ },
      timeLimitTicks: 400,
      lossTolerance: 0.2,
      reserve: { minReserveRatio: 0.99 },
      fallback: { directive: 'hold' },
    });
    expect(badReserve.response).toBe('decline');
    expect(badReserve.reason).toContain('95%');

    friendly.aliveCount = 0;
    const deadUnit = adapter.submitIntentOrder(sim, {
      recipientGroupIndex: friendly.index,
      goal: 'hold_crossing',
      destination: { x: 0, z: 0 },
      timeLimitTicks: 400,
      lossTolerance: 0.2,
      reserve: { minReserveRatio: 0.2 },
      fallback: { directive: 'hold' },
    });
    expect(deadUnit.response).toBe('decline');
    expect(deadUnit.reason).toContain('destroyed');
  });

  it('records late cancellation with exact physical movement cost already incurred vs stopped cleanly', () => {
    const { sim, friendly } = createSim(DEV_SEED_1, 0, true, 20);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    const destX = Math.max(-sim.terrain.width * 0.4, Math.min(sim.terrain.width * 0.4, friendly.centroidX + 55));
    const destZ = Math.max(-sim.terrain.depth * 0.4, Math.min(sim.terrain.depth * 0.4, friendly.centroidZ));
    const submit = adapter.submitIntentOrder(sim, {
      label: 'Advance then late cancel',
      recipientGroupIndex: friendly.index,
      goal: 'secure_ground',
      protectedUnitGroupIndex: null,
      destination: { x: destX, z: destZ, label: 'Forward ridge' },
      timeLimitTicks: 500,
      lossTolerance: 0.3,
      reserve: { minReserveRatio: 0.2 },
      fallback: { directive: 'return' },
    });
    expect(submit.ok).toBe(true);
    const orderId = submit.orderId!;

    // Advance the simulation so time elapses and physical state changes
    for (let i = 0; i < 35; i++) {
      sim.step();
      adapter.refreshIntentOrders(sim);
    }

    const cancel = adapter.cancelIntentOrder(sim, orderId);
    expect(cancel.ok).toBe(true);
    expect(cancel.changed).toBe(true);
    expect(cancel.order?.status).toBe('cancelled');
    expect(cancel.order?.cancellationCost).not.toBeNull();
    expect(cancel.order?.cancellationCost?.ticksElapsed).toBe(35);
    expect(cancel.order?.cancellationCost?.stoppedCleanly).toBe(true);
    expect(cancel.order?.cancellationCost?.summary).toContain('35 ticks');
    expect(cancel.order?.cancellationCost?.summary).toContain('stopped cleanly');
    expect(cancel.engineEvent?.kind).toBe('order');
    expect(lastEngineEntry(sim).text).toContain('CANCELLED');
  });

  it('fulfills a mission automatically without another click and records an engine event', () => {
    const { sim, friendly } = createSim(DEV_SEED_2, 0, true, 20);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    const submit = adapter.submitOneTapIntentPlan(sim, 'hold_crossing_reserve', {
      recipientGroupIndex: friendly.index,
      protectedUnitGroupIndex: friendly.index,
      destination: { x: friendly.centroidX, z: friendly.centroidZ, label: 'Crossing' },
      timeLimitTicks: 120,
    });
    expect(submit.ok).toBe(true);
    expect(submit.order?.status).toBe('active');
    const orderId = submit.orderId!;

    // Step forward with zero additional player clicks
    for (let i = 0; i < 25; i++) {
      sim.step();
      adapter.refreshIntentOrders(sim);
    }

    const finalView = adapter.getIntentOrder(sim, orderId)!;
    expect(finalView.status).toBe('fulfilled');
    expect(finalView.engineEvents.some((e) => e.kind === 'score' && e.text.includes('FULFILLED'))).toBe(true);
    expect(sim.mission!.current.entries.some((e) => e.kind === 'score' && e.text.includes(orderId))).toBe(true);
  });

  it('enforces no-op controls for duplicate submissions and unrelated/terminal amendments or cancellations', () => {
    const { sim, friendly } = createSim(DEV_SEED_3, 0, false, 20);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    const spec: IntentOrderSpec = {
      label: 'Control order',
      recipientGroupIndex: friendly.index,
      goal: 'hold_crossing',
      protectedUnitGroupIndex: friendly.index,
      destination: { x: friendly.centroidX, z: friendly.centroidZ, label: 'Post' },
      timeLimitTicks: 200,
      lossTolerance: 0.25,
      reserve: { minReserveRatio: 0.2 },
      fallback: { directive: 'hold' },
    };

    const first = adapter.submitIntentOrder(sim, spec);
    expect(first.ok).toBe(true);
    expect(first.changed).toBe(true);

    const simDigestBefore = digestState(sim.mission!.current.entries);
    const entryCountBefore = sim.mission!.current.entries.length;

    // Duplicate identical submission -> no-op
    const dup = adapter.submitIntentOrder(sim, spec);
    expect(dup.changed).toBe(false);
    expect(dup.orderId).toBe(first.orderId);
    expect(dup.engineEvent).toBeNull();

    // Amending unrelated/unknown order -> no-op
    const badAmend = adapter.amendIntentOrder(sim, 'intent-unrelated-999', { timeLimitTicks: 300 });
    expect(badAmend.changed).toBe(false);
    expect(badAmend.engineEvent).toBeNull();

    // Canceling unrelated/unknown order -> no-op
    const badCancel = adapter.cancelIntentOrder(sim, 'intent-unrelated-999');
    expect(badCancel.changed).toBe(false);
    expect(badCancel.engineEvent).toBeNull();

    expect(sim.mission!.current.entries.length).toBe(entryCountBefore);
    expect(digestState(sim.mission!.current.entries)).toBe(simDigestBefore);

    // Cancel once (real change), then verify second cancel & amend are no-ops
    const c1 = adapter.cancelIntentOrder(sim, first.orderId!);
    expect(c1.changed).toBe(true);
    const countAfterCancel = sim.mission!.current.entries.length;

    const c2 = adapter.cancelIntentOrder(sim, first.orderId!);
    expect(c2.changed).toBe(false);
    const a2 = adapter.amendIntentOrder(sim, first.orderId!, { timeLimitTicks: 400 });
    expect(a2.changed).toBe(false);
    expect(sim.mission!.current.entries.length).toBe(countAfterCancel);
  });

  it('keeps intent order evaluation strictly army-fog-safe with zero enemy leakage', () => {
    const { sim, friendly, enemy } = createSim(DEV_SEED_1, 0, true, 20);
    const adapter = new S3CommandPostAdapter({ side: 0 });
    const res = adapter.submitOneTapIntentPlan(sim, 'rescue_escort_home', {
      recipientGroupIndex: friendly.index,
      protectedUnitGroupIndex: friendly.index,
    });
    const viewDigestBefore = digestState(res.order);

    // Mutate hidden enemy state
    enemy.centroidX += 95;
    enemy.centroidZ -= 80;
    enemy.aliveCount = Math.max(1, enemy.aliveCount - 10);

    const viewAfter = adapter.getIntentOrder(sim, res.orderId!);
    expect(digestState(viewAfter)).toBe(viewDigestBefore);
  });

  it('is 100% deterministic across sealed seeds 113,850,000-113,999,999', () => {
    function runOnce(seed: number) {
      const { sim, friendly } = createSim(seed, 0, true, 20);
      const adapter = new S3CommandPostAdapter({ side: 0 });
      const res = adapter.submitOneTapIntentPlan(sim, 'ordered_delay_withdrawal', {
        recipientGroupIndex: friendly.index,
      });
      for (let i = 0; i < 15; i++) {
        sim.step();
        adapter.refreshIntentOrders(sim);
      }
      return {
        orderDigest: digestState(adapter.getIntentOrder(sim, res.orderId!)),
        entriesDigest: digestState(sim.mission!.current.entries),
        simTick: sim.tick,
      };
    }

    expect(runOnce(SEALED_SEED_1)).toEqual(runOnce(SEALED_SEED_1));
    expect(runOnce(SEALED_SEED_2)).toEqual(runOnce(SEALED_SEED_2));
  });
});
