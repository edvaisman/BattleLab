import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIRECTIVES, profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  assertT9Seed,
  classifyT9Seed,
  DEV_CANDIDATE_RECIPES,
  evaluateCounterplayRecipe,
  FROZEN_CLICKABLE_RECIPES,
  getFrozenRecipeById,
  remapStepsForSide,
  summarizeEvaluations,
  T9_DEV_SEED_MAX,
  T9_DEV_SEED_MIN,
  T9_SEALED_SEED_MAX,
  T9_SEALED_SEED_MIN,
  verifyFogViewNoLeakage,
} from '../packages/simulation-core/src/v4/s3/counterplay/index.js';

describe('V4 Build III · Team 9 Counterplay Hunt', () => {
  it('enforces strict Team 9 seed partition (101M only; rejects 67-69M)', () => {
    expect(T9_DEV_SEED_MIN).toBe(101_000_000);
    expect(T9_DEV_SEED_MAX).toBe(101_849_999);
    expect(T9_SEALED_SEED_MIN).toBe(101_850_000);
    expect(T9_SEALED_SEED_MAX).toBe(101_999_999);

    expect(classifyT9Seed(101_000_001)).toBe('dev');
    expect(classifyT9Seed(101_850_001)).toBe('sealed');

    expect(() => assertT9Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertT9Seed(69_000_000)).toThrow(RangeError);
    expect(() => assertT9Seed(100_999_999)).toThrow(RangeError);
    expect(() => assertT9Seed(102_000_000)).toThrow(RangeError);
    expect(() => assertT9Seed(101_000_001, 'sealed')).toThrow(RangeError);
    expect(() => assertT9Seed(101_850_001, 'dev')).toThrow(RangeError);
  });

  it('introduces ZERO process.env flags in packages/simulation-core/src/v4/s3/counterplay', () => {
    const dir = path.resolve(process.cwd(), 'packages/simulation-core/src/v4/s3/counterplay');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const content = fs.readFileSync(path.join(dir, file), 'utf8');
      expect(content).not.toContain('process.env');
    }
  });

  it('freezes exactly 2 surprises and 1 failure using ordinary legal own-side directives', () => {
    expect(FROZEN_CLICKABLE_RECIPES).toHaveLength(3);
    const surprises = FROZEN_CLICKABLE_RECIPES.filter((r) => r.classification === 'surprise');
    const failures = FROZEN_CLICKABLE_RECIPES.filter((r) => r.classification === 'failure');
    expect(surprises).toHaveLength(2);
    expect(failures).toHaveLength(1);

    const archetypes = new Set(DEV_CANDIDATE_RECIPES.map((r) => r.archetype));
    expect(archetypes.has('sacrificial_diversion')).toBe(true);
    expect(archetypes.has('delayed_reserve')).toBe(true);
    expect(archetypes.has('apparently_bad_retreat')).toBe(true);

    for (const recipe of FROZEN_CLICKABLE_RECIPES) {
      expect(classifyT9Seed(recipe.devSeed)).toBe('dev');
      expect(recipe.orders.length).toBeGreaterThan(0);
      for (const step of [...recipe.orders, ...recipe.cheaperAlternative.orders]) {
        expect((DIRECTIVES as readonly string[]).includes(step.order)).toBe(true);
        expect(step.formationId.startsWith(`side${recipe.side}_`)).toBe(true);
      }
    }
  });

  it('mirrors formation IDs and depot orders cleanly for role swaps', () => {
    const original = [
      { tick: 700, formationId: 'side0_2', order: 'supply-south' as const, note: 'retreat' },
      { tick: 1500, formationId: 'side0_2', order: 'supply-center' as const, note: 're-engage' },
    ];
    const swapped = remapStepsForSide(original, 0, 1);
    expect(swapped[0].formationId).toBe('side1_2');
    expect(swapped[0].order).toBe('supply-north');
    expect(swapped[1].formationId).toBe('side1_2');
    expect(swapped[1].order).toBe('supply-center');
  });

  it('does not promote early cutoffs or reward a broken comparator', () => {
    const recipe = getFrozenRecipeById('t9-div-west-cav-02')!;
    recipe.cheaperAlternative.orders[0].formationId = 'side1_8';
    const result = evaluateCounterplayRecipe(recipe, { maxTicks: 535, enforceSplit: 'dev' });
    expect(result.candidate.refusedCount).toBe(0);
    expect(result.cheaperExplanation.refusedCount).toBe(1);
    expect(result.hadRefusal).toBe(true);
    expect(result.reachedTerminal).toBe(false);
    expect(result.beatsBaseline || result.beatsCheaperExplanation || result.succeeded).toBe(false);
    expect(result.winnerFlippedVsBaseline || result.midpointToTerminalReversed).toBe(false);
  }, 60_000);

  it('reproduces sacrificial diversion reversal to terminal outcome with bit-exact replay & zero leakage', () => {
    const recipe = getFrozenRecipeById('t9-div-west-cav-02')!;
    expect(recipe).toBeDefined();
    const ev = evaluateCounterplayRecipe(recipe, { enforceSplit: 'dev' });

    expect(ev.reachedTerminal).toBe(true);
    expect(ev.leakageAudit).toEqual({
      preDecisionDigestMatched: true,
      allOrdersLegalDirectives: true,
      noCouncilInjection: true,
      ownSideOnlyTargets: true,
      fogViewVerified: true,
    });
    expect(ev.candidate.refusedCount).toBe(0);
    expect(ev.midpointMarginDelta).toBe(1335);
    expect(ev.terminalMarginDelta).toBe(-797);
    expect(ev.midpointToTerminalReversed).toBe(true);
    expect(ev.winnerFlippedVsBaseline).toBe(true);
    expect(ev.vsCheaperTerminalDelta).toBe(5591);
    expect(ev.candidate.keyUnitAliveAtEnd).toBe(4);
    expect(ev.succeeded).toBe(false);
  }, 420000);

  it('keeps order refusals and cross-army blocked targets inside the denominator', () => {
    const base = getFrozenRecipeById('t9-ret-depot-pull-01')!;
    const badRecipe = {
      ...base,
      id: 't9-test-refusal-denom',
      orders: [
        {
          tick: 500,
          formationId: 'side1_1', // enemy formation! must be refused and flagged
          order: 'hold' as const,
          note: 'Cross-army target must be blocked',
        },
      ],
    };
    const ev = evaluateCounterplayRecipe(badRecipe, {
      seed: 101_000_005,
      enforceSplit: 'dev',
    });
    expect(ev.hadRefusal).toBe(true);
    expect(ev.candidate.refusedCount).toBe(1);
    expect(ev.leakageAudit.ownSideOnlyTargets).toBe(false);
    expect(ev.succeeded).toBe(false);

    const summary = summarizeEvaluations([ev]);
    expect(summary.totalEvaluations).toBe(1);
    expect(summary.refusals).toBe(1);
    expect(summary.failures).toBe(1);
  }, 420000);

  it('preserves v3_contested_ridge bit-exactly at tick 2400 and passes fog view leakage check', () => {
    const setup = profileGame('v3_contested_ridge')!;
    const sim = new BattleSimulation(setup, false);
    while (sim.winnerArmyId < 0 && sim.tick < 2400) {
      sim.step();
    }
    expect(sim.tick).toBe(2400);
    expect(sim.getStateDigest()).toBe('6d99502717273b48');
    expect(verifyFogViewNoLeakage(sim, 0)).toBe(true);
    expect(verifyFogViewNoLeakage(sim, 1)).toBe(true);
  }, 60000);
});
