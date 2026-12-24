import { describe, expect, it } from 'vitest';
import {
  D83_MLP_PARAM_COUNT,
  D83_SEALED_MIN,
  D83_SEED_MAX,
  D83_SEED_MIN,
  MlpRefusalGateV4,
  assertD83Seed,
  classifyD83Seed,
  evaluateRefusalOracle,
  generateD83DevSeeds,
  generateD83SealedSeeds,
  runD83ClosedLoopEpisode,
  verifyD83Parity,
} from '../packages/simulation-core/src/v4/s6_v4/index.js';

describe('Delivery 83 — Full 3-Theater MLP Refusal v4 (s6_v4)', () => {
  it('enforces D83 seed partition guards and rejects Astra seeds', () => {
    expect(classifyD83Seed(D83_SEED_MIN)).toBe('dev');
    expect(classifyD83Seed(D83_SEALED_MIN - 1)).toBe('dev');
    expect(classifyD83Seed(D83_SEALED_MIN)).toBe('sealed');
    expect(classifyD83Seed(D83_SEED_MAX)).toBe('sealed');
    expect(() => assertD83Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD83Seed(149_000_100)).toThrow(RangeError);
    expect(() => assertD83Seed(151_850_100, 'dev')).toThrow(RangeError);
    expect(() => new MlpRefusalGateV4(151_850_100)).toThrow(RangeError);
    expect(generateD83DevSeeds(2)).toEqual([151_000_100, 151_000_137]);
    expect(generateD83SealedSeeds(2)).toEqual([151_850_100, 151_850_153]);
  });

  it('keeps exact 12->24->6 (462 param) budget and achieves strong macro-theater val F1', () => {
    const mlp = new MlpRefusalGateV4(151_001_000, 140, 151_002_000);
    expect(mlp.paramCount).toBe(462);
    expect(D83_MLP_PARAM_COUNT).toBe(462);
    expect(mlp.calibration.valRidgeF1).toBeGreaterThan(0.9);
    expect(mlp.calibration.valCrossingF1).toBeGreaterThan(0.9);
    expect(mlp.calibration.valSupplyF1).toBeGreaterThan(0.9);
    expect(mlp.calibration.macroTheaterValF1).toBeGreaterThan(0.95);
    expect(mlp.checkpointSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('catches the exact D81 late-game v4_supply_lines exhaustion miss regime', () => {
    const mlp = new MlpRefusalGateV4(151_001_000, 140, 151_002_000);
    // Representative late-game v4_supply_lines state where s6_v3 returned p=0.505-0.549 < 0.59
    const supplyMissStates = [
      [0.78, 0.44, 0.64, 0.38, 1.0, 0.0, 0.68, 0.72, 1.0, 0.93, 0.0, 0.0],
      [0.75, 0.43, 0.65, 0.38, 1.0, 0.0, 0.68, 0.72, 1.0, 0.97, 0.0, 0.0],
      [0.72, 0.43, 0.60, 0.39, 1.0, 0.0, 0.68, 0.72, 1.0, 0.97, 0.0, 0.0],
    ];
    for (const feat of supplyMissStates) {
      expect(evaluateRefusalOracle(feat).shouldRefuse).toBe(true);
      expect(mlp.decide(feat).refuse).toBe(true);
    }
    // Just-above-threshold feasible supply-line negative should not trigger false positive
    const feasibleSupply = [0.78, 0.52, 0.64, 0.44, 1.0, 0.0, 0.68, 0.72, 1.0, 0.95, 0.0, 0.0];
    expect(evaluateRefusalOracle(feasibleSupply).shouldRefuse).toBe(false);
    expect(mlp.decide(feasibleSupply).refuse).toBe(false);
  });

  it('preserves V3 contestedRidge(133000010) bit-exact parity and disabled-flag determinism', () => {
    const parity = verifyD83Parity();
    expect(parity.exactMatch).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.stateHash).toBe('65104672');
    expect(parity.disabledFlagParity).toBe(true);
  });

  it('runs closed-loop v4_supply_lines episode cleanly with 0 conservation violations', () => {
    const mlp = new MlpRefusalGateV4(151_001_000, 140, 151_002_000);
    const epRules = runD83ClosedLoopEpisode('v4_supply_lines', 'rules', 151_000_100, mlp, 200);
    const epComb = runD83ClosedLoopEpisode('v4_supply_lines', 'combined_v4', 151_000_100, mlp, 200);
    expect(epRules.conservationViolations).toBe(0);
    expect(epRules.trueDeadMismatches).toBe(0);
    expect(epComb.conservationViolations).toBe(0);
    expect(epComb.trueDeadMismatches).toBe(0);
    expect(epComb.controlTickDelta).toBe(epRules.controlTickDelta);
  });
});
