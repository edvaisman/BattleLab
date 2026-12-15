import { expect, it } from 'vitest';
import { Recorder, reviewHTML, cadence, MOTION_BYTES, GROUP_FIELDS, CREW_FIELDS } from '@battlelab/analytics';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { Playback, type Frame } from '../apps/web/src/playback.js';
import { readFileSync } from 'node:fs';

const template = readFileSync('apps/web/src/review.html', 'utf8');
it('keeps aggregate observations out of authoritative state and clips future samples and events on branches', () => {
  const s = createMission('court');
  const w = new BattleSimulation(s),
    plain = new BattleSimulation(s, false),
    r = new Recorder(w);
  for (let i = 1; i <= 135; i++) {
    w.step();
    plain.step();
    r.capture(w);
  }
  expect(w.getStateDigest()).toBe(plain.getStateDigest());
  const tape = r.export(w);
  expect(tape.start).toBe(0);
  expect(tape.end).toBe(135);
  expect(tape.frames.map((f) => f.tick)).toEqual([...Array.from({ length: 14 }, (_, i) => i * 10), 135]);
  expect(tape.frames.at(-1)!.inside).toEqual(w.mission!.current.score.inside);
  expect(tape.events.length).toBeGreaterThan(0);
  w.seek(51);
  const history = r.export(w);
  expect(history.end).toBe(51);
  expect(history.frames.every((f) => f.tick <= 51)).toBe(true);
  expect(history.events.every((e) => e.tick <= 51)).toBe(true);
  w.seek(135);
  expect(r.export(w)).toEqual(tape);
  w.seek(51);
  r.truncate(51);
  w.branchHere();
  w.mission!.queue(w, 0, 'hold');
  w.step();
  r.capture(w);
  const altered = r.export(w);
  expect(altered.frames.at(-1)!.tick).toBe(52);
  expect(altered.events.at(-1)?.text).toContain('Player order');
  const saved = w.captureSnapshot(),
    other = new BattleSimulation(w.scenario);
  other.resumeMission(saved);
  const continuation = new Recorder(other);
  other.step();
  continuation.capture(other);
  const segment = continuation.export(other);
  expect(segment.frames.map((f) => f.tick)).toEqual([52, 53]);
  expect(segment.events.every((e) => e.tick >= 52)).toBe(true);
});

it('escapes scenario names and labels inside an inert record and round trips the exact text', () => {
  const s = createMission('district');
  s.name = '</script><script>bad()</script> $& 💠';
  const w = new BattleSimulation(s, false);
  const r = new Recorder(w).export(w),
    html = reviewHTML(template, r);
  expect(html).not.toContain('<script>bad()');
  expect(html).not.toContain('__BATTLELAB_OBSERVATION');
  const loaded = JSON.parse(html.split('id="record">')[1].split('</script>')[0]);
  expect(loaded.name).toEqual(s.name);
  expect(loaded.frames[0].buffer).toHaveLength(r.groups.length * GROUP_FIELDS + 60 * CREW_FIELDS);
  expect(loaded.frames[0].buffer).toEqual(Array.from(r.frames[0].buffer));
  expect(loaded.snapshot).toBeUndefined();
  expect(html).not.toMatch(/\b(?:fetch|WebSocket|importScripts)\(/);
});

it('bounds packed movement data even for 30 minutes with 80 independent groups', () => {
  for (const [n, c] of [
    [8, 0],
    [40, 60],
    [80, 0],
    [80, 120],
    [80, 1280],
  ]) {
    const step = cadence(n, c, 1800);
    expect(step % 10).toBe(0);
    expect((Math.floor(36000 / step) + 2) * 4 * (n * GROUP_FIELDS + c * CREW_FIELDS)).toBeLessThanOrEqual(
      MOTION_BYTES,
    );
  }
});

it('returns history once on request after transport starvation and keeps the worker usable', () => {
  const s = createMission('court'),
    frames: Frame[] = [];
  const p = new Playback((f) => frames.push(structuredClone(f, { transfer: [f.buffer] })));
  p.command({ type: 'init', scenario: s, budget: 16 << 20, generation: 1 });
  for (let i = 1; i <= 31; i++) p.command({ type: 'step', sequence: i });
  expect(frames).toHaveLength(2);
  expect(frames.some((f) => f.recording)).toBe(false);
  p.command({ type: 'recording', sequence: 32 });
  const recycle = () => p.command({ type: 'recycle', buffer: frames.shift()!.buffer });
  recycle();
  const segment = frames.at(-1)?.recording!;
  expect(segment.frames.map((f) => f.tick)).toEqual([0, 10, 20, 30, 31]);
  recycle();
  p.command({ type: 'step', sequence: 33 });
  expect(frames.at(-1)!.tick).toBe(32);
  expect(frames.at(-1)!.recording).toBeUndefined();
  expect(segment.end).toBe(31);
  p.dispose();
});
