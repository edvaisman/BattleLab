import { expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { generalView } from '../packages/simulation-core/src/v3/generalView';

function world(id: 'district' | 'ridge' | 'gate' | 'relay') {
  const s = createMission(id, { bridge: id === 'gate' });
  s.mission!.engine = 'command-v1';
  return new BattleSimulation(s, false);
}
it('gives the general the whole board without giving local groups remote observations', () => {
  const w = world('district'),
    before = w.getStateDigest();
  const a = generalView(w, 0),
    b = generalView(w, 1);
  expect(a.zones).toHaveLength(4);
  expect(a.board.streets).toHaveLength(24);
  expect(a.groups).toHaveLength(w.formations.length);
  expect(a.own).toEqual(b.other);
  expect(a.other).toEqual(b.own);
  expect(structuredClone(a)).toEqual(a);
  const home = a.groups.filter((g) => g.relation === 'own'),
    away = a.groups.filter((g) => g.relation === 'other');
  expect(home.length).toBeGreaterThan(1);
  expect(away.length).toBeGreaterThan(1);
  expect(away.map((g) => g.id)).toEqual(b.groups.filter((g) => g.relation === 'own').map((g) => g.id));
  expect(away.every((g) => !('assignment' in g) && !('goal' in g))).toBe(true);
  expect(w.mission!.current.groups.every((g) => !g.contact)).toBe(true);
  a.board.streets[0].x += 20;
  a.groups[0].x += 30;
  a.zones[0].x += 40;
  expect(w.getStateDigest()).toBe(before);
  expect(generalView(w, 0)).not.toEqual(a);
  expect(generalView(w, 1)).toEqual(b);
});
it('reads the actual clock, reserves and distant groups as the game advances', () => {
  const w = world('ridge');
  const first = generalView(w, 1);
  expect(first.groups.some((g) => g.relation === 'own' && g.heldBack)).toBe(true);
  const viewBefore = structuredClone(first);
  for (let i = 0; i < 80; i++) w.step();
  const later = generalView(w, 1);
  expect(later.remaining).toBe(first.remaining - 80);
  expect(later.groups.filter((g) => g.relation === 'other')).not.toEqual(
    first.groups.filter((g) => g.relation === 'other'),
  );
  expect(first).toEqual(viewBefore);
  expect(generalView(world('gate'), 0).board.crossings.length).toBeGreaterThan(0);
  const small = generalView(world('relay'), 1);
  expect(small.own.initial).toBe(40);
  expect(small.groups.filter((g) => g.relation === 'own').reduce((n, g) => n + g.people, 0)).toBe(40);
});
