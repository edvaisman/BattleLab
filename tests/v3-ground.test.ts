import { describe, it, expect } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { heading, distance2, sine, cosine } from '../packages/simulation-core/src/v3/numeric.js';
describe('assigned ground and clearance', () => {
  it('allocates mirror wings from friendly positions only, retaining assigned holds and rosters', () => {
    const s = createMission('grand');
    const w = new BattleSimulation(s, false);
    const teams = w.mission!.current.groups;
    let pairs = 0;
    const targets = new Set<string>();
    for (const f of w.formations) {
      const g = teams[f.index];
      targets.add(f.armyId + '/' + g.goalX + '/' + g.goalZ);
      const mate = w.formations.find(
        (h) =>
          h.armyId === f.armyId &&
          h !== f &&
          Math.abs(teams[h.index].homeX + g.homeX) < 0.001 &&
          Math.abs(teams[h.index].homeZ - g.homeZ) < 0.001 &&
          h.width === f.width,
      );
      if (!mate) continue;
      pairs++;
      expect(g.goalX).toBeCloseTo(-teams[mate.index].goalX, 8);
      expect(g.goalZ).toBeCloseTo(teams[mate.index].goalZ, 8);
      expect(w.terrain.insideFort(g.goalX, g.goalZ)).toBe(true);
    }
    expect(targets.size).toBe(w.formations.length);
    expect(pairs).toBe(20);
    expect([teams[11].goalX, teams[11].goalZ]).toEqual([teams[11].homeX, teams[11].homeZ]);
    const other = structuredClone(s);
    other.formations = other.formations.filter((f) => f.armyId === 0 || f.id === s.formations[11].id);
    const reduced = new BattleSimulation(other, false);
    expect(reduced.mission!.current.groups.slice(0, 11)).toEqual(teams.slice(0, 11));
  });
  it('keeps each queue acyclic and releases the next group when the leader is given a hold', () => {
    const w = new BattleSimulation(createMission('grand'));
    for (let i = 0; i < 12; i++) w.step(); // Await the first staggered review of every group.
    const s = w.mission!.current;
    const path = (i: number) => {
      const chain = new Set<number>();
      while (i !== -1) {
        if (chain.has(i)) throw Error('cyclic delay');
        chain.add(i);
        const next = s.groups[i].preceding;
        if (next !== -1) expect(w.formations[next].armyId).toBe(w.formations[i].armyId);
        i = next;
      }
      return [...chain];
    };
    const chain = w.formations.map((f) => path(f.index)).sort((a, b) => b.length - a.length)[0];
    expect(chain.length).toBeGreaterThanOrEqual(4);
    const leader = chain.at(-1)!,
      next = chain.at(-2)!;
    expect(w.mission!.queue(w, leader, 'hold')).toBe(true);
    for (let i = 0; i < 6; i++) w.step();
    expect(s.groups[leader].lock).toBe('hold');
    expect(s.groups[next].preceding).toBe(-1);
    expect(w.formations[next].movement.speed).toBeGreaterThan(0);
    const d = w.getStateDigest();
    w.seek(12);
    w.seek(18);
    expect(w.getStateDigest()).toBe(d);
  }, 15000);
  it('preserves cardinal headings and bounds quantization on the actual coordinate range', () => {
    expect(heading(0, -1)).toBe(Math.PI);
    expect(heading(-1, 0)).toBe(-Math.PI / 2);
    for (let n = -90; n <= 90; n++) {
      const x = n / 7,
        z = 901 - Math.abs(n) * 16;
      const a = heading(x, z);
      expect(Math.abs(a - Math.atan2(x, z))).toBeLessThan(1.5e-9);
      expect(Math.abs(sine(a) - x / distance2(x, z))).toBeLessThan(4e-8);
      expect(Math.abs(cosine(a) - z / distance2(x, z))).toBeLessThan(4e-8);
    }
  });
});
