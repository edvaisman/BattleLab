import { it, expect } from 'vitest';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  createMission,
  getPresetById,
  missionVariant,
  missionCards,
  validateScenario,
  MAX_JSON_BYTES,
} from '@battlelab/scenario-schema';
import { Playback, applyFrame, type Frame } from '../apps/web/src/playback.js';
import { validCheckpoint, checkpoint, Recovery, earlierSetup } from '../apps/web/src/recovery.js';
import { readLaunch, missionLink } from '../apps/web/src/missionLinks.js';

it('publishes dated orders and the observed mission on the same transferable, including a rewind branch', () => {
  const s = createMission('court'),
    display = new BattleSimulation(s, false);
  let frame!: Frame;
  const engine = new Playback((f) => {
    frame = structuredClone(f, { transfer: [f.buffer] });
    applyFrame(display, frame, true);
  });
  engine.command({ type: 'init', scenario: s, generation: 1, budget: 16 << 20 });
  const recycle = () => engine.command({ type: 'recycle', buffer: frame.buffer });
  recycle();
  engine.command({ type: 'order', order: 'hold', index: 1, sequence: 1 });
  expect(display.scenario.mission!.orders).toEqual([{ tick: 1, group: s.formations[1].id, order: 'hold' }]);
  for (let i = 2; i <= 23; i++) {
    recycle();
    engine.command({ type: 'step', sequence: i });
  }
  const before = frame.mission!;
  expect(before.groups[1].lock).toBe('hold');
  recycle();
  engine.command({ type: 'order', order: 'release', index: 1, sequence: 24 });
  const saved = frame.saved!;
  expect(validCheckpoint(saved)).toBe(true);
  expect(saved.snapshot.tick).toBe(22);
  expect(saved.scenario.mission!.orders).toHaveLength(2);
  recycle();
  engine.command({ type: 'step', sequence: 25 });
  expect(frame.mission!.groups[1].lock).toBeNull();
  expect(before.groups[1].lock).toBe('hold');
  recycle();
  engine.command({ type: 'seek', tick: 12, sequence: 26 });
  expect(frame.saved).toBeUndefined();
  recycle();
  engine.command({ type: 'order', order: 'join', index: 2, sequence: 27 });
  expect(frame.tape?.map((o) => [o.tick, o.order])).toEqual([
    [1, 'hold'],
    [13, 'join'],
  ]);
  expect(frame.stats.last).toBe(12);
  engine.command({
    type: 'init',
    scenario: saved.scenario,
    generation: 2,
    budget: 16 << 20,
    resume: saved.snapshot,
  });
  expect(frame.stats.first).toBe(22);
  expect(frame.stats.last).toBe(22);
  expect(frame.mission).toEqual(before);
  recycle();
  engine.command({ type: 'step', sequence: 1 });
  expect(frame.mission!.groups[1].lock).toBeNull();
  expect(frame.tick).toBe(23);
  engine.dispose();
});

it('restores the true simulation after a gate change and detects a corrupt local save', () => {
  const w = new BattleSimulation(createMission('court'));
  for (let i = 0; i < 633; i++) w.step();
  w.mission!.queue(w, 1, 'return');
  const saved = checkpoint(w);
  expect(validCheckpoint(structuredClone(saved))).toBe(true);
  const other = new BattleSimulation(saved.scenario);
  other.resumeMission(saved.snapshot);
  expect(other.getStateDigest()).toBe(w.getStateDigest());
  for (let i = 0; i < 150; i++) {
    w.step();
    other.step();
  }
  expect(other.getStateDigest()).toBe(w.getStateDigest());
  expect(() => other.seek(632)).toThrow();
  other.seek(646);
  w.seek(646);
  expect(other.getStateDigest()).toBe(w.getStateDigest());
  saved.snapshot.kinematicsA[0]++;
  expect(validCheckpoint(saved)).toBe(false);
  expect(validCheckpoint({ ...saved, format: 'old' })).toBe(false);
});

it('retains earlier orders while refusing cross-build resume or corrupt data', () => {
  const s = createMission('court');
  s.mission!.revision = 4;
  const w = new BattleSimulation(s, false);
  w.step();
  w.mission!.queue(w, 1, 'hold');
  const entry = checkpoint(w);
  const { fingerprint, ...rest } = entry;
  const data = { ...rest, format: 'battlelab-v3.0-candidate.4' };
  const prior = { ...data, fingerprint: digestState(data) };
  expect(earlierSetup(entry)).toBeUndefined();
  expect(validCheckpoint(prior)).toBe(false);
  expect(earlierSetup(prior)).toEqual(w.scenario);
  expect(earlierSetup(prior)?.mission?.orders[0].tick).toBe(2);
  prior.scenario.seed++;
  expect(earlierSetup(prior)).toBeUndefined();
});

it('reports denied storage without making play depend on it', async () => {
  const store = new Recovery();
  await store.inspect();
  expect(store.error).toMatch(/unavailable/);
  const w = new BattleSimulation(createMission('court'));
  w.step();
  await store.save(checkpoint(w));
  expect(store.error).toMatch(/export/i);
});

const root = 'https://play.example/BattleLab/?session=private#not-for-sharing';
it('shares exact preset variants with short links and strips unrelated host parameters', async () => {
  for (const { id } of missionCards)
    for (const large of [false, true]) {
      const setup = createMission(id, {
        large,
        opponents: large ? 4000 : 100,
        opponent: large ? 'medieval' : 'peer',
      });
      setup.seed = 19;
      const s = validateScenario(setup).value!;
      const url = new URL(await missionLink(root, s));
      expect(url.searchParams.get('mission')).toBe(id);
      expect(url.searchParams.has('session')).toBe(false);
      expect(url.hash).toBe('');
      expect(validateScenario(await readLaunch(url)).value).toEqual(s);
    }
  expect(await readLaunch(new URL(root))).toBeUndefined();
  expect((await readLaunch(new URL(root), true))?.id).toBe('v3_court');
  await expect(readLaunch(new URL(root + '#other?mission=invalid'))).resolves.toBeUndefined();
  await expect(readLaunch(new URL('https://play.example/?mission=relay&size=42'))).rejects.toThrow();
  await expect(
    readLaunch(new URL('https://play.example/?mission=relay&opponent=constructor')),
  ).rejects.toThrow();
});
it('keeps the eight-minute siege distinct from the courtyard card, even for an earlier setup', async () => {
  const original = missionVariant(getPresetById('siege_10k')!);
  original.mission!.revision = 7;
  const link = new URL(await missionLink(root, original));
  expect(link.search + link.hash).toBe('?mission=siege_10k#setup=7');
  const replay = await readLaunch(link);
  expect(validateScenario(replay).value).toEqual(validateScenario(original).value);
  expect(replay?.mission?.seconds).toBe(480);
  expect(replay?.commanders).toBeUndefined();
  expect((await readLaunch(new URL('https://play.example/?mission=grand')))?.mission?.seconds).toBe(720);
  await expect(readLaunch(new URL('https://play.example/?mission=siege_10k#setup=70'))).rejects.toThrow();
  original.mission!.sustain = 22;
  expect(new URL(await missionLink(root, original)).hash.startsWith('#battle=')).toBe(true);
});
it('round trips edited games and orders through a bounded client-only fragment', async () => {
  const s = createMission('grand');
  s.mission!.stock = 70;
  s.name = 'Δ <edited> & 🏁';
  s.mission!.orders.push({ group: s.formations[1].id, tick: 2, order: 'join' });
  const url = new URL(await missionLink(root, s));
  expect(url.search).toBe('');
  expect(url.hash.startsWith('#battle=')).toBe(true);
  expect(await readLaunch(url)).toEqual(validateScenario(s).value);
  const bytes = await new Response(
    new Blob(['x'.repeat(MAX_JSON_BYTES + 1)]).stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer();
  url.hash = '#battle=' + btoa(String.fromCharCode(...new Uint8Array(bytes)));
  await expect(readLaunch(url)).rejects.toThrow('large');
  url.hash = '#battle=' + 'A'.repeat(12000);
  await expect(readLaunch(url)).rejects.toThrow('Long link');
});

it('acknowledges only accepted edits and preserves future history on a rejected order', () => {
  const s = createMission('court');
  s.mission!.orders = [{ group: s.formations[1].id, order: 'hold', tick: 5 }];
  const frames: Frame[] = [];
  const backend = new Playback((f) => frames.push(structuredClone(f, { transfer: [f.buffer] })));
  backend.command({ type: 'init', scenario: s, budget: 16 << 20, generation: 1 });
  const recycle = () => backend.command({ type: 'recycle', buffer: frames.shift()!.buffer });
  // Both transports held at the display. Force the rejected response to wait.
  for (let i = 1; i <= 12; i++) backend.command({ type: 'step', sequence: i });
  backend.command({ type: 'seek', sequence: 13, tick: 3 });
  backend.command({ type: 'order', sequence: 14, order: 'plaza-c', index: 1 });
  expect(frames).toHaveLength(2);
  recycle();
  expect(frames.at(-1)).toMatchObject({
    orderAccepted: false,
    tick: 3,
    sequence: 14,
    stats: { last: 12 },
    tape: s.mission!.orders,
  });
  recycle();
  backend.command({ type: 'order', sequence: 15, order: 'join', index: 1 });
  expect(frames.at(-1)).toMatchObject({
    orderAccepted: true,
    tick: 3,
    sequence: 15,
    stats: { last: 3 },
    tape: [{ tick: 4, order: 'join' }],
  });
  recycle();
  backend.command({ type: 'step', sequence: 15 });
  backend.command({ type: 'step', sequence: 14 });
  expect(frames).toHaveLength(1);
  backend.command({ type: 'step', sequence: 16 });
  expect(frames.at(-1)!.tick).toBe(4);
  expect(frames.at(-1)!.orderAccepted).toBeUndefined();
  backend.dispose();
});

it('keeps the last legal order at the replay limit without reporting a phantom command', () => {
  const s = createMission('court');
  s.mission!.orders = Array.from({ length: 511 }, (_, i) => ({
    tick: i + 2,
    group: s.formations[0].id,
    order: 'join' as const,
  }));
  const w = new BattleSimulation(s);
  expect(w.mission!.queue(w, 0, 'hold')).toBe(true);
  const digest = w.getStateDigest();
  expect(w.mission!.queue(w, 0, 'release')).toBe(false);
  expect(w.getStateDigest()).toBe(digest);
  expect(w.mission!.spec.orders.length).toBe(512);
});

it('round trips an edited Grand Siege in a short private fragment while preserving the original revision', async () => {
  const root = 'https://example.test/BattleLab/?mission=court#ignore';
  const s = createMission('grand');
  s.mission!.revision = 4;
  s.commanders = {
    version: 1,
    sides: [
      { aggression: 95, creativity: 90, discipline: 25 },
      { aggression: 15, creativity: 35, discipline: 85 },
    ],
  };
  const short = new URL(await missionLink(root, s));
  expect(short.search).toBe('?mission=grand');
  expect(short.hash).toBe('#styles=Daring.Cautious.4');
  expect(validateScenario(await readLaunch(short)).value).toEqual(s);
  for (const hash of [
    '#styles=constructor.Cautious.4',
    '#styles=Original.Unknown.4',
    '#styles=Daring.Cautious.3',
    '#styles=Daring.Cautious.4.extra',
  ]) {
    short.hash = hash;
    await expect(readLaunch(short)).rejects.toThrow();
  }
  s.mission!.orders.push({ group: s.formations[1].id, tick: 42, order: 'hold' });
  const full = new URL(await missionLink(root, s));
  expect(full.hash.startsWith('#battle=')).toBe(true);
  expect((await readLaunch(full))?.mission?.orders).toEqual(s.mission!.orders);
  s.mission!.orders = [];
  s.commanders.sides[0]!.aggression = 94;
  expect(new URL(await missionLink(root, s)).hash.startsWith('#battle=')).toBe(true);
});
