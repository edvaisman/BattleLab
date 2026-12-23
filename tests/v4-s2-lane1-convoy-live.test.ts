import { it, expect, describe } from 'vitest';
import {
  convoyLive150,
  convoyLive1500,
  convoyLive10k,
  contestedRidge,
  supplyLines,
  validateScenario,
  type Directive,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';

function runUntil(sim: BattleSimulation, maxTicks: number) {
  while (sim.tick < maxTicks && sim.winnerArmyId < 0 && sim.convoy?.current.phase !== 'COMPLETE') {
    sim.step(undefined, false);
  }
}

describe('V4 Build II Lane 1: Live Convoy wired into BattleSimulation.step()', () => {
  it('validates 150v150, 1500v1500, and 5000v5000 convoy scenarios', () => {
    for (const s of [convoyLive150(80000000), convoyLive1500(80000001), convoyLive10k(80000002)]) {
      const res = validateScenario(s);
      expect(res.ok, `Validation failed for ${s.id}: ${res.errors.join('; ')}`).toBe(true);
      expect(s.mission?.convoyMission?.version).toBe('convoy-live-v1');
    }
    expect(convoyLive150().formations.reduce((a, f) => a + f.count, 0)).toBe(300);
    expect(convoyLive1500().formations.reduce((a, f) => a + f.count, 0)).toBe(3000);
    expect(convoyLive10k().formations.reduce((a, f) => a + f.count, 0)).toBe(10000);
  });

  it('proves 3-way same-save legal interventions on seed 80000000 (300 soldiers)', () => {
    const baseSim = new BattleSimulation(convoyLive150(80000000), false);
    runUntil(baseSim, 40);
    const save = baseSim.captureSnapshot();

    const branch = (orders: Array<[number, Directive]>) => {
      const sim = new BattleSimulation(convoyLive150(80000000), false);
      sim.restoreSnapshot(structuredClone(save));
      for (const [idx, ord] of orders) {
        expect(sim.convoy!.issuePlayerOrder(sim, idx, ord)).toBe(true);
      }
      runUntil(sim, sim.scenario.mission!.seconds * 20);
      const score = sim.mission!.current.score;
      expect(score.winner).toBe(sim.winnerArmyId);
      expect(sim.winnerArmyId).toBe(sim.convoy!.current.outcome === 'ESCORT_VICTORY' ? 0 : 1);
      const physical = [sim.kinematicsA, sim.hp, sim.ammo, sim.identityPacked]
        .map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'))
        .join('/');
      return {
        tick: sim.tick,
        physical,
        winner: sim.winnerArmyId,
        reason: score.reason,
        exit: sim.convoy!.current.evacuatedGroupIds.length,
        phase: sim.convoy!.current.phase,
        outcome: sim.convoy!.current.outcome,
        cleared: sim.convoy!.current.clearedGroupIds.length,
        lost: sim.convoy!.current.lostGroupIds.length,
        escortCas: sim.convoy!.current.totalCasualties[0],
        raiderCas: sim.convoy!.current.totalCasualties[1],
        escortAmmoSpent: sim.convoy!.current.totalAmmoSpent[0],
        raiderAmmoSpent: sim.convoy!.current.totalAmmoSpent[1],
        escortDist: Number(sim.convoy!.current.totalDistanceMoved[0].toFixed(1)),
        ordersReceived: sim.convoy!.current.ordersReceived,
        overrides: sim.convoy!.current.playerOverrides.length,
        digest: sim.getStateDigest(),
      };
    };

    const baseline = branch([]);
    const helps = branch([[2, 'cross-bridge']]);
    const backfires = branch([[2, 'cross-east']]);
    const noDiff = branch([[4, 'release']]);

    // Same 40-tick save and same third column. The score reflects delivery
    // and withdrawal, not the commander getting a high enemy casualty count.
    expect(baseline).toMatchObject({ winner: 0, reason: 'convoy-home', cleared: 3, exit: 5, tick: 3668 });
    expect(helps).toMatchObject({ winner: 0, exit: 5, tick: 3286 });
    expect(helps.tick).toBeLessThan(baseline.tick);
    expect(helps.escortCas).toBeLessThanOrEqual(baseline.escortCas);
    expect(backfires).toMatchObject({ winner: 1, reason: 'convoy-time', tick: 4800, cleared: 3 });
    expect(backfires.exit).toBeLessThan(baseline.exit);
    for (const played of [helps, backfires, noDiff]) {
      expect(played.ordersReceived).toBe(1);
      expect(played.overrides).toBe(1);
    }
    expect(noDiff.physical === baseline.physical).toBe(true);
    expect(noDiff).toMatchObject({
      winner: baseline.winner,
      tick: baseline.tick,
      escortCas: baseline.escortCas,
      raiderCas: baseline.raiderCas,
      escortDist: baseline.escortDist,
      exit: baseline.exit,
    });
  }, 150000);

  it('runs 3,000-person standard seed 80000001 deterministically with both seats and bit-exact save/resume', () => {
    const t0 = Date.now();
    const simA = new BattleSimulation(convoyLive1500(80000001), false);
    runUntil(simA, 100);
    // Test both seats accepting real legal command-v1 orders
    expect(simA.convoy!.issuePlayerOrder(simA, 1, 'leave')).toBe(true); // Escort (seat 0)
    expect(simA.convoy!.issuePlayerOrder(simA, 7, 'hold')).toBe(true); // Raiders (seat 1)
    expect(simA.convoy!.current.playerOverrides).toEqual([]);
    simA.step();
    const snap = simA.captureSnapshot();
    expect(snap.convoy).toBeDefined();
    expect(snap.convoy!.playerOverrides.map((o) => o.seat)).toEqual([0, 1]);

    runUntil(simA, 400);
    const digestA = simA.getStateDigest();
    const stateA = simA.convoy!.snapshot();
    const elapsedMs = Date.now() - t0;

    // Restore snapshot into fresh simulation created from the saved scenario (including queued orders)
    const savedScenario = structuredClone(simA.scenario);
    const simB = new BattleSimulation(savedScenario, false);
    simB.restoreSnapshot(structuredClone(snap));
    runUntil(simB, 400);
    const digestB = simB.getStateDigest();
    const stateB = simB.convoy!.snapshot();

    expect(digestB).toBe(digestA);
    expect(stateB).toEqual(stateA);
    expect(stateA.ordersReceived).toBeGreaterThanOrEqual(2);
    expect(stateA.totalDistanceMoved[0]).toBeGreaterThan(0);
    expect(stateA.totalDistanceMoved[1]).toBeGreaterThan(0);

    console.log(
      'LANE1_3000_TRACE',
      JSON.stringify({
        tick: simA.tick,
        elapsedMs,
        phase: stateA.phase,
        outcome: stateA.outcome,
        cleared: stateA.clearedGroupIds.length,
        escortCas: stateA.totalCasualties[0],
        raiderCas: stateA.totalCasualties[1],
        escortAmmoSpent: stateA.totalAmmoSpent[0],
        raiderAmmoSpent: stateA.totalAmmoSpent[1],
        escortDist: Number(stateA.totalDistanceMoved[0].toFixed(1)),
        raiderDist: Number(stateA.totalDistanceMoved[1].toFixed(1)),
        ordersReceived: stateA.ordersReceived,
        digest: digestA,
      }),
    );
  });

  it('passes 10,000-person load and step sanity check on seed 80000002', () => {
    const t0 = Date.now();
    const sim = new BattleSimulation(convoyLive10k(80000002), false);
    const initMs = Date.now() - t0;
    const t1 = Date.now();
    runUntil(sim, 20);
    const stepMs = Date.now() - t1;
    expect(sim.tick).toBe(20);
    expect(sim.agentCount).toBe(10000);
    expect(sim.convoy).toBeDefined();
    expect(sim.convoy!.current.totalDistanceMoved[0]).toBeGreaterThan(0);
    console.log(
      'LANE1_10K_SANITY',
      JSON.stringify({
        initMs,
        step20Ms: stepMs,
        msPerTick: Number((stepMs / 20).toFixed(2)),
        agentCount: sim.agentCount,
        escortDist: Number(sim.convoy!.current.totalDistanceMoved[0].toFixed(1)),
        digest: sim.getStateDigest().slice(0, 16),
      }),
    );
  });

  it('preserves v3_contested_ridge and v4_supply_lines with zero convoy overhead when unset', () => {
    const ridge1 = new BattleSimulation(contestedRidge(80000003), false);
    const ridge2 = new BattleSimulation(contestedRidge(80000003), false);
    expect(ridge1.convoy).toBeUndefined();
    expect(ridge1.captureSnapshot().convoy).toBeUndefined();
    for (let i = 0; i < 100; i++) {
      ridge1.step(undefined, false);
      ridge2.step(undefined, false);
    }
    const ridgeDigest = ridge1.getStateDigest();
    expect(ridge2.getStateDigest()).toBe(ridgeDigest);

    const supply1 = new BattleSimulation(supplyLines(80000003), false);
    const supply2 = new BattleSimulation(supplyLines(80000003), false);
    expect(supply1.convoy).toBeUndefined();
    expect(supply1.captureSnapshot().convoy).toBeUndefined();
    for (let i = 0; i < 100; i++) {
      supply1.step(undefined, false);
      supply2.step(undefined, false);
    }
    const supplyDigest = supply1.getStateDigest();
    expect(supply2.getStateDigest()).toBe(supplyDigest);

    console.log(
      'LANE1_LEGACY_DIGESTS',
      JSON.stringify({
        v3_contested_ridge_t100_s80000003: ridgeDigest,
        v4_supply_lines_t100_s80000003: supplyDigest,
      }),
    );
  });
});
