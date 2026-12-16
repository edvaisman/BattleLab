import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, type Directive } from '@battlelab/scenario-schema';
import { boards, newGame } from '../apps/web/src/battleSetup.js';
import { Playback, type Frame, type Command } from '../apps/web/src/playback.js';
import { Recovery, validCheckpoint } from '../apps/web/src/recovery.js';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/index.js';
import { TakeCommandController } from '../apps/web/src/command/TakeCommandController.js';

function game() {
  return newGame(boards[0], ['default', 'default'], 'deathmatch');
}
function worker() {
  const frames: Frame[] = [];
  const playback = new Playback((frame) => frames.push(structuredClone(frame, { transfer: [frame.buffer] })));
  const send = (command: Command) => playback.command(command);
  const scenario = game();
  send({ type: 'init', scenario, generation: 1, budget: 16 << 20 });
  const recycle = () => send({ type: 'recycle', buffer: frames.at(-1)!.buffer });
  let sequence = 0;
  const step = () => {
    recycle();
    send({ type: 'step', sequence: ++sequence });
  };
  const seek = (tick: number) => {
    recycle();
    send({ type: 'seek', tick, sequence: ++sequence });
  };
  const group = (side: 0 | 1) => scenario.formations.filter((f) => f.armyId === side);
  return { scenario, send, recycle, frames, step, seek, group, next: () => ++sequence, playback };
}

it('sends a same-tick group batch through the Worker, saves side and selection, restores exact live history', async () => {
  const { frames, step, group, send, recycle, next, playback } = worker();
  step();
  const selected = group(1)
    .slice(0, 2)
    .map((f) => f.id);
  send({
    type: 'selection',
    ui: {
      controlledSide: 1,
      selectedSide: 1,
      selectedGroupId: selected[0],
      selectedGroupIds: selected,
      paused: true,
      layout: 'full',
    },
  });
  recycle();
  send({
    type: 'orders',
    members: [...selected, group(0)[0].id, 'missing'].map((groupId, i) => ({ groupId, receiptId: i + 1 })),
    order: 'hold',
    sequence: next(),
  });
  const result = frames.at(-1)!;
  expect(result.notices?.map((n) => n.type === 'receipt' && [n.id, n.tick, !!n.error])).toEqual([
    [1, 2, false],
    [2, 2, false],
    [3, 2, true],
    [4, 2, true],
  ]);
  expect(result.tape?.map((o) => o.group)).toEqual(selected);
  expect(validCheckpoint(result.saved!)).toBe(true);
  expect(result.saved!.ui?.selectedGroupIds).toEqual(selected);
  expect(result.saved!.ui?.selectedGroupId).toBe(selected[0]);
  const storage = new Recovery();
  await storage.save(result.saved!);
  expect(storage.error).toMatch(/export/i);
  expect(storage.available?.snapshot.tick).toBe(1);
  for (let i = 0; i < 25; i++) step();
  const resumed = new BattleSimulation(storage.available!.scenario, false);
  resumed.resumeMission(storage.available!.snapshot);
  for (let i = 0; i < 25; i++) resumed.step();
  expect(resumed.mission!.current).toEqual(frames.at(-1)!.mission);
  expect(resumed.mission!.current.groups.filter((g) => g.lock === 'hold')).toHaveLength(2);
  expect(resumed.mission!.current.generalDecision?.sides[1].reviewCount).toBe(1);
  const invalid = structuredClone(result.saved!);
  invalid.ui!.selectedGroupIds = [group(0)[0].id];
  expect(validCheckpoint(invalid)).toBe(false);
  playback.dispose();
});

it('preserves the entire future on rejection, archives only once per accepted branch and keeps FIFO orders', () => {
  const { frames, step, seek, group, send, recycle, next, playback } = worker();
  for (let i = 0; i < 6; i++) step();
  const id = group(0)[0].id;
  recycle();
  send({ type: 'orders', members: [{ groupId: id, receiptId: 1 }], order: 'hold', sequence: next() });
  step();
  step();
  seek(2);
  recycle();
  send({ type: 'orders', members: [{ groupId: 'obsolete', receiptId: 2 }], order: 'join', sequence: next() });
  const rejection = frames.at(-1)!;
  expect(rejection.stats.last).toBe(8);
  expect(rejection.tape).toEqual([{ order: 'hold', tick: 7, group: id }]);
  expect(rejection.notices?.map((n) => n.type)).toEqual(['receipt']);
  recycle();
  send({
    type: 'orders',
    members: [
      { groupId: id, receiptId: 3 },
      { groupId: id, receiptId: 4 },
    ],
    order: 'hold',
    sequence: next(),
  });
  const branch = frames.at(-1)!;
  expect(branch.notices?.map((n) => n.type)).toEqual(['branch', 'receipt', 'receipt']);
  const n = branch.notices![0];
  if (n.type !== 'branch') throw Error('missing old run');
  expect(n.branch.divergenceTick).toBe(2);
  expect(n.branch.createdAtTick).toBe(8);
  expect(parseScenarioJson(n.branch.portableJson).value?.mission?.orders).toEqual(rejection.tape);
  expect(branch.tape).toEqual([{ order: 'hold', tick: 3, group: id }]);
  expect(branch.stats.last).toBe(2);
  step();
  expect(frames.at(-1)!.notices).toBeUndefined();
  playback.dispose();
});

it('does not lose an order result when a pause supersedes an unsent frame', () => {
  const { frames, send, next, group, playback } = worker();
  // Occupy both display buffers.
  send({ type: 'step', sequence: next() });
  send({
    type: 'orders',
    members: [{ groupId: group(1)[0].id, receiptId: 17 }],
    order: 'hold',
    sequence: next(),
  });
  send({ type: 'pause', sequence: next() });
  expect(frames).toHaveLength(2);
  send({ type: 'recycle', buffer: frames[0].buffer });
  expect(frames.at(-1)!.notices).toEqual([{ type: 'receipt', id: 17, tick: 2, error: undefined }]);
  expect(frames.at(-1)!.saved!.scenario.mission!.orders).toHaveLength(1);
  playback.dispose();
});

it('changing control never rewrites the opposing planner or invalidates an accepted receipt on rejection', () => {
  const w = new BattleSimulation(game(), false);
  const c = new TakeCommandController();
  const before = w.getStateDigest();
  c.takeOver(0, w);
  c.takeOver(1, w);
  c.takeOver(0, w);
  expect(w.scenario.mission!.generals).toEqual(['fair', 'fair']);
  expect(w.getStateDigest()).toBe(before);
  const f = w.formations.find((g) => g.armyId === 0)!;
  c.selectGroup(f.id, false, w);
  const [live] = c.issueOrder(w, 'hold', { queueOrder: (i, d) => w.mission!.queue(w, i, d) });
  w.step();
  c.sync(w);
  const [failed] = c.issueOrder(w, 'join', { queueOrder: () => 'sent' });
  c.acknowledge(failed.id, w.tick + 1, 'Rejected by Worker');
  expect(failed.status).toBe('rejected');
  expect(live.status).toBe('accepted');
});

it('uses the newest local fallback when a previous persisted value survives quota refusal', () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      setItem() {
        throw new Error('quota');
      },
      getItem() {
        return 'old';
      },
    },
  });
  try {
    const adapter = new MatchContinuityAdapter();
    expect(adapter.safeWriteStorage('tape', 'new')).toBe(false);
    expect(adapter.safeReadStorage('tape')).toBe('new');
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

it('reconciles superseded receipts after a branch and when control changes in the inspector', () => {
  const w = new BattleSimulation(game(), true);
  const c = new TakeCommandController();
  const f = w.formations.find((a) => a.armyId === 1)!;
  c.takeOver(1);
  c.selectGroup(f.id, false, w);
  const host = { queueOrder: (i: number, order: Directive) => w.mission!.queue(w, i, order) };
  const [hold] = c.issueOrder(w, 'hold', host);
  w.step();
  c.sync(w);
  expect(hold.status).toBe('accepted');
  const [release] = c.issueOrder(w, 'release', host);
  w.step();
  c.sync(w);
  expect(release.status).toBe('achieved');
  expect(hold.status).toBe('superseded');
  w.seek(1);
  w.branchHere();
  c.branch(w.tick);
  c.sync(w);
  expect(c.receipts).toEqual([hold]);
  expect(hold.status).toBe('accepted');
  expect(w.mission!.queue(w, f.index, 'return')).toBe(true);
  w.step();
  c.sync(w);
  expect(hold.status).toBe('superseded');
  c.continuity.suspendGraphics();
  expect(c.previewOrder(w, 'hold').eligible).toHaveLength(0);
  c.continuity.onGraphicsContextRestored();
  expect(c.previewOrder(w, 'hold').eligible).toHaveLength(1);
});
