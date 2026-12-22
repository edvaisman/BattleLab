import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { getDefaultScenario, parseScenarioJson } from '@battlelab/scenario-schema';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { TakeCommandController } from '../apps/web/src/command/TakeCommandController.js';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';
import {
  DEFAULT_MAX_ORDER_BOOKMARKS,
  OrderBookmarkNavigator,
  OrderBookmarkObserver,
  buildOrderBookmarks,
  filterOrderBookmarks,
  formatHumanOrderName,
} from '../apps/web/src/timeline/orders/index.js';

function createTrainedTeamSim(id = 'v3_district', record = false) {
  const setup = loadGame(id)!;
  setup.mission!.generals = ['neural-v2', 'command-rules'];
  return new BattleSimulation(setup, record);
}

describe('Order bookmark core adapter (#98)', () => {
  it('traces an accepted trained-team (neural-v2) order to its replay moment and physical change > 5s later', () => {
    const sim = createTrainedTeamSim('v3_district', true);
    const observer = new OrderBookmarkObserver();

    // Run past tick 20 (initial review) and past > 120 ticks (> 6s after tick 20 order)
    while (sim.tick < 160) {
      sim.step();
      observer.observe(sim);
    }

    const tapeBefore = JSON.stringify(sim.mission!.spec.orders);
    const digestAt160 = sim.getStateDigest();
    const col = buildOrderBookmarks({
      sim,
      history: sim.historyStats,
      visibleSide: 0,
      observer,
    });

    const trained = col.bookmarks.filter(
      (b) => b.source === 'chain' && b.status === 'applied' && b.tick === 20,
    );
    expect(trained.length).toBeGreaterThan(0);
    const target = trained[0];
    expect(target.sourceLabel).toBe('Trained team');
    expect(target.issuerLabel).toContain('Trained General');
    expect(target.orderLabel).not.toBe(target.orderCode); // Human-readable task name
    expect(target.beforeTick).toBe(19);
    expect(target.eventTick).toBe(20);
    expect(target.afterTick).toBe(21);
    expect(target.side).toBe(0);

    // At least one trained-team order shows physical effect (or step freely beyond a 5s interval)
    const withPhysical = trained.find((b) => b.physicalTick !== undefined);
    expect(withPhysical).toBeDefined();
    expect(withPhysical!.physicalTick!).toBeGreaterThan(20);

    // Navigate using actual seek hook while staying > 5s away from tick 20 and preserving original playhead 160
    const seekLog: number[] = [];
    let selectedGroup: number | null = target.groupIndex;
    const nav = new OrderBookmarkNavigator(col, {
      seek: (tick) => {
        seekLog.push(tick);
        sim.seek(tick);
      },
      currentTick: () => sim.tick,
      selectedGroupIndex: () => selectedGroup,
      selectGroup: (idx) => {
        selectedGroup = idx;
      },
      groupExists: (idx) => idx >= 0 && idx < sim.formations.length,
    });

    // Ongoing match playhead at tick 160 -> inspect before (-1 tick = 19) -> +1 tick -> step freely to tick 135 (>5s later) -> return to playhead 160
    const bBefore = nav.inspectBookmark(target.id, 'before');
    expect(bBefore.ok).toBe(true);
    expect(bBefore.tick).toBe(19);
    expect(bBefore.originalPlayheadTick).toBe(160);
    expect(selectedGroup).toBe(target.groupIndex);

    const bAfter = nav.inspectBookmark(target.id, 'after');
    expect(bAfter.ok).toBe(true);
    expect(bAfter.tick).toBe(21);

    // Step across > 5s (no artificial 100-tick clamp)
    sim.seek(135);
    const stepForward = nav.stepRelative(1);
    expect(stepForward.ok).toBe(true);
    expect(stepForward.tick).toBe(136);
    const stepBack = nav.stepRelative(-1);
    expect(stepBack.ok).toBe(true);
    expect(stepBack.tick).toBe(135);

    // Return to original playhead (not forcing jump to final result on ongoing match)
    const ret = nav.returnToPlayhead();
    expect(ret.ok).toBe(true);
    expect(ret.tick).toBe(160);
    expect(sim.tick).toBe(160);
    expect(seekLog).toContain(19);
    expect(seekLog).toContain(21);
    expect(seekLog).toContain(136);
    expect(seekLog).toContain(160);

    // Spec orders and state digest completely untouched by inspection
    expect(JSON.stringify(sim.mission!.spec.orders)).toBe(tapeBefore);
    expect(sim.getStateDigest()).toBe(digestAt160);
  });

  it('detects > 5s delayed physical shift when a group waits cleanly then moves 7s after order', () => {
    const setup = loadGame('v3_district')!;
    setup.mission!.generals = ['neural-v2', 'command-rules'];
    // Hold group f0 from tick 1 so it settles, then queue advance > 6s later, OR release via player order at tick 140
    const sim = new BattleSimulation(setup, false);
    const observer = new OrderBookmarkObserver();
    sim.mission!.queue(sim, 0, 'hold'); // tick 1
    sim.mission!.spec.orders.push({ tick: 140, group: sim.formations[0].id, order: 'join' });

    while (sim.tick < 200) {
      sim.step();
      observer.observe(sim);
    }

    const col = buildOrderBookmarks({
      sim,
      history: sim.historyStats,
      visibleSide: 0,
      observer,
    });
    const holdBookmark = col.bookmarks.find((b) => b.source === 'tape' && b.tick === 1 && b.orderCode === 'hold');
    expect(holdBookmark).toBeDefined();
    expect(holdBookmark!.status).toBe('applied');

    const advBookmark = col.bookmarks.find((b) => b.source === 'tape' && b.tick === 140 && b.orderCode === 'join');
    expect(advBookmark).toBeDefined();
    expect(advBookmark!.status).toBe('applied');
    expect(advBookmark!.physicalTick).toBeGreaterThan(140);
  });

  it('strictly enforces visibleSide / controlledSide limits so opponent private orders never leak', () => {
    const sim = createTrainedTeamSim('v3_district');
    const observer = new OrderBookmarkObserver();
    // Queue private player-style orders for both Side A and Side B
    const sideAGroup = sim.formations.find((f) => f.armyId === 0)!;
    const sideBGroup = sim.formations.find((f) => f.armyId === 1)!;
    sim.mission!.queue(sim, sideAGroup.index, 'hold');
    sim.mission!.queue(sim, sideBGroup.index, 'leave');

    const ctrl = new TakeCommandController();
    ctrl.setPlayMode('play-1');
    ctrl.selectGroup(sideBGroup.id, false, sim);

    while (sim.tick < 40) {
      sim.step();
      observer.observe(sim, ctrl.receipts);
    }

    const side0View = buildOrderBookmarks({
      sim,
      visibleSide: 0,
      observer,
      receipts: ctrl.receipts,
    });
    expect(side0View.bookmarks.length).toBeGreaterThan(0);
    expect(side0View.bookmarks.every((b) => b.side === 0)).toBe(true);
    expect(side0View.bookmarks.some((b) => b.groupId === sideBGroup.id)).toBe(false);

    const side1View = buildOrderBookmarks({
      sim,
      visibleSide: 1,
      observer,
      receipts: ctrl.receipts,
    });
    expect(side1View.bookmarks.length).toBeGreaterThan(0);
    expect(side1View.bookmarks.every((b) => b.side === 1)).toBe(true);
    expect(side1View.bookmarks.some((b) => b.groupId === sideAGroup.id)).toBe(false);

    const watchView = buildOrderBookmarks({ sim, visibleSide: 'all', observer });
    expect(watchView.bookmarks.some((b) => b.side === 0)).toBe(true);
    expect(watchView.bookmarks.some((b) => b.side === 1)).toBe(true);
  });

  it('distinguishes scheduled, applied, rejected, canceled-by-branch, tape-only, and unavailable history cleanly', () => {
    const sim = createTrainedTeamSim('v3_district');
    const observer = new OrderBookmarkObserver();
    const side0 = sim.formations.filter((f) => f.armyId === 0);
    const g0 = side0[0];
    const g1 = side0[1];
    const g2 = side0[2];

    // Equal-tick FIFO orders at tick 1 (hold on g0 seq 0, join on g1 seq 1, release on g0 seq 2)
    sim.mission!.queue(sim, g0.index, 'hold');
    sim.mission!.queue(sim, g1.index, 'join');
    sim.mission!.queue(sim, g0.index, 'release');

    while (sim.tick < 25) {
      sim.step();
      observer.observe(sim);
    }

    // Generate a real rejected receipt via TakeCommandController (unavailable / withdrawn)
    const ctrl = new TakeCommandController();
    ctrl.setPlayMode('play-0');
    ctrl.selectedIds.add(g2.id);
    const prevAlive = g2.aliveCount;
    g2.aliveCount = 0;
    const [recRejected] = ctrl.issueOrder(sim, 'hold', {
      queueOrder: () => false,
    });
    g2.aliveCount = prevAlive;
    expect(recRejected?.status).toBe('rejected');

    // Add pre-branch future order at tick 120, fork via real continuity adapter, and capture observer cancellation too
    sim.mission!.spec.orders.push({ tick: 120, group: g1.id, order: 'hold' });
    const preBranchOrders = structuredClone(sim.mission!.spec.orders);
    const continuity = new MatchContinuityAdapter();
    continuity.forkAtCurrentTick(sim, 'Branch B');
    observer.recordBranchCancellation(25, [...preBranchOrders, { tick: 90, group: g1.id, order: 'leave' }], 'Main', sim);

    // Queue future order at tick 80 on active branch that hasn't delivered yet
    sim.mission!.spec.orders.push({ tick: 80, group: g0.id, order: 'hold' });

    const col = buildOrderBookmarks({
      sim,
      history: { first: 0, last: sim.tick, checkpoints: 1 },
      visibleSide: 0,
      observer,
      receipts: [recRejected],
      branches: continuity.getArchivedBranches(),
    });

    const tick1Tape = col.bookmarks.filter((b) => b.source === 'tape' && b.tick === 1);
    expect(tick1Tape.map((b) => [b.sequenceIndex, b.orderCode, b.orderLabel, b.status])).toEqual([
      [0, 'hold', 'Hold here', 'applied'],
      [1, 'join', 'Advance', 'applied'],
      [2, 'release', 'Hand back', 'applied'],
    ]);
    // Tick 1 beforeTick is tick 0 (retained!)
    expect(tick1Tape[0].beforeTick).toBe(0);
    expect(tick1Tape[0].eventTick).toBe(1);
    expect(tick1Tape[0].afterTick).toBe(2);

    const scheduledOrder = col.bookmarks.find((b) => b.tick === 80 && b.orderCode === 'hold');
    expect(scheduledOrder?.status).toBe('scheduled');
    expect(scheduledOrder?.eventTick).toBeNull();
    expect(scheduledOrder?.unavailableMoments.some((u) => u.moment === 'event')).toBe(true);

    const rejectedOrder = col.bookmarks.find((b) => b.status === 'rejected' && b.source === 'receipt');
    expect(rejectedOrder?.reason).toBe(recRejected.reason);

    const canceledOrders = col.bookmarks.filter((b) => b.status === 'canceled-by-branch');
    expect(canceledOrders.length).toBeGreaterThanOrEqual(2);
    expect(canceledOrders.some((c) => c.tick === 90)).toBe(true);
    expect(canceledOrders.some((c) => c.tick === 120)).toBe(true);

    // Scheduled past tick in a concluded match NEVER fakes 'applied' when undelivered
    sim.winnerArmyId = 0;
    const endedCol = buildOrderBookmarks({
      sim,
      history: { first: 0, last: sim.tick, checkpoints: 1 },
      visibleSide: 0,
      observer,
      resultTick: sim.tick,
    });
    const beyondResult = endedCol.bookmarks.find((b) => b.tick === 80);
    expect(beyondResult?.status).toBe('scheduled');
    expect(beyondResult?.availability).toBe('beyond-result');
    expect(beyondResult?.statusLabel).toContain('beyond match result');

    // Evicted history (history.first > 20) reports unavailable moments clearly without faking jump
    const evictedCol = buildOrderBookmarks({
      sim,
      history: { first: 20, last: 25, checkpoints: 1 },
      visibleSide: 0,
      observer,
    });
    const evictedTick1 = evictedCol.bookmarks.find((b) => b.tick === 1 && b.sequenceIndex === 0)!;
    expect(evictedTick1.historyAvailable).toBe(false);
    expect(evictedTick1.availability).toBe('evicted-before-window');
    expect(evictedTick1.beforeTick).toBeNull();
    expect(evictedTick1.eventTick).toBeNull();
    expect(evictedTick1.unavailableMoments.map((m) => m.moment)).toContain('event');
    expect(filterOrderBookmarks(evictedCol, { status: 'unavailable-history' }).some((b) => b.id === evictedTick1.id)).toBe(true);

    // Loaded replay/tape-only JSON with delivered order and empty runtime entries says 'tape-only'
    const tapeOnlySetup = loadGame('v3_district')!;
    tapeOnlySetup.mission!.orders = [{ tick: 1, group: g0.id, order: 'hold' }];
    const tapeOnlySim = new BattleSimulation(tapeOnlySetup, false);
    tapeOnlySim.step(); // run tick 1
    tapeOnlySim.mission!.current.entries.length = 0; // simulate save loaded without runtime entries
    const tapeOnlyCol = buildOrderBookmarks({
      sim: tapeOnlySim,
      history: { first: 0, last: 1, checkpoints: 1 },
      visibleSide: 0,
    });
    const entry = tapeOnlyCol.bookmarks.find((b) => b.source === 'tape' && b.tick === 1)!;
    expect(entry.status).toBe('tape-only');
    expect(entry.tapeOnly).toBe(true);
    expect(entry.statusLabel).toContain('Tape entry only');
  });

  it('handles legacy V2.1 saves and pre-chain V3 saves without crashes', () => {
    // 1. Legacy V2.1 (mission === undefined)
    const v2 = getDefaultScenario();
    expect(v2.mission).toBeUndefined();
    const v2Sim = new BattleSimulation(v2, false);
    v2Sim.step();
    const v2Col = buildOrderBookmarks({ sim: v2Sim });
    expect(v2Col.supportsCommands).toBe(false);
    expect(v2Col.bookmarks).toEqual([]);
    expect(v2Col.saveNotice).toContain('Legacy V2.1');

    // 2. Pre-chain / unversioned V3 marker save (no mission.engine, no scoring, no chain)
    const marker = loadGame('v3_district')!;
    delete marker.mission!.engine;
    delete marker.mission!.scoring;
    delete marker.mission!.generals;
    marker.mission!.sustain = 60;
    marker.mission!.orders = [{ tick: 1, group: marker.formations[0].id, order: 'hold' }];
    const markerSim = new BattleSimulation(marker, false);
    markerSim.step();
    const markerCol = buildOrderBookmarks({ sim: markerSim, visibleSide: 0 });
    expect(markerCol.supportsCommands).toBe(true);
    expect(markerCol.supportsChain).toBe(false);
    expect(markerCol.saveNotice).toContain('Pre-chain V3');
    expect(markerCol.bookmarks.some((b) => b.source === 'tape' && b.tick === 1)).toBe(true);

    // 3. Engine save with legacy general (no command chain) also runs safely
    const legacyGen = loadGame('v3_district')!;
    legacyGen.mission!.generals = ['legacy', 'legacy'];
    const legacySim = new BattleSimulation(legacyGen, false);
    while (legacySim.tick < 25) legacySim.step();
    const legacyCol = buildOrderBookmarks({ sim: legacySim, visibleSide: 0 });
    expect(legacyCol.supportsCommands).toBe(true);
  });

  it('produces identical bookmark IDs across portable replay JSON export and reload', () => {
    const sim = createTrainedTeamSim('v3_district');
    const g0 = sim.formations[0];
    const g1 = sim.formations[1];
    sim.mission!.queue(sim, g0.index, 'hold');
    sim.mission!.queue(sim, g1.index, 'join');
    sim.mission!.queue(sim, g0.index, 'release');

    const observer1 = new OrderBookmarkObserver();
    while (sim.tick < 40) {
      sim.step();
      observer1.observe(sim);
    }

    const continuity = new MatchContinuityAdapter();
    const json = continuity.exportPortableReplayJson(sim);
    const col1 = buildOrderBookmarks({ sim, visibleSide: 0, observer: observer1 });

    // Reload JSON into fresh simulation and replay to tick 40
    const parsed = parseScenarioJson(json);
    expect(parsed.ok).toBe(true);
    const reloaded = new BattleSimulation(parsed.value!, false);
    const observer2 = new OrderBookmarkObserver();
    while (reloaded.tick < 40) {
      reloaded.step();
      observer2.observe(reloaded);
    }
    const col2 = buildOrderBookmarks({ sim: reloaded, visibleSide: 0, observer: observer2 });

    expect(col2.bookmarks.map((b) => b.id)).toEqual(col1.bookmarks.map((b) => b.id));
    expect(col2.bookmarks.map((b) => [b.sequenceIndex, b.status, b.orderCode])).toEqual(
      col1.bookmarks.map((b) => [b.sequenceIndex, b.status, b.orderCode]),
    );
  });

  it('stays bounded on a 10k setup without timers or canvases', () => {
    const setup = loadGame('v3_grand')!;
    const count = setup.formations.reduce((n, f) => n + f.count, 0);
    expect(count).toBeGreaterThanOrEqual(9000);
    const sim = new BattleSimulation(setup, false);
    const observer = new OrderBookmarkObserver();
    for (let t = 0; t < 25; t++) {
      sim.step();
      observer.observe(sim);
    }
    const col = buildOrderBookmarks({ sim, observer, maxBookmarks: DEFAULT_MAX_ORDER_BOOKMARKS });
    expect(col.bookmarks.length).toBeLessThanOrEqual(DEFAULT_MAX_ORDER_BOOKMARKS);
  });

  it('formats existing human-readable order labels consistently', () => {
    expect(formatHumanOrderName('hold')).toBe('Hold here');
    expect(formatHumanOrderName('join')).toBe('Advance');
    expect(formatHumanOrderName('release')).toBe('Hand back');
    expect(formatHumanOrderName('leave')).toBe('Withdraw');
    expect(formatHumanOrderName('plaza-b')).toBe('Square B');
    expect(formatHumanOrderName('secure')).toBe('Take ground');
    expect(formatHumanOrderName('wing')).toBe('Turn the line');
  });
});
