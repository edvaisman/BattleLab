import { describe, expect, it } from 'vitest';
import { profileGame } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  detectTurnBack,
  evaluateReliefChoice,
  recoverFromTurnBack,
  runReliefStudyGame,
  verifyPhysicalReplacement,
} from '@battlelab/simulation-core';

function makeRidgeWorld(seed = 11400001) {
  const cfg = profileGame('v3_contested_ridge', seed)!;
  cfg.mission!.commandRules = 'profiles-v4';
  return new BattleSimulation(cfg, false);
}

describe('Delivery 46: Choose the right relief', () => {
  it('evaluates multiple responder types, keep_plan, and ask_support with full factor breakdown', () => {
    const w = makeRidgeWorld(11400001);
    const s = w.mission!.current;
    // Set up tired spear incumbent (index 1, post 0) inside the contested zone.
    const inc = w.formations[1];
    const incG = s.groups[1];
    inc.centroidX = 0;
    inc.centroidZ = 6;
    inc.avgStamina = 0.24;
    incG.field!.inside = 30;
    incG.field!.stress = 0.3;

    // Fresh reserve spear line close by (index 8)
    const freshSpear = w.formations[8];
    const freshSpearG = s.groups[8];
    freshSpear.centroidX = 8;
    freshSpear.centroidZ = 22;
    freshSpear.avgStamina = 0.9;
    freshSpearG.released = false;
    freshSpearG.field!.stress = 0.02;

    // Fresh cavalry outrider further away (index 5)
    const rider = w.formations[5];
    rider.centroidX = -110;
    rider.centroidZ = 40;
    rider.avgStamina = 0.85;

    const decision = evaluateReliefChoice(w, s, {
      tick: 600,
      armyId: 0,
      incumbentIndex: 1,
      incumbentPost: 0,
      arrivalWindowTicks: 2400,
      tomorrowReserveWeight: 1.0,
      incumbentPressured: true,
    });

    const kinds = new Set(decision.candidates.map((c) => c.kind));
    expect(kinds.has('dispatch')).toBe(true);
    expect(kinds.has('keep_plan')).toBe(true);
    expect(kinds.has('ask_support')).toBe(true);

    // Should include spears, cavalry, and archers among dispatch candidates.
    const roles = new Set(decision.candidates.filter((c) => c.kind === 'dispatch').map((c) => c.role));
    expect(roles.has('block')).toBe(true);
    expect(roles.has('outrider')).toBe(true);
    expect(roles.has('relay')).toBe(true);

    // Fresh nearby reserve spear line should beat distant cavalry and keep_plan.
    expect(decision.selected.kind).toBe('dispatch');
    expect(decision.selected.groupIndex).toBe(8);
    expect(decision.selected.factors.roleFitScore).toBeGreaterThan(0);
    expect(decision.isControlNoOp).toBe(false);
  });

  it('chooses ask_support when every local candidate is exhausted or unavailable', () => {
    const w = makeRidgeWorld(11400002);
    const s = w.mission!.current;
    const inc = w.formations[1];
    inc.avgStamina = 0.18;
    s.groups[1].field!.stress = 0.42;

    for (const f of w.formations) {
      if (f.armyId === 0 && f.index !== 1) {
        f.avgStamina = 0.15;
      }
    }

    const decision = evaluateReliefChoice(w, s, {
      tick: 800,
      armyId: 0,
      incumbentIndex: 1,
      incumbentPost: 0,
      arrivalWindowTicks: 1200,
      tomorrowReserveWeight: 1.0,
      incumbentPressured: true,
    });

    expect(decision.selected.kind).toBe('ask_support');
    expect(decision.reason).toMatch(/Ask for support/);
  });

  it('FAILURE CASE: blocks half-inside phantom handover when replacement lacks physical feet inside post', () => {
    const w = makeRidgeWorld(11400001);
    const s = w.mission!.current;
    const inc = w.formations[1];
    const rep = w.formations[8];
    const incG = s.groups[1];
    const repG = s.groups[8];

    inc.centroidX = 0;
    inc.centroidZ = 2;
    inc.avgStamina = 0.25;
    incG.field!.inside = 36;
    incG.post = 0;

    // Replacement is physically right next to incumbent (within arrivalSpan),
    // ready, and in the same post — but only has 5 feet inside (< required 18).
    rep.centroidX = 4;
    rep.centroidZ = 6;
    rep.avgStamina = 0.85;
    rep.cohesion = 0.9;
    repG.released = true;
    repG.post = 0;
    repG.field!.inside = 5;
    repG.field!.stress = 0.05;

    const blocked = verifyPhysicalReplacement(w, s, 1, 8);
    expect(blocked.verified).toBe(false);
    expect(blocked.halfInsideBlocked).toBe(true);
    expect(blocked.reason).toBe('half_inside_insufficient_feet');

    // Once sufficient physical feet enter the post, handover verifies cleanly.
    repG.field!.inside = 22;
    const verified = verifyPhysicalReplacement(w, s, 1, 8);
    expect(verified.verified).toBe(true);
    expect(verified.halfInsideBlocked).toBe(false);
    expect(verified.reason).toBe('physical_replacement_verified');
  });

  it('FAILURE CASE: recovers cleanly when relief turns back mid-transit (recalled / intercepted / player lock)', () => {
    const w = makeRidgeWorld(11400002);
    const s = w.mission!.current;
    const inc = w.formations[1];
    const rep = w.formations[8];
    const incG = s.groups[1];
    const repG = s.groups[8];

    inc.centroidX = 0;
    inc.centroidZ = 4;
    inc.avgStamina = 0.35;
    incG.released = true;
    incG.post = 0;
    incG.field!.inside = 28;
    incG.field!.order = {
      task: 'rally',
      partner: 8,
      tick: 100,
      x: 0,
      z: 18,
      reason: 'Await relief',
      method: 'rest',
    };

    rep.centroidX = 35;
    rep.centroidZ = 20;
    repG.released = true;
    // Simulate mid-transit player takeover lock turning the relief back.
    repG.lock = 'hold';
    const turnBack = detectTurnBack(w, s, 1, 8);
    expect(turnBack).toBe('player_lock');

    const rec = recoverFromTurnBack(w, s, 1, 8, turnBack!, 1800);
    expect(rec.action).toBe('incumbent_retained');
    expect(incG.field!.handedOver).toBe(false);
    expect(incG.field!.order.task).toBe('secure');
    expect(incG.field!.order.partner).toBe(-1);
  });

  it('assigns a verified fallback responder when help turns back AND incumbent is too depleted to hold', () => {
    const w = makeRidgeWorld(11400003);
    const s = w.mission!.current;
    const inc = w.formations[1];
    const rep = w.formations[8];
    const fallback = w.formations[0];
    const incG = s.groups[1];
    const repG = s.groups[8];
    const fbG = s.groups[0];

    inc.centroidX = 0;
    inc.centroidZ = 4;
    inc.avgStamina = 0.12; // Too exhausted to retain solo.
    incG.released = true;
    incG.post = 0;
    incG.field!.inside = 15;

    rep.centroidX = 60;
    rep.centroidZ = 40;
    repG.lock = 'hold';

    fallback.centroidX = -10;
    fallback.centroidZ = 10;
    fallback.avgStamina = 0.92;
    fallback.cohesion = 0.95;
    fbG.released = true;
    fbG.post = 0;
    fbG.field!.stress = 0.02;

    const rec = recoverFromTurnBack(w, s, 1, 8, 'recalled', 2400);
    expect(rec.action).toBe('fallback_assigned');
    expect(rec.fallbackIndex).toBeGreaterThanOrEqual(0);
    expect(rec.fallbackIndex).not.toBe(8);
    expect(incG.field!.handedOver).toBe(false);
    expect(incG.field!.order.task).toBe('rally');
    expect(incG.field!.order.partner).toBe(rec.fallbackIndex);
  });

  it('CONTROL: control_noop produces byte-identical equal-time and finish digests to baseline on seed 11400001', () => {
    const base = runReliefStudyGame(makeRidgeWorld(11400001), 0, 'baseline', 300, 600);
    const ctrl = runReliefStudyGame(makeRidgeWorld(11400001), 0, 'control_noop', 300, 600);

    expect(ctrl.equalTime!.digest).toBe(base.equalTime!.digest);
    expect(ctrl.finishDigest).toBe(base.finishDigest);
    expect(ctrl.metrics.dispatchesIssued).toBe(0);
    expect(ctrl.winnerArmyId).toBe(base.winnerArmyId);
  }, 60_000);

  it('V3 determinism: identical runs produce identical digests and before/after completes with zero early abandonments', () => {
    const r1 = runReliefStudyGame(makeRidgeWorld(11400002), 0, 'relief_choice', 300, 600);
    const r2 = runReliefStudyGame(makeRidgeWorld(11400002), 0, 'relief_choice', 300, 600);

    expect(r1.finishDigest).toBe(r2.finishDigest);
    expect(r1.equalTime!.digest).toBe(r2.equalTime!.digest);
    expect(r1.metrics.earlyAbandonments).toBe(0);
  }, 60_000);
});
