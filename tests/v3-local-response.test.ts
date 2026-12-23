import { expect, it } from 'vitest';
import { Watch, instruction, type Instruction } from '../apps/web/src/desk/standing.js';
import { planner, receipt, sentence, suggestion } from '../apps/web/src/desk/standing-panel.js';
import type { Replay, Work } from '../apps/web/src/desk/comparison.js';
import type { Board, DirectivePlan } from '../packages/simulation-core/src/v3/chain/types.js';

const allow = { ...suggestion, fallback: 'local' } as const;
function plan(id: DirectivePlan['id'], focus: number, move = false): DirectivePlan {
  return { id, focus, score: -500, goal: id, transfers: move ? [{ unit: 3, from: 2, to: focus }] : [] };
}
function board(tick = 1020, sources = [1]) {
  const notes = sources.map((source, i) => ({
    source,
    observed: tick - i - 40,
    arrives: tick - 20,
    cause: 'pressure',
  }));
  return {
    v: { side: 0, tick, vision: 'fair-reports', dispatches: notes },
    sectors: 3,
    units: [0, 1, 2, 3].map((index) => ({
      index,
      sector: index === 3 ? 2 : index,
      available: true,
      people: 80,
      lastAssigned: 900,
    })),
  } as unknown as Board;
}
const menu = [plan('continue', -1), plan('press', 1), plan('protect', 1), plan('press', 2)];
const normal = { index: 0, logits: [8, 3, 2, 6], memory: [0.1, -0.3] };
it('requires a deliberate local instruction and never attaches it to a different mission', () => {
  expect(suggestion.fallback).toBeUndefined();
  expect(planner(suggestion, 920, 'Protect right')).not.toMatch(/name="local"\s+checked/);
  expect(planner(allow, 920, 'Protect right')).toMatch(/name="local"\s+checked/);
  expect(sentence(allow)).toContain('protect or press');
  for (const fallback of ['attack', true, 0, null])
    expect(() => instruction({ ...suggestion, fallback } as Instruction)).toThrow();
  expect(() => instruction({ ...allow, reply: 'protect' })).toThrow();
  expect(() => instruction({ ...allow, reply: 'press' })).toThrow();
  expect(instruction(allow)).toEqual(allow);
});
it('tries every matching reinforcement before choosing local action on a newer report', () => {
  const w = new Watch(allow, 920, 0, true);
  const offers = [...menu, plan('reinforce', 2, true), plan('reinforce', 2, true)];
  const v = { ...normal, logits: [...normal.logits, 0, 1] };
  const selected = w.decide(board(1020, [1, 2]), -1, offers, v);
  expect(selected.index).toBe(5);
  expect(w.receipt.order?.signal.sector).toBe(2);
  expect(w.receipt.order?.local).toBeUndefined();
  expect(w.receipt.first?.signal.sector).toBe(1);
  expect(w.receipt.order?.transfers).toEqual([{ unit: 3, from: 2, to: 2 }]);
});
it('keeps the trained ranking, state and budget when only local orders are legal', () => {
  const b = board();
  const original = structuredClone({ menu, normal, b });
  const on = new Watch(allow, 920, 0, true),
    off = new Watch(allow, 920, 0, false);
  const strict = new Watch(suggestion, 920, 0, true);
  expect(strict.decide(b, -1, menu, normal)).toBe(normal);
  expect(strict.receipt.blocked).toBe(1);
  expect(on.decide(b, 1, menu, normal)).toBe(normal);
  const v = on.decide(b, -1, menu, normal);
  expect(v.index).toBe(1);
  expect(v.logits).toBe(normal.logits);
  expect(v.memory).toBe(normal.memory);
  expect(off.decide(b, -1, menu, normal)).toBe(normal);
  expect(on.receipt).toEqual(off.receipt);
  expect(on.evidence).toEqual(off.evidence);
  expect(on.receipt.order).toMatchObject({
    tick: 1020,
    changed: true,
    local: { choice: 'press', options: ['press', 'protect'] },
    transfers: [],
  });
  expect(on.decide(board(1120), -1, [plan('reinforce', 1, true), ...menu.slice(1)], normal)).toBe(normal);
  expect(on.receipt.reviews).toBe(1);
  expect({ menu, normal, b }).toEqual(original);
  const w = new Watch(allow, 920, 0, true);
  expect(w.decide(b, -1, menu, { ...normal, logits: [8, 3, 4, 6] }).index).toBe(2);
  const tie = new Watch(allow, 920, 0, true);
  expect(tie.decide(b, -1, menu, { ...normal, logits: [8, 4, 4, 6] }).index).toBe(1);
});
it('does not use a local response to bypass a transfer restriction, stale mail or a lock', () => {
  const w = new Watch(allow, 920, 0, true);
  const cases = [board(), board(), board(), board(), board(), board()];
  cases[0].units[1].locked = true;
  cases[1].units[1].lastAssigned = 1000;
  cases[2].v.dispatches[0].arrives = 1021;
  cases[3].v.dispatches[0].observed = 910;
  cases[4].units[1].heldBack = true;
  cases[5].v.side = 1;
  for (const b of cases) expect(w.decide(b, -1, menu, normal)).toBe(normal);
  expect(w.receipt.first).toBeUndefined();
  const none = [menu[0], plan('press', 1, true), plan('protect', 2), plan('reinforce', 0, true)];
  expect(w.decide(board(), -1, none, normal)).toBe(normal);
  expect(w.receipt.blocked).toBe(1);
  expect(w.decide(board(2120), -1, menu, normal).index).toBe(1);
  expect(w.receipt.order?.tick).toBe(2120);
  const late = new Watch(allow, 920, 0, true);
  expect(late.decide(board(2220), -1, menu, normal)).toBe(normal);
  expect(late.receipt.order).toBeUndefined();
});
it('limits the response to the requested command and is honest when the AI already agrees', () => {
  const w = new Watch({ ...allow, sector: 1 }, 920, 0, true),
    already = { ...normal, index: 2, logits: [0, 1, 4, 3] };
  expect(w.decide(board(1020, [2]), -1, menu, already)).toBe(already);
  expect(w.receipt.first).toBeUndefined();
  expect(w.decide(board(1120), -1, menu, already)).toBe(already);
  expect(w.receipt.order?.changed).toBe(false);
  const movie = { groups: [{ name: 'Left' }, { name: 'Center' }] } as unknown as Replay;
  const view = receipt({ ...w.receipt, assigned: [], without: [], execution: [], ordinary: [] }, movie);
  expect(view.titleLine).toBe('Already in the plan');
  expect(view.lines.join(' ')).toContain('same assignments');
});
it('describes the actual local response, who got new work and who lost an assignment', () => {
  const w = new Watch(allow, 920, 0, true);
  w.decide(board(), -1, menu, normal);
  const movie = { groups: [{ name: 'Spears' }, { name: 'Archers' }] } as unknown as Replay;
  const order: Work = { unit: 1, task: 'wing', slot: 1, partner: -1, x: 20, z: 2 };
  const view = receipt(
    { ...w.receipt, assigned: [order], without: [{ ...order, unit: 0 }], execution: [], ordinary: [] },
    movie,
  );
  expect(view.titleLine.toLowerCase()).toContain('press');
  expect(view.lines.join(' ')).toMatch(/No transfer.*New or changed.*Archers.*no new.*Spears/);
});
