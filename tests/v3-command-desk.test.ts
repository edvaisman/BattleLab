import { describe, expect, it } from 'vitest';
import {
  fields,
  rivals,
  first,
  fromLink,
  valid,
  time,
  exact,
  url,
  type Setup,
} from '../apps/web/src/desk/rules.js';
import { Exercise, field, type State } from '../apps/web/src/desk/engine.js';
import { FIELD_RULES } from '@battlelab/scenario-schema';

function checkLive(s: State) {
  const { view, plan } = s.live!;
  const own = view.units.map((u) => u.unit);
  expect(own).toEqual(Array.from({ length: 10 }, (_, i) => 10 * s.setup.side + i));
  const roster = [...plan.reserves, ...plan.unavailable, ...plan.commanders.flatMap((c) => c.members)].sort(
    (a, b) => a - b,
  );
  expect(roster).toEqual(own);
  expect(view.side).toBe(s.setup.side);
  for (const d of [...view.messages, ...(view.contact ? [view.contact] : [])]) {
    expect(own).toContain(d.source);
    expect(d.received).toBeLessThanOrEqual(view.tick);
    expect(d.observed).toBeLessThanOrEqual(d.received);
  }
  if (view.contact) expect(view.tick - view.contact.observed).toBeLessThan(120);
  expect(s).not.toHaveProperty('movie');
  expect(s).not.toHaveProperty('comparison');
  expect(JSON.stringify(s)).not.toMatch(
    /"memory"|"vision"|"previous"|"bodies"|"recipients"|"logits"|"enemyUnits"|"snapshot"|"frames"|"samples"|"rng"|"nextReport"/,
  );
  for (const c of plan.commanders) {
    expect(c.options[c.index]).toBeDefined();
    expect(c.options[c.normal]).toBeDefined();
    for (const option of c.options)
      for (const task of option.orders) {
        expect(c.members).toContain(task.unit);
        if (task.partner !== -1) expect(c.members).toContain(task.partner);
        expect(view.units.find((u) => u.unit === task.unit)).toMatchObject({ ready: true, locked: false });
      }
  }
}
describe('One review in the command hierarchy', () => {
  it('shares setup only, validates inputs and preserves real game options', () => {
    expect(fromLink('')).toEqual(first);
    for (const rival of Object.keys(rivals) as Setup['rival'][]) {
      const setup = { ...first, side: 1 as const, rival, seed: 2147483647 };
      const copy = fromLink(new URL(url(setup), 'https://example.org').search);
      expect(copy).toEqual(setup);
      expect(field(copy).mission).toMatchObject({
        generals: [rival, 'neural-v2'],
        commandRules: FIELD_RULES,
        engine: 'command-v1',
        scoring: 'cumulative',
      });
      expect(field(copy).seed).toBe(copy.seed);
    }
    expect([time(920), exact(877), exact(920)]).toEqual(['0:46', '0:43.85', '0:46']);
    for (const bad of [
      { side: 2 },
      { seed: 0.1 },
      { seed: -4 },
      { seed: 2147483648 },
      { rival: 'constructor' },
      { field: '__proto__' },
      { start: 921 },
    ]) {
      expect(() => valid({ ...first, ...bad } as Setup)).toThrow();
    }
    const good = url(first).split('?')[1];
    for (const bad of [
      good + '&side=1',
      good.replace('side=0', 'side='),
      good.replace('side=0', 'other=0'),
      good.replace('seed=19000000', 'seed=1e7'),
    ]) {
      expect(() => fromLink(bad)).toThrow();
    }
  });
  for (const [i, name] of Object.keys(fields).entries())
    it(
      'has a private, complete opening menu on ' + name,
      () => {
        const desk = new Exercise({
          ...first,
          field: name as Setup['field'],
          side: i % 2 ? 1 : 0,
          rival: i % 2 ? 'neural-v2' : 'daring-v1',
          start: 20,
        });
        const start = structuredClone(desk.state());
        checkLive(start);
        expect(start.live!.view.contact).toBeNull();
        const { army } = start.live!.plan;
        const changed = desk.choose(0, -1, (army.normal + 1) % army.options.length);
        checkLive(changed);
        expect(changed.live!.view).toEqual(start.live!.view);
        const restore = desk.reset(changed.version);
        expect(restore.live).toEqual(start.live);
        expect(() => desk.issue(0, 100)).toThrow();
        expect(() => desk.choose(restore.version, -2, 0)).toThrow();
        expect(() => desk.choose(restore.version, 3, 0)).toThrow();
        expect(() => desk.choose(restore.version, 0, -1)).toThrow();
        expect(() => desk.choose(restore.version, -1, army.options.length)).toThrow();
        expect(() => desk.undo(restore.version)).toThrow();
      },
      60_000,
    );
  it('rebuilds commanders after a transfer and restores every choice at the exact boundary', () => {
    const desk = new Exercise({ ...first, start: 20 });
    const start = desk.state();
    const { army } = start.live!.plan;
    const index = army.options.findIndex((a) => a.moves.length > 0);
    expect(index).toBeGreaterThanOrEqual(0);
    const draft = desk.choose(start.version, -1, index);
    const altered = draft.live!.plan.commanders.find((c) => c.options.length > 1)!;
    expect(altered).toBeDefined();
    const override = desk.choose(draft.version, altered.slot, (altered.normal + 1) % altered.options.length);
    checkLive(override);
    const swap = desk.choose(override.version, -1, index === 0 ? 1 : 0);
    expect(swap.live!.plan.commanders.every((c) => c.index === c.normal)).toBe(true);
    const redo = desk.choose(swap.version, -1, index);
    const sent = desk.issue(redo.version, 100);
    checkLive(sent);
    const work = sent.last!.moves;
    for (const m of army.options[index].moves) expect(work.find((f) => f.unit === m.unit)?.slot).toBe(m.to);
    expect(new Set(work.map((f) => f.unit)).size).toBe(work.length);
    expect(sent.last!.end).toBe(sent.live!.view.tick - 1);
    expect(sent.last!.reviews[0].tick).toBe(draft.live!.view.tick);
    const back = desk.undo(sent.version);
    expect(back.live).toEqual(draft.live);
    expect(back.last).toBeUndefined();
    const again = desk.issue(back.version, 100);
    expect(again.last).toEqual(sent.last);
    expect(again.live).toEqual(sent.live);
  }, 90_000);
});
