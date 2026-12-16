import { describe, it, expect } from 'vitest';
import {
  createMission,
  parseScenarioJson,
  type GeneralMode,
  type MissionId,
  type MissionOptions,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { TakeCommandController, type TakeCommandHost } from '../apps/web/src/command/TakeCommandController.js';

function makeScenario(id: MissionId, generals: [GeneralMode, GeneralMode], opts?: MissionOptions) {
  const s = createMission(id, opts);
  s.mission!.engine = 'command-v1';
  s.mission!.generals = generals;
  return s;
}

function makeHost(sim: BattleSimulation): TakeCommandHost {
  return {
    queueOrder: (idx, order) => sim.mission!.queue(sim, idx, order),
  };
}

function step(sim: BattleSimulation, ticks: number, ctrl?: TakeCommandController) {
  for (let i = 0; i < ticks; i++) {
    if (sim.winnerArmyId >= 0) break;
    sim.step(0.05);
    ctrl?.sync(sim);
  }
}

describe('Take Command controller & match loop (Issue #57)', () => {
  it('handles mixed eligibility, stale IDs, partially rejected batches, receipts, and lock preservation until release', () => {
    const sc = makeScenario('district', ['legacy', 'full-board']);
    const sim = new BattleSimulation(sc, false);
    const ctrl = new TakeCommandController();
    const host = makeHost(sim);

    ctrl.setPlayMode('play-0', sim);
    // Select two own groups + manually inject a stale ID + make second group routing
    const f0 = sim.formations.find((f) => f.armyId === 0)!;
    const f1 = sim.formations.filter((f) => f.armyId === 0)[1];
    expect(ctrl.selectGroup(f0.id, false, sim)).toBe(true);
    expect(ctrl.selectGroup(f1.id, true, sim)).toBe(true);
    f1.isRouting = true;
    ctrl.selectedIds.add('stale_deleted_group');

    const preview = ctrl.previewOrder(sim, 'plaza-d');
    expect(preview.eligible.map((e) => e.groupId)).toEqual([f0.id]);
    expect(preview.ineligible.map((e) => e.groupId).sort()).toEqual([f1.id, 'stale_deleted_group'].sort());

    const receipts = ctrl.issueOrder(sim, 'plaza-d', host);
    const rGood = receipts.find((r) => r.groupId === f0.id)!;
    const rRouting = receipts.find((r) => r.groupId === f1.id)!;
    const rStale = receipts.find((r) => r.groupId === 'stale_deleted_group')!;
    expect(rGood.status).toBe('pending');
    expect(rRouting.status).toBe('rejected');
    expect(rStale.status).toBe('rejected');

    // Advance so tick+1 delivers the order -> receipt becomes accepted and group stays locked
    step(sim, 40, ctrl);
    expect(rGood.status).toBe('accepted');
    expect(sim.mission!.current.groups[f0.index].lock).toBe('join');
    expect(sim.mission!.current.groups[f0.index].post).toBe(3);

    // Issue a new order -> previous receipt becomes superseded
    ctrl.pruneStaleSelection(sim);
    expect(ctrl.selectedIds.has('stale_deleted_group')).toBe(false);
    const r2 = ctrl.issueOrder(sim, 'hold', host).find((r) => r.groupId === f0.id)!;
    expect(rGood.status).toBe('superseded');
    step(sim, 10, ctrl);
    expect(r2.status).toBe('accepted');
    expect(sim.mission!.current.groups[f0.index].lock).toBe('hold');

    // Release returns control to the general and marks receipt achieved
    const rRel = ctrl.issueOrder(sim, 'release', host).find((r) => r.groupId === f0.id)!;
    step(sim, 10, ctrl);
    expect(rRel.status).toBe('achieved');
    expect(sim.mission!.current.groups[f0.index].lock).toBeNull();
  });

  it('never queues an order on pinch, pan, twist, or canceled pointer gestures', () => {
    const ctrl = new TakeCommandController();
    // Clean single tap
    ctrl.beginPointer(1, 100, 100);
    ctrl.movePointer(1, 103, 102);
    expect(ctrl.endPointerIsCleanTap(1)).toBe(true);

    // Drag/pan (> 10px)
    ctrl.beginPointer(2, 100, 100);
    ctrl.movePointer(2, 125, 100);
    expect(ctrl.endPointerIsCleanTap(2)).toBe(false);

    // Multi-touch pinch/twist
    ctrl.beginPointer(3, 100, 100);
    ctrl.beginPointer(4, 200, 200);
    expect(ctrl.endPointerIsCleanTap(3)).toBe(false);
    expect(ctrl.endPointerIsCleanTap(4)).toBe(false);

    // Pointer cancel / lost capture
    ctrl.beginPointer(5, 50, 50);
    ctrl.cancelPointer(5);
    expect(ctrl.endPointerIsCleanTap(5)).toBe(false);
  });

  it('proves same-seed player orders move groups, change occupancy/digest vs no-order control, and supports swapped rematch + branching', () => {
    const base = makeScenario('district', ['legacy', 'full-board']);
    const simWith = new BattleSimulation(structuredClone(base), false);
    const simWithout = new BattleSimulation(structuredClone(base), false);

    const ctrl = new TakeCommandController();
    ctrl.setPlayMode('play-0', simWith);
    const host = makeHost(simWith);

    // Redirect two Side A groups to Plaza D at tick 5
    step(simWith, 5, ctrl);
    step(simWithout, 5);
    const own = simWith.formations.filter((f) => f.armyId === 0).slice(0, 2);
    for (const f of own) ctrl.selectGroup(f.id, true, simWith);
    ctrl.issueOrder(simWith, 'plaza-d', host);

    step(simWith, 240, ctrl);
    step(simWithout, 240);

    // Real movement and digest divergence
    expect(simWith.getStateDigest()).not.toBe(simWithout.getStateDigest());
    const deltaX = Math.abs(simWith.formations[own[0].index].centroidX - simWithout.formations[own[0].index].centroidX);
    expect(deltaX).toBeGreaterThan(8);

    // Debrief & branching retain previous timeline exportable JSON
    const debrief = ctrl.buildDebrief(simWith);
    expect(debrief.acceptedCount).toBe(2);
    expect(debrief.decisionTicks).toEqual([5]);
    const { savedPrevious, branchedScenario } = ctrl.createBranchedScenario(simWith, 5, 'Original run');
    expect(savedPrevious.orders.length).toBe(2);
    expect(parseScenarioJson(savedPrevious.scenarioJson).ok).toBe(true);
    expect(branchedScenario.mission!.orders.length).toBe(0);

    // Swapped rematch preserves seed, swaps generals, and flips playMode
    const rematch = ctrl.createSwappedRematch(simWith);
    expect(rematch.seed).toBe(base.seed);
    expect(ctrl.playMode).toBe('play-1');
    expect(rematch.mission!.orders).toEqual([]);
  });

  it('degrades cleanly under blocked storage and runs across Ridge, Relay Peer, and 10k Grand Siege', () => {
    const ctrl = new TakeCommandController();
    const orig = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: storage blocked');
      },
    });
    try {
      expect(ctrl.safeSaveStorage('k', 'v')).toBe(false);
      expect(ctrl.safeLoadStorage('k')).toBe('v');
    } finally {
      if (orig) Object.defineProperty(globalThis, 'localStorage', orig);
      else delete (globalThis as Record<string, unknown>).localStorage;
    }

    for (const cfg of [
      { id: 'ridge' as const, opts: { outriders: true }, ticks: 40 },
      { id: 'relay' as const, opts: { opponent: 'peer' as const }, ticks: 40 },
      { id: 'grand' as const, opts: undefined, ticks: 20 },
    ]) {
      const sc = makeScenario(cfg.id, ['legacy', 'fair'], cfg.opts);
      const sim = new BattleSimulation(sc, false);
      const c = new TakeCommandController();
      c.setPlayMode('play-0', sim);
      const first = sim.formations.find((f) => f.armyId === 0)!;
      c.selectGroup(first.id, false, sim);
      const recs = c.issueOrder(sim, 'hold', makeHost(sim));
      expect(recs[0].status).toBe('pending');
      step(sim, cfg.ticks, c);
      expect(recs[0].status).toBe('accepted');
    }
  });
});
