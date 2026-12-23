import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { encodeVote, pack, STATE, ACTION } from '../tools/command-chain/general/features.js';
import { compile, firstBest } from '../tools/command-chain/general/forecast.js';
import { collect } from '../tools/command-chain/general/collect.js';
import { battle } from '../tools/command-chain/general/trial.js';

function decision(side: 0 | 1, displace: boolean) {
  const s = loadGame('v3_district')!;
  if (displace) for (const f of s.formations.filter((u) => u.armyId !== side).slice(-2)) f.x += 12;
  const w = new BattleSimulation(s, false);
  while (w.tick < 19) w.step();
  const m = w.mission!.current;
  const origin = w.formations.find((f) => f.armyId === side)!.index;
  const note = {
    source: origin,
    post: 0,
    observed: 1,
    arrives: 40,
    cause: 'losses' as const,
    strength: 1,
    losses: 3,
    eventTick: 1,
    x: 2,
    z: 5,
  };
  if (displace) m.command!.dispatches.push(note);
  const v = fairGeneralView(w, side);
  v.tick = 20;
  const b = chainBoard(w, m, v);
  const menu = directivesFor(b);
  expect(menu.length).toBeGreaterThan(1);
  const input = (old?: number[]) => encodeVote([b, -1, 'continue', b.units, menu, old], 0);
  return { w, b, menu, input, note };
}

it.each([0, 1] as const)(
  'only gives the General legal inputs, seat %i',
  (side) => {
    const a = decision(side, false),
      changed = decision(side, true);
    expect(a.w.captureSnapshot()).not.toEqual(changed.w.captureSnapshot());
    const expected = a.input();
    expect(changed.input()).toEqual(expected);
    expect(expected.state.length).toBe(STATE);
    expect(expected.actions.every((x) => x.length === ACTION)).toBe(true);
    expect(new Set(expected.actions.map((x) => pack([x]))).size).toBeGreaterThan(1);
    for (const p of a.menu) {
      p.goal = 'redacted';
      p.score += 999999;
    }
    expect(a.input([1e5, -5])).toEqual(expected);
    a.menu.reverse();
    expect(a.input()).toEqual({ state: expected.state, actions: [...expected.actions].reverse() });
    a.b.v.dispatches.push({ ...a.note, arrives: 19 });
    expect(a.input().state).not.toEqual(expected.state);
    expect(() => encodeVote([a.b, 0, 'continue', a.b.units, a.menu, undefined], 0)).toThrow();
    expect(() => encodeVote([a.b, -1, 'continue', a.b.units, a.menu, undefined], 20)).toThrow();
  },
  60000,
);

it('uses the actual previous action and omits the action currently being scored', () => {
  const h = 64,
    weights = new Float32Array(57416);
  // Route prior action[0] into one nonzero GRU candidate.
  weights[STATE] = 1;
  weights[(STATE + ACTION + 1) * h + 2 * h * h] = 1;
  const net = compile(new Uint8Array(weights.buffer), h);
  const state = new Int8Array(STATE),
    a = new Int8Array(ACTION);
  const z = net.advance(state);
  expect(z[0]).toBe(0);
  a[0] = 127;
  const next = net.advance(state, { hidden: z, chosen: a });
  expect(next[0]).toBeCloseTo(0.5 * Math.tanh(Math.tanh(1)), 6);
  expect(net.advance(state)).toEqual(z);
  expect(net.advance(state, { hidden: next, chosen: new Int8Array(ACTION) })[0]).toBeCloseTo(next[0] / 2, 6);
  expect(net.score(next, a).estimates).toEqual([0.5, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5]);
  expect(firstBest([net.score(z, a), net.score(next, a)])).toBe(0);
  a[0] = -128;
  expect(() => net.score(next, a)).toThrow();
  expect(() => compile(new Uint8Array(weights.buffer).subarray(4), h)).toThrow();
  expect(() => compile(new Uint8Array(weights.byteLength + 4), h)).toThrow();
  weights[0] = NaN;
  expect(() => compile(new Uint8Array(weights.buffer), h)).toThrow();
});

it('replays every legal option, restores the original and retains ineligible starts', () => {
  const game = {
    id: 'neon_north_market_peer_40v40',
    seat: 0 as const,
    rival: 'command-rules' as const,
    seed: 61900000,
  };
  const full = collect({ ...game, ordinal: 2 });
  const late = collect({ ...game, ordinal: 13 });
  expect(late.decision).toBeNull();
  expect(late.history).toEqual(full.history);
  expect(late.base).toEqual(full.base);
  const fork = full.decision!;
  expect(fork.tick).toBe(full.history[1][0]);
  expect(fork.branches.length).toBe(fork.labels.length);
  expect(fork.branches[fork.normal].ending).toEqual(full.base);
  expect(fork.branches[fork.normal].window).toEqual(full.history[1].slice(2));
  expect(fork.branches.every((b) => b.rival == null || b.rival >= fork.tick + 100)).toBe(true);
}, 60000);

// Give Continue a high forecast on purpose. The live-play intervention
// and the collection branch must have the very same physical consequence.
it('recovers the outcome of a one-turn forecast from an independent complete game', () => {
  const job = {
    id: 'neon_north_market_peer_40v40',
    seat: 0 as const,
    rival: 'command-rules' as const,
    seed: 61900000,
    ordinal: 2,
  };
  const network = compile(new Uint8Array(57416 * 4), 64);
  network.score = (_, a) => {
    const value = a[0] ? 1 : 0;
    return { estimates: [value, 0, 0, 0, 0, 0, 0, 0], value };
  };
  const e = collect(job);
  const found = battle(job, network, false);
  const index = found.full.decisions[0].issued;
  const arm = e.decision!.branches[index];
  expect(found.released.ending).toEqual(e.base);
  expect(index).not.toBe(e.decision!.normal);
  expect(found.full.ending).toEqual(arm.ending);
  expect(found.full.decisions[0].window).toEqual(arm.window);
  expect(found.full.ours).toBe(arm.ours);
  expect(found.full.rival).toBe(arm.rival);
  if (!('repeat' in found)) throw Error('Missing repeated test');
  const choices = found.repeat.decisions;
  expect(choices.length).toBeGreaterThan(1);
  expect(choices.every((d, i) => !i || d.tick - choices[i - 1].tick >= 600)).toBe(true);
}, 120000);
