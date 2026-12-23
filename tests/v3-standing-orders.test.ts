import { describe, it, expect } from 'vitest';
import { instruction, reports, Watch, type Instruction } from '../apps/web/src/desk/standing.js';
import { sentence, suggestion, preview } from '../apps/web/src/desk/standing-panel.js';
import type { Board, DirectivePlan } from '../packages/simulation-core/src/v3/chain/types.js';
import { MAX_DISPATCH_AGE } from '../packages/simulation-core/src/v3/fieldState.js';

const start = 920;
const message = (source = 1, observed = 980, arrives = 1000, cause = 'pressure') => ({
  source,
  observed,
  arrives,
  cause,
});
function board(tick = 1020) {
  return {
    v: { side: 0, tick, vision: 'fair-reports', groups: [], dispatches: [message()] },
    sectors: 3,
    units: [0, 1, 2].map((index) => ({
      index,
      sector: index,
      available: true,
      lastAssigned: 50,
      people: 15,
    })),
  } as unknown as Board;
}
const protect = { id: 'protect', focus: 0, goal: 'Hold', score: 1, transfers: [] } as DirectivePlan;
const reinforce = {
  id: 'reinforce',
  focus: 1,
  goal: 'Assist',
  score: 0,
  transfers: [{ unit: 2, from: 2, to: 1 }],
} as DirectivePlan;
const menu = [protect, reinforce];
const vote = { index: 0, logits: [3, 1], memory: [-0.13, 0.7] };
describe('One instruction to the General', () => {
  it('limits time, commands, reports and choices to the displayed menu', () => {
    expect(instruction({ ...suggestion, force: true } as Instruction)).toEqual(suggestion);
    for (const wrong of [
      { seconds: 0 },
      { seconds: 900 },
      { reply: 'capture' },
      { trigger: 'hidden' },
      { sector: 3 },
      { sector: '2' },
      { sector: NaN },
    ])
      expect(() => instruction({ ...suggestion, ...wrong } as Instruction)).toThrow();
    expect(sentence(suggestion)).toBe('If any command reports pressure, reinforce it.');
    expect(preview({ ...suggestion, seconds: 30 }, start)).toContain('1:16');
  });
  it('ignores earlier, in-flight, foreign or superseded dispatches', () => {
    const b = board();
    expect(reports(b, start, suggestion)[0]).toMatchObject({
      source: 1,
      observed: 980,
      received: 1000,
      sector: 1,
    });
    expect(reports(b, start, { ...suggestion, sector: 2 })).toHaveLength(0);
    expect(reports(b, start, { ...suggestion, trigger: 'losses' })).toHaveLength(0);
    const messages = [
      message(1, 920, 1000),
      message(1, 975, 1021),
      message(11),
      message(1, 970, 963),
      message(2, 960, 987, 'empty'),
    ];
    b.v.dispatches = messages as typeof b.v.dispatches;
    expect(reports(b, start, suggestion)).toHaveLength(0);
    for (const property of [
      { locked: true },
      { lastAssigned: 981 },
      { heldBack: true },
      { people: 0 },
      { available: false },
      { retreating: true },
    ]) {
      const copy = board();
      Object.assign(copy.units[1], property);
      expect(reports(copy, start, suggestion)).toHaveLength(0);
    }
    const old = board(980 + MAX_DISPATCH_AGE);
    expect(reports(old, start, suggestion)).toHaveLength(1);
    old.v.tick++;
    expect(reports(old, start, suggestion)).toHaveLength(0);
  });
  it('requires the exact detached sighting and excludes age 120', () => {
    const b = board(1099);
    const rule = { ...suggestion, trigger: 'sighting' } as const;
    b.contact = { observed: 980, received: 1000, source: 1, engaged: true };
    expect(reports(b, start, rule)).toHaveLength(0);
    b.v.groups = [{ relation: 'other', id: 'report-1-979' }] as Board['v']['groups'];
    expect(reports(b, start, rule)).toHaveLength(0);
    b.v.groups[0].id = 'report-1-980';
    expect(reports(b, start, rule)).toHaveLength(1);
    b.v.tick++;
    expect(reports(b, start, rule)).toHaveLength(0);
  });
  it('never interrupts a subordinate, a rival, the player or a late turn', () => {
    const w = new Watch(suggestion, start, 0, true);
    for (const [b, slot] of [
      [board(), 1],
      [board(start), -1],
      [board(2220), -1],
    ] as const)
      expect(w.decide(b, slot, menu, vote)).toBe(vote);
    const rival = new Watch(suggestion, start, 1, true);
    expect(rival.decide(board(), -1, menu, vote)).toBe(vote);
    expect(w.receipt.reviews + rival.receipt.reviews).toBe(0);
  });
  it('waits for an available transfer, preserves learned memory, fires only once and stays observational in the control', () => {
    const w = new Watch(suggestion, start, 0, true),
      control = new Watch(suggestion, start, 0, false);
    for (const watch of [w, control]) {
      expect(watch.decide(board(), -1, [protect, { ...reinforce, focus: 0 }], vote)).toBe(vote);
      expect(watch.receipt.blocked).toBe(1);
      expect(watch.receipt.order).toBeUndefined();
      const b = board(1120);
      Object.assign(b.v.dispatches[0], message(1, 1100, 1120));
      const before = structuredClone({ b, vote, menu });
      const picked = watch.decide(b, -1, menu, vote);
      expect(picked.index).toBe(watch === w ? 1 : 0);
      expect(picked.memory).toBe(vote.memory);
      expect(picked.logits).toBe(vote.logits);
      expect(watch.decide(board(1220), -1, menu, vote)).toBe(vote);
      expect({ b, vote, menu }).toEqual(before);
      expect(watch.receipt.order).toMatchObject({
        tick: 1120,
        changed: true,
        transfers: reinforce.transfers,
      });
    }
    expect(w.receipt).toEqual(control.receipt);
    expect(w.evidence).toEqual(control.evidence);
  });
  it('allows the final review, logs agreement and ranks multiple offers without taking another turn', () => {
    const b = board(2120);
    b.v.dispatches = [
      message(1, 2100, 2120),
      message(2, 2101, 2119),
      message(0, 2080, 2100, 'losses'),
    ] as typeof b.v.dispatches;
    expect(reports(b, start, { ...suggestion, trigger: 'either' }).map((x) => x.sector)).toEqual([2, 1, 0]);
    const same = new Watch(suggestion, start, 0, true);
    const already = { index: 1, logits: [1, 2] };
    expect(same.decide(b, -1, menu, already)).toBe(already);
    expect(same.receipt.order?.changed).toBe(false);
    const choose = new Watch(suggestion, start, 0, true);
    expect(
      choose.decide(b, -1, [...menu, { ...reinforce, goal: 'Other transfer' }], {
        index: 0,
        logits: [5, 1, 2],
      }).index,
    ).toBe(2);
  });
});
