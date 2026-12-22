import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { tacticsFor } from '../packages/simulation-core/src/v3/chain/commander.js';
import type { Fixture } from '../tools/command-chain/field-menu.js';
import { describe as features, type Features } from '../tools/command-chain/missions/input.js';
import { observeMission } from '../tools/command-chain/missions/observe.js';
import { compile } from '../tools/command-chain/missions/value.js';
import { trial } from '../tools/command-chain/missions/trial.js';

const job: Fixture = { id: 'neon_salt_plain_standard', seed: 19986001, seat: 0, rival: 'command-rules' };
const equal = (x: Features) => x.plans.map(() => ({ y: Array(8).fill(0), utility: 0 }));

function beforeDispatch(side: 0 | 1, perturb: boolean) {
  const s = loadGame('v3_district')!;
  if (perturb) for (const f of s.formations.filter((f) => f.armyId !== side).slice(0, 2)) f.x += 12;
  const w = new BattleSimulation(s, false);
  while (w.tick < 19) w.step();
  const m = w.mission!.current;
  const source = w.formations.find((f) => f.armyId === side)!.index;
  if (perturb)
    m.command!.dispatches.push({
      source,
      post: 0,
      observed: 1,
      arrives: 40,
      cause: 'losses',
      strength: 1,
      losses: 3,
      eventTick: 1,
      x: 2,
      z: 5,
    });
  const v = fairGeneralView(w, side);
  v.tick = 20;
  const b = chainBoard(w, m, v);
  const u = b.units.filter((f) => f.sector === 0 && !f.heldBack);
  const menu = tacticsFor(b, 0, 'protect', u, new Set());
  const input = () => features([b, 0, 'protect', u, menu, undefined]);
  return { u, menu, b, input, world: w.getStateDigest() };
}

it.each([0, 1] as const)(
  'hides unseen moves, pending reports, other commanders and tactic labels for seat %i',
  (side) => {
    const a = beforeDispatch(side, false),
      changed = beforeDispatch(side, true);
    const original = a.input();
    expect(changed.world).not.toEqual(a.world);
    expect(changed.input()).toEqual(original);
    for (const p of a.menu) {
      p.id = 'drive';
      p.score += 999;
    }
    const sibling = a.b.units.find((t) => t.sector === 1)!;
    sibling.energy = 0;
    const report = {
      post: 0,
      observed: 1,
      arrives: 19,
      cause: 'losses' as const,
      strength: 1,
      losses: 3,
      eventTick: 1,
      x: 2,
      z: 5,
    };
    a.b.v.dispatches.push({ ...report, source: sibling.index });
    expect(a.input()).toEqual(original);
    a.b.v.dispatches.push({ ...report, source: a.u[0].index });
    expect(a.input().members[0]).not.toEqual(original.members[0]);
    expect(a.input().members.slice(1)).toEqual(original.members.slice(1));
  },
  60000,
);

it('links every order to a real member and rejects malformed checkpoints', () => {
  const { input, menu } = beforeDispatch(0, false);
  const data = input();
  const pin = (v: Buffer) => createHash('sha256').update(v).digest('hex');
  const raw = Buffer.alloc(53129 * 4);
  const predict = compile(64, raw, pin(raw));
  expect(predict(data)).toEqual(equal(data));
  expect(() => compile(64, raw, '00')).toThrow();
  expect(() => compile(64, raw.subarray(4), pin(raw.subarray(4)))).toThrow();
  expect(() => predict({ ...data, members: data.members.slice(1) })).toThrow();
  const order = menu.find((p) => p.orders.length)!.orders[0];
  order.groupIndex = -1;
  expect(input).toThrow();
}, 60000);

it('samples only the four specified windows and measures from the preceding completed tick', () => {
  // Before the final-window fix a review at 2420 spilled into the 1520 window.
  const run = observeMission({ ...job, id: 'neon_four_bells_standard', seed: 19986002 });
  expect(run.decisions.map((d) => d.start.tick + 1)).toEqual([20, 1420]);
  for (const d of run.decisions)
    for (const a of d.branches) {
      const [short, long] = a.samples;
      expect(short.tick - d.start.tick).toEqual(short.duration);
      expect(long.tick - d.start.tick).toEqual(long.duration);
      expect(long.duration).toBeLessThanOrEqual(600);
      if (long.winner < 0) expect(long.duration).toBe(600);
    }
}, 60000);

it('keeps the normal memory and physical match with equal predictions', () => {
  const a = trial(job, 'released', () => {
    throw Error('reference must never call estimator');
  });
  const b = trial(job, 'learn', equal);
  expect(b.forecast.calls).toBeGreaterThan(0);
  expect(b.forecast.changes).toHaveLength(0);
  expect(b.base).toEqual(a.base);
  expect(b.orders).toEqual(a.orders);
  expect(b.reply).toEqual(a.reply);
}, 60000);

it('limits a team to one change per 600 ticks and matches the first single override', () => {
  const alternative = (x: Features) =>
    x.plans.map((_, i) => ({ y: Array(8).fill(0), utility: i === 0 ? 1 : 0 }));
  const a = trial(job, 'learn', alternative);
  const b = trial(job, 'once', alternative);
  expect(a.forecast.changes.length).toBeGreaterThan(0);
  expect(a.forecast.changes.slice(0, 1)).toEqual(b.forecast.changes);
  expect(a.first).toEqual(b.first);
  let previous = -Infinity;
  for (const c of a.forecast.changes) {
    expect(c.tick - previous).toBeGreaterThanOrEqual(600);
    expect(c.next).toBe(c.assignments);
    expect(c.receipt).toHaveLength(16);
    previous = c.tick;
  }
}, 60000);
