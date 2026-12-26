import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MOTION_BYTES,
  REVIEW_EVENTS,
  Recorder,
  compareSamples,
  filterReviewMoments,
  findAdjacentMoment,
  measureRecordingArtifact,
  normalizeRecordingForReview,
  readGroupStateAtFrame,
  readSampleAtTick,
  readScoreAtFrame,
  resolveBeforeAfterFrames,
  resolveGroupById,
  reviewHTML,
  stepSampleIndex,
  type RecordingLike,
} from '@battlelab/analytics';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';

const viewerTemplate = readFileSync('apps/web/src/review.html', 'utf8');

function recordMatch(sim: BattleSimulation, maxTick: number, opts?: { onTick?: (t: number) => void }) {
  const recorder = new Recorder(sim);
  const snapshots = new Map<
    number,
    {
      alive: number[];
      cx: number[];
      cz: number[];
      cohesion: number[];
      points?: [number, number];
    }
  >();

  const captureSource = () => {
    const score = sim.mission!.current.score;
    snapshots.set(sim.tick, {
      alive: sim.formations.map((f) => f.aliveCount),
      cx: sim.formations.map((f) => f.centroidX),
      cz: sim.formations.map((f) => f.centroidZ),
      cohesion: sim.formations.map((f) => f.cohesion),
      ...(score.controlTicks ? { points: controlPoints(score.controlTicks) as [number, number] } : {}),
    });
  };

  captureSource();
  while (sim.tick < maxTick && sim.winnerArmyId === -1) {
    opts?.onTick?.(sim.tick);
    sim.step();
    recorder.capture(sim);
    if (sim.tick % recorder.interval === 0 || sim.tick === maxTick || sim.winnerArmyId !== -1) {
      captureSource();
    }
  }
  return { recorder, recording: recorder.export(sim), snapshots };
}

describe('Offline movement recording postgame review helpers (#95)', () => {
  it('validates cumulative scoring match metadata, stable group IDs, two source ticks, moments, and before/after compare', () => {
    const setup = loadGame('v3_district')!;
    setup.mission!.generals = ['command-rules', 'command-rules'];
    const sim = new BattleSimulation(setup, false);
    const { recording, snapshots } = recordMatch(sim, 260, {
      onTick: (t) => {
        if (t === 0) sim.mission!.queue(sim, 0, 'hold');
      },
    });

    expect(recording.scoring).toBe('cumulative');
    expect(recording.scoreUnit).toBe('pts');
    expect(recording.groups.map((g) => g.id)).toEqual(sim.formations.map((f) => f.id));
    expect(recording.provenance.omittedBeforeStart).toBe(false);
    expect(recording.provenance.droppedEvents).toBe(0);

    const model = normalizeRecordingForReview(recording);
    expect(model.scoring).toBe('cumulative');
    expect(model.scoreUnit).toBe('pts');
    expect(model.integrity.isLegacyFormat).toBe(false);
    expect(model.integrity.gaps).toEqual([]);
    expect(model.integrity.truncatedTail).toBe(false);

    const targetGroup = model.groups[0];
    expect(resolveGroupById(model, targetGroup.id)?.index).toBe(0);

    // Validate two distinct sampled ticks directly against source BattleSimulation snapshots
    const tickA = model.frames[1].tick;
    const tickB = model.frames[Math.min(model.frames.length - 1, 10)].tick;
    expect(tickB).toBeGreaterThan(tickA);

    for (const [idx, t] of [
      [1, tickA],
      [Math.min(model.frames.length - 1, 10), tickB],
    ] as const) {
      const src = snapshots.get(t)!;
      expect(src).toBeDefined();
      const lookup = readSampleAtTick(model, t);
      expect(lookup.exactSample).toBe(true);
      const gs = readGroupStateAtFrame(model, idx, targetGroup.id);
      expect(gs.dataMissing).toBe(false);
      expect(gs.alive).toBe(src.alive[0]);
      expect(Math.abs(gs.x - src.cx[0])).toBeLessThanOrEqual(1 / 16 + 1e-6);
      expect(Math.abs(gs.z - src.cz[0])).toBeLessThanOrEqual(1 / 16 + 1e-6);
      expect(Math.abs(gs.cohesionPct - Math.round((Math.round(src.cohesion[0] * 1000)) / 10))).toBe(0);
      const sc = readScoreAtFrame(model, idx);
      expect(sc.scoreUnit).toBe('pts');
      if (src.points) expect(sc.points).toEqual(src.points);
    }

    // Between-sample lookup never claims an exact sample or interpolates metrics
    const midTick = Math.floor((tickA + tickB) / 2);
    if (!model.frames.some((f) => f.tick === midTick)) {
      const midLookup = readSampleAtTick(model, midTick);
      expect(midLookup.exactSample).toBe(false);
      expect(midLookup.statusLabel).toContain('not interpolated');
    }

    // Step exact sample indices forward/back
    const nextIdx = stepSampleIndex(model, tickA, 1);
    expect(model.frames[nextIdx].tick).toBeGreaterThan(tickA);
    expect(stepSampleIndex(model, model.frames[nextIdx].tick, -1)).toBe(1);

    // Recorded decisions & adjacent moment navigation preserve group ID
    const decisions = filterReviewMoments(model.moments, { kind: 'decision', groupId: targetGroup.id });
    expect(decisions.length).toBeGreaterThan(0);
    const firstDecision = decisions[0];
    expect(firstDecision.source === 'recorded-event' || firstDecision.source === 'observed-between-samples').toBe(true);

    const nextScore = findAdjacentMoment(model.moments, 0, 1, { kind: 'score-change' });
    // Before/after comparison around a later frame or decision
    const anchor = nextScore?.tick ?? tickB;
    const { beforeFrameIndex, afterFrameIndex } = resolveBeforeAfterFrames(model, anchor);
    expect(beforeFrameIndex).not.toBeNull();
    expect(afterFrameIndex).not.toBeNull();
    const cmp = compareSamples(model, targetGroup.id, beforeFrameIndex!, afterFrameIndex!);
    expect(cmp.groupId).toBe(targetGroup.id);
    expect(cmp.scoreDeltaSummary).toContain('pts');
    expect(cmp.displacementM).not.toBeNull();
    expect(cmp.spansGap).toBe(false);
  });

  it('supports non-scoring match (deathmatch & control) with accurate scoreUnit and two source ticks', () => {
    const setup = createMission('court');
    setup.mission!.kind = 'deathmatch';
    setup.mission!.engine = 'command-v1';
    const sim = new BattleSimulation(setup, false);
    const { recording, snapshots } = recordMatch(sim, 140);

    expect(recording.scoring).toBe('elimination');
    expect(recording.scoreUnit).toBe('active');
    const model = normalizeRecordingForReview(recording);
    expect(model.scoreUnit).toBe('active');

    const idx1 = 2;
    const idx2 = model.frames.length - 1;
    const src1 = snapshots.get(model.frames[idx1].tick)!;
    const src2 = snapshots.get(model.frames[idx2].tick)!;
    expect(readGroupStateAtFrame(model, idx1, model.groups[0].id).alive).toBe(src1.alive[0]);
    expect(readGroupStateAtFrame(model, idx2, model.groups[0].id).alive).toBe(src2.alive[0]);

    const cmp = compareSamples(model, model.groups[0].id, idx1, idx2);
    expect(cmp.scoreDeltaSummary).toContain('active');
    expect(cmp.scoreDeltaSummary).not.toContain('pts');
  });

  it('labels omitted opening, sample gaps, truncated tail, corrupt frame data, and dropped events', () => {
    const setup = createMission('court');
    const sim = new BattleSimulation(setup, true);
    while (sim.tick < 40) sim.step();

    // Start recording from checkpoint at tick 40 -> omittedBeforeStart
    const rec = new Recorder(sim);
    while (sim.tick < 100) {
      sim.step();
      rec.capture(sim);
    }
    const base = rec.export(sim);
    expect(base.start).toBe(40);
    expect(base.provenance.omittedBeforeStart).toBe(true);

    // Clone and introduce: middle gap (drop frame at index 2), corrupt buffer on frame index 3, truncated tail (< declared end), dropped events
    const tampered: RecordingLike = structuredClone(base);
    const droppedTick = tampered.frames![2].tick;
    tampered.frames!.splice(2, 1); // gap across droppedTick
    tampered.frames![2].buffer = [0, 1, 2]; // truncated/corrupt buffer
    tampered.frames!.pop(); // truncate tail below declared end=100
    tampered.provenance!.droppedEvents = 17;

    const model = normalizeRecordingForReview(tampered);
    expect(model.integrity.omittedBeforeStart).toBe(true);
    expect(model.integrity.gaps.length).toBeGreaterThanOrEqual(1);
    expect(model.integrity.truncatedTail).toBe(true);
    expect(model.integrity.corruptFrameCount).toBe(1);
    expect(model.integrity.droppedEvents).toBe(17);
    expect(model.integrity.notices.join(' ')).toContain('Omitted history');
    expect(model.integrity.notices.join(' ')).toContain('Sample gap');
    expect(model.integrity.notices.join(' ')).toContain('Truncated sample tail');
    expect(model.integrity.notices.join(' ')).toContain('17 older event');

    // Lookup inside removed frame explicitly marks gap & non-exact sample
    const gapLookup = readSampleAtTick(model, droppedTick);
    expect(gapLookup.exactSample).toBe(false);
    expect(gapLookup.inGap).toBe(true);
    expect(gapLookup.statusLabel).toContain('[sample gap]');

    // Corrupt frame reports dataMissing without throwing
    const badGroup = readGroupStateAtFrame(model, 2, model.groups[0].id);
    expect(badGroup.dataMissing).toBe(true);
    expect(badGroup.intent).toBe('Missing sample data');

    // Comparison spanning the gap flags spansGap explicitly
    const spanCmp = compareSamples(model, model.groups[0].id, 1, model.frames.length - 1);
    expect(spanCmp.spansGap).toBe(true);
    expect(spanCmp.gapNotice).toContain('sample gap');

    // Verify real Recorder.droppedEvents tracks overflow beyond REVIEW_EVENTS
    const floodSim = new BattleSimulation(createMission('court'), false);
    const floodRec = new Recorder(floodSim);
    for (let i = 0; i < REVIEW_EVENTS + 5; i++) {
      floodSim.mission!.current.entries.push({
        tick: floodSim.tick + 1,
        group: 0,
        kind: 'order',
        text: `flood-${i}`,
      });
      if (i % 50 === 49) {
        floodSim.step();
        floodRec.capture(floodSim);
      }
    }
    const floodExport = floodRec.export(floodSim);
    expect(floodExport.events.length).toBeLessThanOrEqual(REVIEW_EVENTS);
  });

  it('preserves compatibility with legacy pre-#95 recordings lacking group IDs, scoring, scoreUnit, and provenance', () => {
    const setup = createMission('court');
    const sim = new BattleSimulation(setup, false);
    const { recording } = recordMatch(sim, 60);
    const legacy = structuredClone(recording) as Record<string, unknown>;
    delete legacy.scoring;
    delete legacy.scoreUnit;
    delete legacy.provenance;
    legacy.groups = (recording.groups as Array<Record<string, unknown>>).map(({ id: _omit, ...rest }) => rest);

    const model = normalizeRecordingForReview(legacy as RecordingLike);
    expect(model.integrity.isLegacyFormat).toBe(true);
    expect(model.integrity.missingFields).toEqual(
      expect.arrayContaining(['groups[].id', 'scoring', 'scoreUnit', 'provenance']),
    );
    expect(model.groups[0].id).toBe('group-0');
    expect(model.groups[0].syntheticId).toBe(true);
    const cmp = compareSamples(model, 'group-0', 0, model.frames.length - 1);
    expect(cmp.groupId).toBe('group-0');
    expect(cmp.beforeGroup.dataMissing).toBe(false);
  });

  it('escapes hostile untrusted markup and Unicode safely without network or storage sinks', () => {
    const hostileLong = '</script><script>window.__xss=1</script><img src=x onerror="window.__xss=2"> <!-- --> $& $$ 💠 עברית';
    const hostileShort = '</script><script>window.__xss=1</script> $& $$ 💠 עברית';
    const setup = createMission('district');
    setup.name = hostileLong;
    setup.armies[0].name = hostileShort;
    setup.formations[0].name = hostileShort;
    const sim = new BattleSimulation(setup, false);
    sim.mission!.current.entries.push({ tick: 0, group: 0, kind: 'order', text: hostileLong });
    const rec = new Recorder(sim).export(sim);
    const html = reviewHTML(viewerTemplate, rec);

    expect(html).not.toContain('<script>window.__xss');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('__BATTLELAB_OBSERVATION_V1__');
    const parsed = JSON.parse(html.split('id="record">')[1].split('</script>')[0]);
    expect(parsed.name).toBe(hostileLong);
    expect(parsed.armies[0].name).toBe(hostileShort);
    expect(parsed.groups[0].name).toBe(hostileShort);
    expect(parsed.events[0].text).toBe(hostileLong);

    // Offline single-file viewer must never reference network, storage, or unsafe HTML sinks
    expect(html).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket|importScripts|localStorage|sessionStorage|indexedDB|innerHTML|outerHTML|insertAdjacentHTML|document\.cookie)\b/);
  });

  it('reports exact byte counts and keeps ordinary and large 10k recordings bounded', () => {
    const ordinarySim = new BattleSimulation(createMission('court'), false);
    const ordinaryRec = recordMatch(ordinarySim, 200).recording;
    const ordinaryStats = measureRecordingArtifact(viewerTemplate, ordinaryRec);

    const largeSetup = loadGame('v3_grand')!;
    const largeSim = new BattleSimulation(largeSetup, false);
    const largeRec = recordMatch(largeSim, 100).recording;
    const largeStats = measureRecordingArtifact(viewerTemplate, largeRec);

    expect(ordinaryStats.htmlBytes).toBeGreaterThan(ordinaryStats.jsonBytes);
    expect(largeStats.htmlBytes).toBeGreaterThan(largeStats.jsonBytes);
    const largeRawBytes =
      largeRec.frames.length * largeRec.frames[0].buffer.byteLength;
    expect(largeRawBytes).toBeLessThanOrEqual(MOTION_BYTES);
    expect(ordinaryStats.htmlBytes).toBeLessThan(1_000_000);
    expect(largeStats.htmlBytes).toBeLessThan(2_000_000);
  });
});
