import { expect, describe, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation, LifecycleState, withLifecycle, unpackLifecycle } from '@battlelab/simulation-core';
import { canPlay } from '../packages/simulation-core/src/v3/markers.js';
import { shareTokens, updateCrews } from '../packages/simulation-core/src/v3/platforms.js';
import { checkpoint } from '../apps/web/src/recovery.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

const village = () => createMission('district', { district: 'village' });
describe('crew and people ledger', () => {
  it('does not confine a whole group to the relay and enforces the shared cooldown even after a handover', () => {
    const w = new BattleSimulation(village()),
      s = w.mission!.current,
      g = s.groups[0],
      c = g.crews[0];
    g.intent = 'rotate';
    g.contact = { group: 4, tick: 5, x: 0, z: 0, seen: true, signal: false };
    c.ready = 20;
    expect(canPlay(g, 0, 3, 0, 6)).toBe(true);
    expect(canPlay(g, 1, 3, 0, 6)).toBe(false);
    expect(canPlay(g, 6, 3, 0, 6)).toBe(true);
    expect(canPlay(g, 5, 3, 0, 6)).toBe(false);
    c.availableAt = 12;
    c.operator = 1;
    expect(canPlay(g, 1, 3, 0, 11)).toBe(false);
    expect(canPlay(g, 1, 3, 0, 12)).toBe(true);
    expect(canPlay(g, 0, 3, 0, 12)).toBe(false);
  });
  it('moves the actual member in a seat, restores it, then unloads exactly once at a stop', () => {
    const w = new BattleSimulation(village());
    const rules = w.mission!,
      f = w.formations[0],
      c = rules.current.groups[0].crews[0];
    const first = c.z;
    for (let i = 0; i < 48; i++) w.step();
    expect(c.passenger).toBe(c.first + 3);
    expect(Math.abs(first - c.z)).toBeGreaterThan(1);
    expect(w.grid.agentCell[c.passenger]).toBe(-1);
    expect(w.kinematicsA[c.passenger * 4]).toBeCloseTo(c.x, 4);
    expect(w.kinematicsA[c.passenger * 4 + 1]).toBeCloseTo(c.z, 4);
    expect(f.aliveCount).toBe(16);
    const before = checkpoint(w);
    const v = new BattleSimulation(before.scenario);
    v.resumeMission(before.snapshot);
    expect(v.mission!.carried).toEqual(rules.carried);
    const b = new MissionView(v);
    expect(b.transports.count).toBe(3 * 8 + 2 * v.mission!.carried.reduce((n, x) => n + x, 0));
    b.dispose();
    for (const sim of [w, v]) {
      const m = sim.mission!,
        g = m.current.groups[0],
        c = g.crews[0];
      expect(m.queue(sim, 0, 'hold')).toBe(true);
      sim.step();
      expect(c.passenger).toBe(-1);
      expect(m.carried[c.first + 3]).toBe(0);
      sim.step();
      expect(sim.grid.agentCell[c.first + 3]).toBeGreaterThanOrEqual(0);
      expect([g.stats.loaded, g.stats.unloaded]).toEqual([1, 1]);
    }
    expect(v.getStateDigest()).toBe(w.getStateDigest());
  });
  it('keeps the piece and independent operator when both drivers leave, then parks on loss of staff', () => {
    const w = new BattleSimulation(village()),
      r = w.mission!,
      s = r.current,
      f = w.formations[0],
      g = s.groups[0],
      c = g.crews[0];
    const markOut = (i: number) => {
      w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.WITHDRAWN);
    };
    const pos = [c.x, c.z];
    markOut(c.first + 1);
    markOut(c.first + 2);
    for (let i = 0; i < 20; i++) updateCrews(w, s, f, r.carried);
    expect([c.x, c.z]).toEqual(pos);
    expect([c.active, c.operator, c.stopped, c.ready]).toEqual([2, 0, true, 20]);
    g.contact = { group: 4, tick: 5, x: 0, z: 0, seen: true, signal: false };
    g.intent = 'rotate';
    expect(canPlay(g, 0, 1, 0, 6)).toBe(true);
    w.ammo[c.first] = 0;
    updateCrews(w, s, f, r.carried);
    expect([c.operator, g.stats.replacements]).toEqual([3, 1]);
    markOut(c.first + 3);
    updateCrews(w, s, f, r.carried);
    updateCrews(w, s, f, r.carried);
    expect([c.active, c.operator, c.ready, g.stats.abandoned]).toEqual([1, -1, 0, 1]);
    expect(g.crews).toHaveLength(1);
    expect(canPlay(g, 0, 1, 0, 6)).toBe(false);
  });
  it('makes an explicit bounded transfer only with stock, a local released friendly donor and demand', () => {
    const scene = village();
    scene.formations[0].duty = 'relief';
    const w = new BattleSimulation(scene),
      r = w.mission!,
      s = r.current,
      f = w.formations[0],
      i = f.startAgentIdx,
      j = w.formations[1].startAgentIdx,
      k = w.formations[3].startAgentIdx;
    const move = (n: number) => {
      w.kinematicsA[n * 4] = w.kinematicsA[i * 4] + 1;
      w.kinematicsA[n * 4 + 1] = w.kinematicsA[i * 4 + 1];
    };
    const give = () => {
      w.grid.rebuild(w.kinematicsA, w.identityPacked, w.agentCount);
      shareTokens(w, s, f, r.carried);
    };
    const donor = s.groups[0],
      receiver = s.groups[1],
      total = () => w.ammo.reduce((sum, n) => sum + n, 0);
    w.ammo[j] = w.ammo[k] = 0;
    receiver.tokens -= receiver.profile.stock;
    const before = total();
    move(k);
    give();
    donor.released = true;
    give();
    expect(donor.stats.donated).toBe(0);
    move(j);
    give();
    expect([w.ammo[j], w.ammo[k], donor.stats.donated, receiver.stats.received]).toEqual([2, 0, 2, 2]);
    expect(total()).toBe(before);
    expect(s.entries.at(-1)?.kind).toBe('transfer');
    expect(unpackLifecycle(w.identityPacked[j])).toBe(LifecycleState.ALIVE);
    w.tick++;
    give();
    expect(w.ammo[j]).toBe(2);
    w.tick = 20;
    w.ammo.fill(2, 0, f.initialCount);
    give();
    expect(w.ammo[j]).toBe(2);
  });
});
