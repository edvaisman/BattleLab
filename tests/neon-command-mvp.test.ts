import { setImmediate as yieldToRunner } from 'node:timers/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createMission,
  RULES_REVISION,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, shotWindow } from '@battlelab/simulation-core';
import { checked } from '../tools/v3-panel/command-fixture.js';

function ridge(mutate?: (s: ScenarioV1) => void, seed = 1000001): ScenarioV1 {
  const raw = createMission('ridge', { outriders: true });
  raw.mission!.engine = 'command-v1';
  raw.seed = seed;
  if (mutate) mutate(raw);
  return checked(raw);
}

function stripKey(s: ScenarioV1, groupIdx: number, key: 'protection' | 'drill') {
  const copy = structuredClone(s);
  delete copy.formations[groupIdx][key];
  return copy;
}

// Large full-world replays can occupy a test worker for more than 30 seconds.
// Yield between fixed ticks so Vitest can deliver its control messages.
const replayBudgetMs = 120_000;

describe('PR #46 neon-command-mvp acceptance loop', () => {
  it('connects all 7 layers in one deterministic mixed Ridge replay with verified execution', async () => {
    const setup = ridge();

    const runOnce = async () => {
      const w = new BattleSimulation(setup, false);
      const s = w.mission!.current;
      const h = s.command!;

      // Layer 2: commander divides objective and keeps reserves at tick 0
      const reserves = w.formations.filter((f) => f.armyId === 1 && !s.groups[f.index].released);
      expect(reserves.map((f) => f.index)).toEqual([26, 27]);

      let observedAt = -1;
      let firstGuard = -1;
      let setbackObserved = -1;
      let setbackArrives = -1;
      let reliefTick = -1;
      let handoverTick = -1;
      let firstReshape = -1;
      let firstClose = -1;
      let m703ShotTick = -1;
      let m703SawRangeBlock = false;
      let m703SawCooldownBlock = false;
      let m3221ImpactTick = -1;

      while (w.tick < setup.mission!.seconds * 20 && w.winnerArmyId < 0) {
        w.step();
        if (w.tick % 128 === 0) await yieldToRunner();
        const g19 = s.groups[19];
        const g27 = s.groups[27];

        if (firstGuard < 0 && g19.intent === 'guard') firstGuard = w.tick;

        for (let n = h.history.length - 1; n >= 0; n--) {
          const e = h.history[n];
          if (e.tick !== w.tick) break;
          if (observedAt < 0 && e.group === 19 && e.kind === 'observe') observedAt = w.tick;
          if (
            m3221ImpactTick < 0 &&
            e.group === 19 &&
            e.kind === 'effect' &&
            e.member === 3221 &&
            e.counterpart === 703
          ) {
            m3221ImpactTick = w.tick;
          }
        }

        if (setbackObserved < 0) {
          const d = h.dispatches.find((item) => item.source === 19);
          if (d) {
            setbackObserved = d.observed;
            setbackArrives = d.arrives;
          }
        }

        if (reliefTick < 0 && g27.release?.cause === 'relief' && g27.release.tick === w.tick) {
          reliefTick = w.tick;
        }
        if (reliefTick >= 0) {
          if (handoverTick < 0 && g19.field!.reliefArrived >= reliefTick) {
            handoverTick = g19.field!.reliefArrived;
          }
          if (firstReshape < 0 && g27.field!.stats.reshaped > 0) firstReshape = w.tick;
          if (firstClose < 0 && g27.stats.close > 0) firstClose = w.tick;
        }

        if (w.tick >= 680 && w.tick <= 760) {
          const status = shotWindow(w, w.formations[4], 703);
          if (status === 'range') m703SawRangeBlock = true;
          if (status === 'cooldown') m703SawCooldownBlock = true;
          if (m703ShotTick < 0 && w.ammo[703] === 11) m703ShotTick = w.tick;
        }
      }

      const side0MovingShots = w.formations
        .filter((f) => f.armyId === 0)
        .reduce((a, f) => a + s.groups[f.index].field!.stats.harrying, 0);
      const side0Shocks = w.formations
        .filter((f) => f.armyId === 0)
        .reduce((a, f) => a + s.groups[f.index].field!.stats.shocks, 0);
      const side0Recoveries = w.formations
        .filter((f) => f.armyId === 0)
        .reduce((a, f) => a + s.groups[f.index].field!.stats.recoveries, 0);
      const side1Deflected = w.formations
        .filter((f) => f.armyId === 1)
        .reduce((a, f) => a + s.groups[f.index].field!.stats.deflected, 0);

      return {
        tick: w.tick,
        winner: w.winnerArmyId,
        digest: w.getStateDigest(),
        observedAt,
        firstGuard,
        setbackObserved,
        setbackArrives,
        reliefTick,
        handoverTick,
        firstReshape,
        firstClose,
        m703ShotTick,
        m703SawRangeBlock,
        m703SawCooldownBlock,
        m3221ImpactTick,
        side0MovingShots,
        side0Shocks,
        side0Recoveries,
        side1Deflected,
        g27TotalClose: s.groups[27].stats.close,
      };
    };

    const a = await runOnce();
    const b = await runOnce();

    // Exact replay determinism
    expect(a).toEqual(b);
    expect(RULES_REVISION).toBeGreaterThanOrEqual(11);

    // Layer 1: perception & delayed report
    expect(a.observedAt).toBeGreaterThan(0);
    expect(a.setbackObserved).toBeGreaterThan(a.observedAt);
    expect(a.setbackArrives - a.setbackObserved).toBe(20);

    // Layer 3: group tactic choice
    expect(a.firstGuard).toBeGreaterThan(a.observedAt);

    // Layer 4: formation & line reshape
    expect(a.firstReshape).toBeGreaterThan(a.reliefTick);

    // Layer 5: individual action and blocking constraints
    expect(a.m703ShotTick).toBeGreaterThan(0);
    expect(a.m703SawRangeBlock).toBe(true);
    expect(a.m703SawCooldownBlock).toBe(true);

    // Layer 6: shared rules impact
    expect(a.m3221ImpactTick).toBeGreaterThan(a.m703ShotTick);

    // Layer 7: replanning delivery, handover, and measurable combat execution
    expect(a.reliefTick).toBeGreaterThanOrEqual(a.setbackArrives);
    expect(a.handoverTick).toBeGreaterThan(a.reliefTick);
    expect(a.firstClose).toBeGreaterThan(a.reliefTick);
    expect(a.g27TotalClose).toBeGreaterThan(0);

    // Mixed encounter tactical signatures
    expect(a.side1Deflected).toBeGreaterThan(0);
    expect(a.side0MovingShots).toBeGreaterThan(0);
    expect(a.side0Shocks).toBeGreaterThan(0);
    expect(a.side0Recoveries).toBeGreaterThan(0);
  }, replayBudgetMs);

  it('produces distinct outcomes on mixed Ridge for equipment-only and doctrine-only edits', async () => {
    const base = ridge();
    const reinforced = ridge((s) => {
      s.formations[19].protection = 'reinforced';
    });
    const light = ridge((s) => {
      s.formations[19].protection = 'light';
    });
    const bold = ridge((s) => {
      s.formations[19].drill = 'bold';
    });

    expect(stripKey(base, 19, 'protection')).toEqual(stripKey(reinforced, 19, 'protection'));
    expect(stripKey(base, 19, 'protection')).toEqual(stripKey(light, 19, 'protection'));
    expect(stripKey(base, 19, 'drill')).toEqual(stripKey(bold, 19, 'drill'));

    const sample = async (sc: ScenarioV1) => {
      const w = new BattleSimulation(sc, false);
      const s = w.mission!.current;
      let firstGuard: number | null = null;
      while (w.tick < 1100 && w.winnerArmyId < 0) {
        w.step();
        if (w.tick % 128 === 0) await yieldToRunner();
        if (firstGuard === null && s.groups[19].intent === 'guard') firstGuard = w.tick;
      }
      const g19 = s.groups[19];
      return {
        firstGuard,
        armor: g19.field!.gear.armor,
        pace: g19.field!.gear.pace,
        taken: g19.field!.stats.taken,
        blocks: g19.stats.blocks,
        deflected: g19.field!.stats.deflected,
      };
    };

    const rBase = await sample(base);
    const rReinforced = await sample(reinforced);
    const rLight = await sample(light);
    const rBold = await sample(bold);

    // Equipment-only: armor & pace change, initial guard timing stays the same, reinforced takes less damage
    expect(rReinforced.armor).toBeGreaterThan(rLight.armor);
    expect(rReinforced.pace).toBeLessThan(rLight.pace);
    expect(rReinforced.firstGuard).toBe(rLight.firstGuard);
    expect(rReinforced.taken).toBeLessThan(rLight.taken);

    // Doctrine-only: armor & pace stay identical, bold delays guard and blocks fewer hits
    expect(rBold.armor).toBe(rBase.armor);
    expect(rBold.pace).toBe(rBase.pace);
    expect(rBold.firstGuard).not.toBeNull();
    expect(rBold.firstGuard!).toBeGreaterThan(rBase.firstGuard!);
    expect(rBold.blocks).toBeLessThan(rBase.blocks);
  }, replayBudgetMs);

  it('exercises fixed-40 and peer control deterministically through command-v1 with conserved budgets', () => {
    for (const opponent of ['mounted', 'peer'] as const) {
      const raw = createMission('relay', { opponent, opponents: 250 });
      raw.mission!.engine = 'command-v1';
      raw.seed = 1000001;
      const setup = checked(raw);

      const runOnce = () => {
        const w = new BattleSimulation(setup, false);
        const s = w.mission!.current;
        while (w.tick < setup.mission!.seconds * 20 && w.winnerArmyId < 0) w.step();
        const side1 = w.formations.filter((f) => f.armyId === 1);
        const shots = side1.reduce((a, f) => a + s.groups[f.index].stats.spent, 0);
        const remaining = side1.reduce((a, f) => a + s.groups[f.index].tokens, 0);
        const paired = side1.reduce((a, f) => a + s.groups[f.index].field!.stats.paired, 0);
        return { tick: w.tick, winner: w.winnerArmyId, digest: w.getStateDigest(), shots, remaining, paired };
      };

      const first = runOnce();
      const second = runOnce();
      expect(first).toEqual(second);
      expect(first.shots + first.remaining).toBeLessThanOrEqual(40 * 24);
      expect(first.paired).toBeGreaterThan(0);
    }
  });

  it('keeps scenario names out of v3 simulation decision logic', () => {
    const dir = join(process.cwd(), 'packages/simulation-core/src/v3');
    const forbidden = /\b(ridge|siege_10k|crossroads|junction|relay_challenge)\b/i;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const content = readFileSync(join(dir, file), 'utf8');
      expect(forbidden.test(content), `Unexpected scenario name reference in v3/${file}`).toBe(false);
    }
  });
});
