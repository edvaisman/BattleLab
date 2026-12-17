import { describe, expect, it } from 'vitest';
import type { PlannedAssignment } from '../packages/simulation-core/src/v3/armyGeneral.js';
import type { Formation } from '../packages/simulation-core/src/v3/chain/types.js';
import {
  canonicalizeOrders,
  diffCanonicalPlans,
  runControlledSubstitution,
  runRepertoireEpisode,
} from '../tools/neon-chain-repertoire/study.js';

function mkOrder(overrides: Partial<PlannedAssignment> = {}): PlannedAssignment {
  return {
    groupIndex: 0,
    groupId: 'u0',
    task: 'secure',
    post: 0,
    x: 10,
    z: 20,
    partner: -1,
    releaseReserve: false,
    reason: 'Cosmetic label A',
    method: 'anchor',
    ...overrides,
  };
}

describe('neon-chain-repertoire study', () => {
  it('canonicalizes order bundles ignoring cosmetic labels/reasons and order sorting', () => {
    const a = canonicalizeOrders([
      mkOrder({ groupIndex: 2, groupId: 'u2', reason: 'Alpha', x: 10.04, z: -5.02 }),
      mkOrder({ groupIndex: 1, groupId: 'u1', reason: 'Beta', method: 'push' }),
    ]);
    const b = canonicalizeOrders([
      mkOrder({ groupIndex: 1, groupId: 'u1', reason: 'Completely different text', method: 'push' }),
      mkOrder({ groupIndex: 2, groupId: 'u2', reason: 'Another label', x: 10.01, z: -5.04 }),
    ]);
    expect(a.key).toBe(b.key);
    expect(a.isNoOp).toBe(false);
    expect(a.orderCount).toBe(2);

    const noop = canonicalizeOrders([]);
    expect(noop.isNoOp).toBe(true);
    expect(noop.key).toBe('NOOP');
  });

  it('separates pure method changes on equivalent targets from coupled method+target shifts', () => {
    const unitStub = {
      index: 0,
      id: 'u0',
      role: 'team',
      drill: 'pairs',
      mounted: false,
      shield: false,
      reach: 0,
      supplies: 1,
    } as unknown as Formation;
    const units = new Map<number, Formation>([[0, unitStub]]);

    // Equivalent target, method changes anchor -> brace
    const pureMethod = diffCanonicalPlans(
      [mkOrder({ method: 'anchor', x: 10, z: 20 })],
      [mkOrder({ method: 'brace', x: 10.1, z: 20.1 })],
      units,
    );
    expect(pureMethod[0].kind).toBe('method_only_equivalent_target');

    // Same method, target moves 12m
    const pureTarget = diffCanonicalPlans(
      [mkOrder({ method: 'cover', x: 10, z: 20 })],
      [mkOrder({ method: 'cover', x: 22, z: 20 })],
      units,
    );
    expect(pureTarget[0].kind).toBe('target_only_same_method');

    // Coupled: both method and target change
    const coupled = diffCanonicalPlans(
      [mkOrder({ method: 'anchor', x: 10, z: 20 })],
      [mkOrder({ method: 'push', x: 10, z: 5 })],
      units,
    );
    expect(coupled[0].kind).toBe('coupled_method_and_target');
  });

  it('counts 1-option bypass reviews and executes an exact pre-decision substitution on mixed-unit v3_ridge', () => {
    const ep = runRepertoireEpisode('v3_ridge', 17700000, 0, 500);
    expect(ep.reviews.length).toBeGreaterThan(0);
    // Must include 1-option bypass reviews alongside multi-option pick reviews
    expect(ep.reviews.some((r) => r.bypassedPick)).toBe(true);
    expect(ep.reviews.some((r) => !r.bypassedPick)).toBe(true);

    const target = ep.multiCaptures.find((m) => m.options.length >= 2);
    expect(target).toBeDefined();
    const altIdx = target!.options.findIndex((_, i) => i !== target!.selectedIndex);

    const sub = runControlledSubstitution(
      {
        board: 'v3_ridge',
        seed: 17700000,
        seat: 0,
        targetTick: target!.tick,
        targetSlot: target!.slot,
        altIndex: altIdx,
        label: 'ridge smoke substitution',
      },
      200,
      target!.tick + 220,
    );

    expect(sub.preDecisionVerifiedIdentical).toBe(true);
    expect(sub.baseTactic).not.toBe(sub.altTactic);
    expect(sub.memberCount).toBeGreaterThan(0);
    expect(sub.memberPeopleAtDecision).toBeGreaterThanOrEqual(sub.memberCount);
  });
});
