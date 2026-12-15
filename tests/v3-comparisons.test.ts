import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createMission } from '@battlelab/scenario-schema';
import { createComparison, comparisons, validateScenario } from '@battlelab/scenario-schema';
import { missionLink, readLaunch, presetId } from '../apps/web/src/missionLinks.js';
import { fixtures } from '../tools/v3-lab/manifest.js';

it('uses the same cards and orders for the player and laboratory and keeps links short', async () => {
  const lab = fixtures();
  for (const [card, key] of comparisons) {
    const s = createComparison(card, key);
    s.seed = 17;
    const r = validateScenario(s);
    expect(r.errors).toEqual([]);
    const link = new URL(await missionLink('https://example.org/?private=1', r.value!));
    expect(link.hash).toBe('');
    expect(link.searchParams.get('case')).toBe(key);
    expect(link.searchParams.get('mission')).toBe(card);
    expect(link.searchParams.has('private')).toBe(false);
    expect(presetId(s)).toBe(card);
    expect(validateScenario(await readLaunch(link)).value).toEqual(r.value);
    if (card === 'grand') {
      expect(s.commanders).toEqual(lab.find((c) => c.id === 'grand-edited-contest')!.scene.commanders);
    } else {
      const scene = lab.find((c) => c.scene.id === s.id)!.scene;
      expect({ ...scene, seed: 17 }).toEqual(s);
    }
  }
  await expect(readLaunch(new URL('https://example.org/?mission=grand&case=traffic'))).rejects.toThrow();
});
it('changes only the intended drill in the paired return game', () => {
  const a = createComparison('ridge', 'stay'),
    b = createComparison('ridge', 'follow');
  expect(a.mission!.orders).toHaveLength(6);
  expect(a.mission).toEqual(b.mission);
  for (const f of b.formations) if (f.armyId === 1) f.drill = 'close';
  expect(a.formations).toEqual(b.formations);
});

it('needs successive observations of a moving flag, then goes home as the flag stops', () => {
  const play = (drill: 'close' | 'follow') => {
    const s = createMission('ridge'),
      a = s.formations[0],
      b = s.formations.find((f) => f.armyId === 1)!;
    Object.assign(a, { x: 0, z: 59, count: 12, duty: 'line' });
    Object.assign(b, { x: 0, z: -24, count: 12, duty: 'line', drill, stance: 'hold' });
    Object.assign(s.mission!, {
      x: 0,
      z: -24,
      radius: 45,
      sustain: 140,
      seconds: 180,
      stock: 0,
      orders: [
        { tick: 1, group: a.id, order: 'join' },
        { tick: 430, group: a.id, order: 'return' },
      ],
    });
    s.formations = [a, b];
    const w = new BattleSimulation(s),
      g = w.mission!.current.groups[1],
      f = w.formations[1];
    let max = -Infinity,
      marked = 0,
      signals = 0;
    for (let i = 0; i < 2000; i++) {
      w.step();
      if (w.tick === 400) {
        expect(g.contact?.seen).toBe(true);
        expect(g.stats.followed).toBe(0);
        expect(g.contact?.movingAwayUntil).toBe(0);
      }
      if ((g.contact?.movingAwayUntil ?? 0) > w.tick && g.contact?.seen) signals++;
      if (g.intent === 'contest' && g.contact?.seen) marked++;
      max = Math.max(max, f.centroidZ);
    }
    expect(g.stats.close).toBe(0);
    expect(signals).toBeGreaterThan(50);
    expect(f.centroidZ).toBeLessThan(-20);
    const digest = w.getStateDigest();
    w.seek(600);
    w.seek(2000);
    expect(w.getStateDigest()).toBe(digest);
    return { max, marked };
  };
  const still = play('close'),
    moving = play('follow');
  expect(still.max).toBeLessThan(-22);
  expect(still.marked).toBe(0);
  expect(moving.marked).toBeGreaterThan(100);
  expect(moving.max).toBeGreaterThan(22);
  expect(moving.max).toBeLessThan(38);
});
