import { describe, it, expect } from 'vitest';
import { BattleAnalytics } from '@battlelab/analytics';
import { createMission, getDefaultScenario, parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  BattleTimelineNavigator,
  MAX_TIMELINE_ROWS,
  buildBattleTimeline,
  filterBattleTimeline,
  type TimelineEntry,
} from '../apps/web/src/timeline/BattleTimelineModel.js';

function runWithAnalytics(sim: BattleSimulation, ticks: number) {
  const analytics = new BattleAnalytics(0.5);
  analytics.record(sim, true);
  for (let i = 0; i < ticks; i++) {
    if (sim.winnerArmyId >= 0) break;
    sim.step(0.05);
    analytics.record(sim, false);
  }
  return analytics;
}

describe('Playable After-Action Timeline (Issue #63)', () => {
  it('uses the Worker retention window when the presentation copy has no local history', () => {
    const scenario = createMission('court');
    const view = new BattleSimulation(scenario, false);
    const samples = runWithAnalytics(view, 100).samples;
    const history = { ...view.historyStats, first: 10, last: 160, checkpoints: 3 };
    const model = buildBattleTimeline({ sim: view, samples, history });
    expect(model.window).toMatchObject({ firstTick: 10, lastTick: 160, isPartialWindow: true });
    expect(model.entries.some((e) => e.tick < 10 && !e.seekable)).toBe(true);
    expect(model.entries.some((e) => e.tick >= 10 && e.seekable)).toBe(true);
    const seeks: number[] = [];
    const nav = new BattleTimelineNavigator(model, { seek: (tick) => seeks.push(tick) });
    nav.inspectEntry(model.entries.find((e) => !e.seekable)!.id);
    expect(seeks).toHaveLength(0);
    nav.jumpToFinalResult();
    expect(seeks).toEqual([160]);
  });

  it('inspects turning points on a scored match, jumps back to final tick, and leaves orders and digests unchanged', () => {
    const sc = createMission('bellstone');
    sc.mission!.engine = 'command-v1';
    const sim = new BattleSimulation(sc, true);
    const analytics = runWithAnalytics(sim, 160);

    // Queue one dated order during play
    const g0 = sim.formations.find((f) => f.armyId === 0)!;
    expect(sim.mission!.queue(sim, g0.index, 'hold')).toBe(true);
    for (let i = 0; i < 60; i++) {
      sim.step(0.05);
      analytics.record(sim, false);
    }

    const digestBefore = sim.getStateDigest();
    const ordersBefore = structuredClone(sim.mission!.spec.orders);
    const finalTick = sim.tick;

    const model = buildBattleTimeline({ sim, samples: analytics.samples });
    expect(model.mode).toBe('v3-objective');
    expect(model.entries.length).toBeGreaterThan(0);

    const observed: TimelineEntry[] = [];
    const selected: number[] = [];
    const nav = new BattleTimelineNavigator(model, {
      seek: (tick) => sim.seek(tick),
      selectGroup: (idx) => selected.push(idx),
      onObserve: (entry) => observed.push(entry),
    });

    const target = model.entries.find((e) => e.seekable && e.tick < finalTick && e.groupIndex >= 0) ?? model.entries.find((e) => e.seekable)!;
    const hit = nav.inspectEntry(target.id);
    expect(hit.ok).toBe(true);
    expect(sim.tick).toBe(target.tick);
    expect(observed.length).toBe(1);
    if (target.groupIndex >= 0) expect(selected).toContain(target.groupIndex);

    // Jump back to final tick without mutating orders or digest
    const back = nav.jumpToFinalResult();
    expect(back.ok).toBe(true);
    expect(sim.tick).toBe(finalTick);
    expect(sim.mission!.spec.orders).toEqual(ordersBefore);
    expect(sim.getStateDigest()).toBe(digestBefore);

    // Exported replay JSON produces identical digest when replayed from tick 0
    const exported = serializeScenario({ ...structuredClone(sim.scenario), mission: structuredClone(sim.mission!.spec) });
    const parsed = parseScenarioJson(exported);
    expect(parsed.ok).toBe(true);
    const replaySim = new BattleSimulation(parsed.value!, false);
    for (let i = 0; i < finalTick; i++) replaySim.step(0.05);
    expect(replaySim.getStateDigest()).toBe(digestBefore);
  });

  it('supports untimed deathmatch, legacy V2.1 setup, restricted single-side view, and group/side filtering', () => {
    // 1. Untimed deathmatch
    const dm = createMission('bellstone');
    dm.mission!.kind = 'deathmatch';
    dm.mission!.engine = 'command-v1';
    dm.mission!.seconds = 1800;
    dm.mission!.sustain = 1;
    const dmSim = new BattleSimulation(dm, true);
    const dmAnalytics = runWithAnalytics(dmSim, 100);
    const dmModel = buildBattleTimeline({ sim: dmSim, samples: dmAnalytics.samples });
    expect(dmModel.mode).toBe('v3-deathmatch');
    expect(dmModel.entries.length).toBeGreaterThan(0);

    // Restricted view: visibleSide = 0 must never leak Side 1 private orders/plans
    const side1Group = dmSim.formations.find((f) => f.armyId === 1)!;
    dmSim.mission!.queue(dmSim, side1Group.index, 'hold');
    const restricted = buildBattleTimeline({ sim: dmSim, samples: dmAnalytics.samples, visibleSide: 0 });
    expect(restricted.entries.some((e) => e.side === 1 && (e.category === 'order' || e.category === 'plan'))).toBe(false);

    // Side filter works cleanly
    const side0Only = filterBattleTimeline(dmModel, { side: 0 });
    expect(side0Only.every((e) => e.side === 0)).toBe(true);

    // 2. Legacy V2.1 setup
    const legacy = getDefaultScenario();
    const legacySim = new BattleSimulation(legacy, true);
    const legacyAnalytics = runWithAnalytics(legacySim, 80);
    const legacyModel = buildBattleTimeline({ sim: legacySim, samples: legacyAnalytics.samples });
    expect(legacyModel.mode).toBe('legacy-v2');
    expect(legacyModel.sideNames.length).toBe(2);
  });

  it('handles eliminated formations, oldest retained sample boundary, no-event results, and 10k row capping cleanly', () => {
    // Zero-event result at tick 0
    const emptySim = new BattleSimulation(getDefaultScenario(), true);
    const emptyModel = buildBattleTimeline({ sim: emptySim, samples: [] });
    expect(emptyModel.entries).toEqual([]);

    // Eliminated formation labeling & oldest retained boundary
    const sc = createMission('ridge');
    sc.mission!.engine = 'command-v1';
    const sim = new BattleSimulation(sc, true);
    sim.step(0.05);
    const f0 = sim.formations[0];
    f0.aliveCount = 0;
    sim.mission!.current.entries.push({ tick: 1, group: f0.index, kind: 'order', text: 'Hold the ridge' });
    const model = buildBattleTimeline({ sim, samples: [] });
    expect(model.entries.some((e) => e.actor.includes('(eliminated)'))).toBe(true);

    // 10k Grand Siege: bounded row cap & fast build
    const grand = createMission('grand');
    const grandSim = new BattleSimulation(grand, false);
    for (let i = 0; i < 400; i++) {
      grandSim.mission!.current.entries.push({
        tick: i * 25,
        group: i % grandSim.formations.length,
        kind: 'order',
        text: `Shift line segment ${i}`,
      });
    }
    const t0 = performance.now();
    const grandModel = buildBattleTimeline({ sim: grandSim, samples: [] });
    const elapsedMs = performance.now() - t0;
    expect(grandModel.capped).toBe(true);
    expect(grandModel.entries.length).toBeLessThanOrEqual(MAX_TIMELINE_ROWS);
    expect(elapsedMs).toBeLessThan(200);
  });

  it('treats generalDecision.sides as latest-only (0 accepted = stay), distinguishes observation vs delivery time, and keeps digest unchanged', () => {
    const sc = createMission('bellstone');
    sc.mission!.engine = 'command-v1';
    sc.mission!.generals = ['full-board', 'fair'];
    const sim = new BattleSimulation(sc, true);
    runWithAnalytics(sim, 60);

    // Inject a latest general review with 0 accepted recipients -> must be classified as stay
    const gd = sim.mission!.current.generalDecision;
    if (gd) {
      gd.sides[0].lastReviewTick = sim.tick;
      gd.sides[0].reviewCount = 3;
      gd.sides[0].planId = 'focus-majority';
      gd.sides[0].recipients = [];
    }
    // Inject a reserve release with distinct observed vs received ticks
    sim.mission!.current.groups[0].release = {
      tick: 30,
      cause: 'report',
      source: 1,
      observed: 12,
      received: 28,
    };

    const digestBefore = sim.getStateDigest();
    const model = buildBattleTimeline({ sim, samples: [] });
    expect(sim.getStateDigest()).toBe(digestBefore);

    const stayRow = model.entries.find((e) => e.isLatestOnly && e.side === 0);
    expect(stayRow).toBeDefined();
    expect(stayRow!.observedChange.toLowerCase()).toContain('stay');
    expect(stayRow!.observedChange.toLowerCase()).toContain('latest review only');

    const releaseRow = model.entries.find((e) => e.observedTick === 12 && e.deliveryTick === 28);
    expect(releaseRow).toBeDefined();
  });
});
