import { expect, it } from 'vitest';
import type { Council } from '../packages/simulation-core/src/v3/chain/review.js';
import type { CommandState } from '../packages/simulation-core/src/v3/chain/types.js';
import type { Standing } from '../apps/web/src/desk/standing.js';
import type { Replay } from '../apps/web/src/desk/comparison.js';
import { Watch } from '../apps/web/src/desk/standing.js';
import { suggestion } from '../apps/web/src/desk/standing-panel.js';
import { ReceivingVote, chooseFrom } from '../apps/web/src/desk/receiver.js';
import { commanderLab, commandNotes, commandReport } from '../apps/web/src/desk/receiver-panel.js';
const normal = { index: 1, logits: [-1, 1], memory: [0.1, 0.2] };
const transfer = { unit: 1, from: 1, to: 0 };
const context = {
  tick: 1020,
  signal: { cause: 'pressure' as const, source: 3, sector: 0, observed: 970, received: 990 },
  original: { id: 'protect', focus: 1 },
  changed: true,
  transfers: [transfer],
};
const team = (push: boolean) =>
  ({
    memory: [0.9],
    directive: 'reinforce',
    focus: 0,
    transfers: [transfer],
    unavailable: [],
    reserves: [],
    commanders: [
      {
        slot: 0,
        members: [0, 1, 3],
        duty: 'reinforce',
        memory: [0.1, 0.2],
        choices: 2,
        tactic: push ? 'deploy' : 'near',
      },
      { slot: 1, members: [4], duty: 'continue', memory: [0.2], choices: 1, tactic: 'continue' },
    ],
  }) as unknown as CommandState;
const evidence = () =>
  [
    { v: { tick: 1020, side: 0 } },
    0,
    'reinforce',
    [],
    ['deploy', 'near'].map((id, i) => ({
      id,
      orders: [{ groupIndex: 1, x: 10 + i, z: 2, method: i ? 'brace' : 'push', task: 'secure', partner: -1 }],
    })),
    [0.2],
  ] as unknown as Parameters<Council['pick']>;
function original() {
  const w = new Watch(suggestion, 920, 0, true);
  w.receipt.order = structuredClone(context);
  const a = new ReceivingVote();
  expect(a.decide(evidence(), normal, w)).toBe(normal);
  a.confirm(team(false), w);
  const s = { ...w.receipt, assigned: a.menu!.options[1].orders, without: [], execution: [], ordinary: [] };
  const source = a.validate(s)!;
  return { w, a, source, s };
}
it('exposes only legal alternatives and no council, memory or score', () => {
  const { source, a } = original();
  expect(source.options.map((m) => m.id)).toEqual(['deploy', 'near']);
  expect(JSON.stringify(source)).not.toMatch(/logits|memory|inputs|score|prior/);
  expect(chooseFrom(source, 0).id).toBe('deploy');
  for (const n of [source.normal, -1, 1.1, Infinity, NaN, 2])
    expect(() => new ReceivingVote({ source: a, index: n })).toThrow();
  source.options[0].orders.length = 0;
  expect(a.menu!.options[0].orders).toHaveLength(1);
});
it('holds the message, normal recurrent update and sibling commander fixed', () => {
  const { a, w, s } = original();
  const t = new ReceivingVote({ source: a, index: 0 });
  const picks = new Map([[-1, 2]]);
  t.plan(picks, w);
  expect([...picks]).toEqual([
    [-1, 2],
    [0, 0],
  ]);
  const args = evidence();
  const before = structuredClone(args);
  const v = t.decide(args, normal, w);
  expect(v).toEqual({ ...normal, index: 0 });
  expect(args).toEqual(before);
  expect(() => t.decide(args, normal, w)).toThrow();
  t.confirm(team(true), w);
  const test = { ...s, assigned: t.menu!.options[0].orders, without: s.assigned };
  expect(t.validate(test)?.selected).toBe(0);
  const other = { ...test.assigned[0], unit: 4, slot: 1 };
  expect(() => t.validate({ ...test, assigned: [...test.assigned, other] })).toThrow();
  expect(() => t.validate({ ...test, assigned: [] })).toThrow();
});
it('rejects changed inputs, votes and assignments outside the actual transfer', () => {
  const { a, w } = original();
  for (const change of ['memory', 'menu']) {
    const v = new ReceivingVote({ source: a, index: 0 });
    const args = evidence();
    if (change === 'memory') args[5] = [0.07];
    else args[4].reverse();
    expect(() => v.decide(args, normal, w)).toThrow();
  }
  const t = new ReceivingVote({ source: a, index: 0 });
  expect(() => t.decide(evidence(), { ...normal, logits: [-0.9, 1] }, w)).toThrow();
  const y = new ReceivingVote({ source: a, index: 0 });
  y.decide(evidence(), normal, w);
  const sibling = team(true);
  sibling.commanders[1].memory = [0];
  expect(() => y.confirm(sibling, w)).toThrow();
  const shifted = team(true);
  shifted.transfers = [{ unit: 3, from: 1, to: 0 }];
  expect(() => y.confirm(shifted, w)).toThrow();
  const n = new ReceivingVote({ source: a, index: 0 });
  const wrong = evidence();
  wrong[1] = 1;
  expect(n.decide(wrong, normal, w)).toBe(normal);
  expect(n.menu).toBeUndefined();
});
it('offers nothing for an unavailable transfer or a forced tactic', () => {
  const w = new Watch(suggestion, 920, 0, true),
    a = new ReceivingVote();
  expect(a.decide(evidence(), normal, w)).toBe(normal);
  w.receipt.order = { ...context, transfers: [] };
  expect(a.decide(evidence(), normal, w)).toBe(normal);
  w.receipt.order = context;
  const only = team(false);
  only.commanders[0].choices = 1;
  a.confirm(only, w);
  expect(a.menu).toBeUndefined();
  expect(() => new ReceivingVote({ source: a, index: 0 })).toThrow();
});
it('compares distances to the same original post and escapes formation names', () => {
  const { source, s } = original();
  const m = {
    groups: [{}, { name: 'Spears <test>' }],
    frames: [{ tick: 1020, bodies: new Float32Array(6) }],
    result: { losses: 26 },
  } as unknown as Replay;
  const move = { unit: 1, name: 'Spears <test>', method: 'push', startDistance: 10, destX: 2, destZ: 3 };
  const order = {
    ...s,
    execution: [move],
    ordinary: [{ ...move, method: 'brace', startDistance: 30, destX: 22 }],
  } as unknown as Standing;
  const x = commanderLab(source, m, { ...order, execution: order.ordinary });
  expect(x).toContain('30.0 m to the original post');
  expect(x).toContain('try-deploy');
  expect(x).toContain('Spears &lt;test&gt;');
  expect(x).not.toContain('try-near');
  const notes = commandNotes({ ...source, selected: 0 }, order, m, m, [
    { unit: 1, ticks: 100, now: { originalPost: 25 }, then: { nearest: 28 } },
  ] as Parameters<typeof commandNotes>[4]);
  expect(notes.join(' ')).toMatch(/The post moved 20\.0 m.*25\.0 m in the test and 28\.0 m/);
  expect(notes.join(' ')).toContain('already within 12 m');
  expect(commandReport(notes)).not.toContain('Spears <test>');
  const later = { ...order, execution: [{ ...order.execution[0], startDistance: 14, arrived: 1050 }] };
  expect(commandNotes({ ...source, selected: 0 }, later, m, m).join(' ')).toContain('at 0:52.50');
  expect(commandNotes({ ...source, selected: 0 }, later, m, m).join(' ')).not.toMatch(/already within/);
});
