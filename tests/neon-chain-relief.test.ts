import { afterEach, describe, expect, it } from 'vitest';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  refreshLinks,
  setReliefCandidate,
} from '../packages/simulation-core/src/v3/chain/coordination.js';

interface TracePair {
  old: number;
  relief: number;
  start: number;
  startDist: number;
  near: number;
  first?: number;
  end?: number;
  reliefMovedM: number;
  oldEnergyStart: number;
  oldEnergyPeakAfter: number | null;
  oldEnergyEnd: number;
  oldStressStart: number;
  oldStressEnd: number;
  incumbentCoveredTicks: number;
  lossOfContactTicks: number;
}

async function traceRelief(scenarioId: 'v3_contested_ridge' | 'v3_mixed_crossing', seed: number, swap: boolean, candidate: boolean) {
  setReliefCandidate(candidate);
  const board = profileGame(scenarioId, seed)!;
  if (swap) board.mission!.generals!.reverse();
  const w = new BattleSimulation(board, false);
  const s = w.mission!.current;
  const active = new Map<number, TracePair & { rx0: number; rz0: number }>();
  const finished: TracePair[] = [];

  while (w.winnerArmyId < 0 && w.tick < board.mission!.seconds * 20) {
    w.step();
    if (w.tick % 400 === 0) await new Promise((r) => setImmediate(r));
    for (const f of w.formations) {
      const i = f.index,
        g = s.groups[i],
        v = g.field!,
        o = v.order;
      const earlier = active.get(i);
      if (earlier && (o.tick !== earlier.start || o.task !== 'rally' || o.partner !== earlier.relief)) {
        earlier.end = w.tick;
        earlier.oldEnergyEnd = f.avgStamina;
        earlier.oldStressEnd = v.stress;
        const { rx0, rz0, ...clean } = earlier;
        finished.push(clean);
        active.delete(i);
      }
      if (o.task !== 'rally' || !o.issuer || o.partner < 0) continue;
      const j = o.partner,
        p = w.formations[j];
      const d = Math.hypot(p.centroidX - f.centroidX, p.centroidZ - f.centroidZ);
      if (!active.has(i)) {
        active.set(i, {
          old: i,
          relief: j,
          start: o.tick,
          startDist: d,
          near: d,
          reliefMovedM: 0,
          oldEnergyStart: f.avgStamina,
          oldEnergyPeakAfter: null,
          oldEnergyEnd: f.avgStamina,
          oldStressStart: v.stress,
          oldStressEnd: v.stress,
          incumbentCoveredTicks: 0,
          lossOfContactTicks: 0,
          rx0: p.centroidX,
          rz0: p.centroidZ,
        });
      }
      const rec = active.get(i)!;
      rec.near = Math.min(rec.near, d);
      rec.reliefMovedM = Math.max(rec.reliefMovedM, Math.hypot(p.centroidX - rec.rx0, p.centroidZ - rec.rz0));
      if (!v.handedOver) {
        if (v.inside > 0 || g.intent === 'guard' || g.intent === 'hold' || g.intent === 'contest') {
          rec.incumbentCoveredTicks++;
        } else {
          rec.lossOfContactTicks++;
        }
      } else {
        if (rec.first === undefined) rec.first = w.tick;
        rec.oldEnergyPeakAfter = Math.max(rec.oldEnergyPeakAfter ?? 0, f.avgStamina);
      }
    }
  }
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    score: [...s.score.controlTicks!],
    digest: w.getStateDigest(),
    pairs: finished,
  };
}

describe('neon-chain-relief', () => {
  afterEach(() => {
    setReliefCandidate(false);
  });

  it('reproduces the 52295ed baseline on Ridge 18100000 and demonstrates candidate recovery', async () => {
    const base = await traceRelief('v3_contested_ridge', 18100000, false, false);
    expect(base.digest).toBe('944f0e5a5a5caa6f');
    expect(base.pairs.length).toBe(2);
    // Immediate handover at 2620 drains stamina in baseline
    expect(base.pairs[0].first).toBe(2620);
    expect(base.pairs[0].oldEnergyEnd).toBeLessThan(0.2);
    // Tick 4220 pair stays > 20 m apart without handover in baseline
    expect(base.pairs[1].start).toBe(4220);
    expect(base.pairs[1].first).toBeUndefined();
    expect(base.pairs[1].near).toBeGreaterThan(20);

    const cand = await traceRelief('v3_contested_ridge', 18100000, false, true);
    expect(cand.pairs[0].first).toBe(2620);
    expect(cand.pairs[0].oldEnergyPeakAfter!).toBeGreaterThan(0.5);
    expect(cand.pairs[0].oldEnergyEnd).toBeGreaterThan(0.45);
  }, 120_000);

  it('completes a physical travel handover under pressure on Ridge 18100002 --swap', async () => {
    const base = await traceRelief('v3_contested_ridge', 18100002, true, false);
    expect(base.digest).toBe('a9a23eeaafd61f55');
    expect(base.pairs[0].first).toBeUndefined();
    expect(base.pairs[0].near).toBeGreaterThan(12);

    const cand = await traceRelief('v3_contested_ridge', 18100002, true, true);
    expect(cand.pairs.length).toBe(1);
    expect(cand.pairs[0].startDist).toBeGreaterThan(12);
    expect(cand.pairs[0].first).toBeDefined();
    expect(cand.pairs[0].first!).toBeGreaterThan(cand.pairs[0].start);
    expect(cand.pairs[0].near).toBeLessThan(12);
    expect(cand.pairs[0].reliefMovedM).toBeGreaterThan(10);
    expect(cand.pairs[0].lossOfContactTicks).toBe(0);
    expect(cand.pairs[0].oldStressEnd).toBeLessThan(0.05);
  }, 120_000);

  it('preserves matched null reproducibility when no relief is ordered (Ridge 18100001)', async () => {
    const base = await traceRelief('v3_contested_ridge', 18100001, false, false);
    const cand = await traceRelief('v3_contested_ridge', 18100001, false, true);
    expect(base.pairs).toHaveLength(0);
    expect(cand.pairs).toHaveLength(0);
    expect(cand.digest).toBe(base.digest);
    expect(base.digest).toBe('d5b380aecc9e4c74');
  }, 120_000);

  it('preserves safe holding on an unreachable 66m relief pair (executable failure case, Ridge 18100001 --swap)', async () => {
    const cand = await traceRelief('v3_contested_ridge', 18100001, true, true);
    expect(cand.pairs.length).toBeGreaterThanOrEqual(1);
    const farPair = cand.pairs[0];
    expect(farPair.startDist).toBeGreaterThan(60);
    expect(farPair.first).toBeUndefined();
    expect(farPair.incumbentCoveredTicks).toBeGreaterThan(300);
    expect(farPair.lossOfContactTicks).toBe(0);
  }, 120_000);

  it('handles lock/release interruption safely without prematurely releasing the incumbent', async () => {
    setReliefCandidate(true);
    const board = profileGame('v3_contested_ridge', 18100002)!;
    board.mission!.generals!.reverse();
    const w = new BattleSimulation(board, false);
    const s = w.mission!.current;
    // Step until tick 5220 when (old=12, relief=18) relief order is active and not yet handed over
    while (w.tick < 5225 && w.winnerArmyId < 0) { w.step(); if (w.tick % 400 === 0) await new Promise((r) => setImmediate(r)); }
    const oldGroup = s.groups[12];
    const relGroup = s.groups[18];
    expect(oldGroup.field!.order.task).toBe('rally');
    expect(oldGroup.field!.order.partner).toBe(18);
    expect(oldGroup.field!.handedOver).toBe(false);

    // Simulate player lock / partner unavailability interrupting the replacement before arrival
    relGroup.released = false;
    refreshLinks(w, s);

    expect(oldGroup.field!.handedOver).toBe(false);
    expect(oldGroup.field!.order.task).toBe('secure');
    expect(oldGroup.field!.order.partner).toBe(-1);
    expect(oldGroup.field!.order.reason).toContain('Relief interrupted');
  }, 120_000);

  it('runs cleanly on constrained crossing (v3_mixed_crossing 18100000) under both baseline and candidate', async () => {
    const base = await traceRelief('v3_mixed_crossing', 18100000, false, false);
    const cand = await traceRelief('v3_mixed_crossing', 18100000, false, true);
    expect(base.winner).toBeGreaterThanOrEqual(0);
    expect(cand.winner).toBe(base.winner);
    expect(cand.digest).toBe(base.digest);
  }, 120_000);
});
