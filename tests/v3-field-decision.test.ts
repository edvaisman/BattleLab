import { expect, it } from 'vitest';
import { FIELD_RULES, profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { scripted, type Council } from '../packages/simulation-core/src/v3/chain/review.js';
import { brief } from '../tools/field-lessons/decision/brief.js';
import { dispatch } from '../tools/field-lessons/evidence.js';

function opening() {
  const game = profileGame('v3_contested_ridge', 51300001)!;
  game.mission!.commandRules = FIELD_RULES;
  game.mission!.generals = ['balanced-v1', 'daring-v1'];
  type Request = Parameters<Council['pick']>;
  const requests: Request[] = [];
  const council: Council = {
    fingerprint: scripted.fingerprint,
    pick(...args) {
      if (args[0].v.side === 1) requests.push(structuredClone(args));
      return scripted.pick(...args);
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, council);
  while (w.tick < 20) w.step();
  return { requests, w };
}

it('a challenge briefing exposes the same side and offered choices at each level without opponents or future orders', () => {
  const { requests, w } = opening();
  expect(requests.length).toBeGreaterThan(1);
  for (const args of requests) {
    const r = brief(args);
    expect(r.side).toBe(1);
    expect(r.report).toBeNull();
    expect(r.present).toBe(1500);
    expect(r.friendly.length).toBe(10);
    expect(r.friendly.every((g) => w.formations[g.index].armyId === 1)).toBe(true);
    expect(r.command.every((j) => r.friendly.some((g) => g.index === j))).toBe(true);
    expect(r.menu.map(([act]) => act)).toEqual(args[4].map((p) => p.id));
    expect(Object.keys(r).sort()).toEqual(
      'command duty friendly inside menu minimum other own present report side slot target tick zones'.split(
        ' ',
      ),
    );
  }
  const review = dispatch(w, 1);
  expect(review.work.length).toBeGreaterThan(0);
  expect(review.work.every((g) => review.members.some((group) => group.includes(g.j)))).toBe(true);
});

it('exposes only the position from a matching unexpired sighting', () => {
  const req = opening().requests[0],
    b = req[0],
    source = b.units[0].index;
  const report = {
    ...b.v.groups[0],
    id: 'report-' + source + '-1',
    x: 123,
    z: 456,
    relation: 'other' as const,
  };
  b.v.groups = [...b.v.groups, report];
  expect(() => brief(req)).toThrow();
  b.v.tick = 120;
  const good = { observed: 1, received: 20, source, engaged: false };
  b.contact = Object.assign({ ...good }, { unseen: 'must not leak' });
  expect(brief(req).report).toEqual({ ...good, x: 123, z: 456 });
  b.v.tick++;
  expect(() => brief(req)).toThrow();
  b.v.tick--;
  for (const bad of [{ source: 0 }, { received: 121 }, { observed: 2 }, { received: 0 }]) {
    b.contact = { ...good, ...bad };
    expect(() => brief(req)).toThrow();
  }
  b.contact = good;
  b.v.groups = [...b.v.groups, report];
  expect(() => brief(req)).toThrow();
});
