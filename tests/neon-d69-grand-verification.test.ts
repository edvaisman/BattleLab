import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  contestedRidge,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
} from '@battlelab/simulation-core';
import { auditConservation } from '../packages/simulation-core/src/v4/s3/reliability/redTeam.js';
import {
  D66_MANIFEST_VERSION,
  D66_INCLUDED_DELIVERIES,
} from '../packages/simulation-core/src/v4/ch5/d66_unified_manifest/index.js';
import * as D64 from '../packages/simulation-core/src/v4/ch5/d64_ai_gaps/index.js';
import * as D67 from '../packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/index.js';
import * as D68 from '../apps/web/src/commandRoom/index.js';

export const D69_SEED_MIN = 137_000_000;
export const D69_SEED_DEV_MAX = 137_849_999;
export const D69_SEED_SEALED_MIN = 137_850_000;
export const D69_SEED_MAX = 137_999_999;

function assertD69Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D69_SEED_MIN || seed > D69_SEED_MAX) {
    throw new RangeError(`D69 seed ${seed} outside [${D69_SEED_MIN}, ${D69_SEED_MAX}]`);
  }
}

/**
 * Exact replica of D62's `buildScaledSoakScenario` (`open_plains`, mixed infantry/archers/cavalry)
 * parameterized over D69's `137M` seed range without mutating D62's module.
 */
function buildD62StyleOpenPlainsScenario(seed: number, totalAgents: number): ScenarioV1 {
  assertD69Seed(seed);
  const perSideA = Math.floor(totalAgents / 2);
  const perSideB = totalAgents - perSideA;
  const sideCounts: [number, number] = [perSideA, perSideB];

  const formations: FormationPlacement[] = [];
  for (const side of [0, 1] as const) {
    const armySize = sideCounts[side];
    const dir = side === 0 ? 1 : -1;
    const facing = side === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = side === 0 ? 's0' : 's1';

    const infEach = Math.max(1, Math.floor(armySize * 0.2));
    const archEach = Math.max(1, Math.floor(armySize * 0.15));
    const cavCount = Math.max(1, armySize - (infEach * 3 + archEach * 2));

    for (let i = 0; i < 3; i++) {
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${prefix.toUpperCase()} Inf ${i + 1}`,
        armyId: side,
        unitType: i === 1 ? 'spear_phalanx' : 'sword_cohort',
        count: infEach,
        x: -dir * 38,
        z: (i - 1) * 34,
        facing,
        shape: 'line',
        stance: 'advance',
      });
    }
    for (let i = 0; i < 2; i++) {
      formations.push({
        id: `${prefix}_arch_${i}`,
        name: `${prefix.toUpperCase()} Arch ${i + 1}`,
        armyId: side,
        unitType: 'archers',
        count: archEach,
        x: -dir * 68,
        z: (i === 0 ? -1 : 1) * 28,
        facing,
        shape: 'line',
        stance: 'skirmish',
      });
    }
    formations.push({
      id: `${prefix}_cav_0`,
      name: `${prefix.toUpperCase()} Cav`,
      armyId: side,
      unitType: 'cavalry',
      count: cavCount,
      x: -dir * 48,
      z: side === 0 ? -74 : 74,
      facing,
      shape: 'wedge',
      stance: side === 0 ? 'flank_left' : 'flank_right',
    });
  }

  return {
    schemaVersion: 1,
    id: `d69_d62_open_plains_${totalAgents}_${seed}`,
    name: `D69+D62 Open Plains Soak (${totalAgents} agents)`,
    description: `D62 open_plains ${totalAgents}-agent soak re-verified with D65 applyDamage() conservation fix`,
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: totalAgents >= 1200 ? 'large' : 'medium',
      seed: seed % 99_999,
      hillHeight: 0.18,
      forestDensity: 0.1,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Force Alpha',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Force Bravo',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fecaca',
      },
    ],
    formations,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

function runZeroViolationSoak(seed: number, agents: number, ticks: number) {
  const scenario = buildD62StyleOpenPlainsScenario(seed, agents);
  const sim = BattleSimulation.forV4(scenario, false);
  let violations = 0;
  let allFinite = true;
  let outOfBoundsAgents = 0;
  const halfW = sim.terrain.width * 0.5 + 25;
  const halfD = sim.terrain.depth * 0.5 + 25;

  for (let t = 1; t <= ticks; t++) {
    sim.step(1 / 20, false);
    const audit = auditConservation(sim);
    if (!audit.ok) {
      violations += audit.violations.length;
    }
    let trueDead = 0;
    for (let i = 0; i < sim.agentCount; i++) {
      const life = unpackLifecycle(sim.identityPacked[i]);
      if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) trueDead++;
      const i4 = i * 4;
      const x = sim.kinematicsA[i4];
      const y = sim.kinematicsA[i4 + 1];
      const z = sim.kinematicsA[i4 + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(sim.hp[i])) {
        allFinite = false;
      }
      if (Math.abs(x) > halfW || Math.abs(z) > halfD) {
        outOfBoundsAgents++;
      }
    }
    const sumDeaths = sim.formations.reduce((acc, f) => acc + f.deaths, 0);
    if (sumDeaths !== trueDead) {
      violations++;
    }
    const sumAlivePlusDeaths = sim.formations.reduce((acc, f) => acc + f.aliveCount + f.deaths, 0);
    const sumInitial = sim.formations.reduce((acc, f) => acc + f.initialCount, 0);
    if (sumAlivePlusDeaths !== sumInitial) {
      violations++;
    }
  }

  // Determinism re-run
  const sim2 = BattleSimulation.forV4(buildD62StyleOpenPlainsScenario(seed, agents), false);
  for (let t = 1; t <= ticks; t++) {
    sim2.step(1 / 20, false);
  }

  return {
    seed,
    agents,
    ticks,
    violations,
    allFinite,
    outOfBoundsAgents,
    digest: sim.getStateDigest(),
    determinismMatch: sim.getStateDigest() === sim2.getStateDigest(),
    totalDeaths: sim.formations.reduce((acc, f) => acc + f.deaths, 0),
    totalAlive: sim.formations.reduce((acc, f) => acc + f.aliveCount, 0),
  };
}

describe('Neon Delivery 69 — Grand Unified Master Bundle (44a + 45–68)', () => {
  it('enforces D69 seed partition [137_000_000, 137_999_999] and excludes Astra 67M–69.99M', () => {
    expect(() => assertD69Seed(D69_SEED_MIN)).not.toThrow();
    expect(() => assertD69Seed(D69_SEED_DEV_MAX)).not.toThrow();
    expect(() => assertD69Seed(D69_SEED_SEALED_MIN)).not.toThrow();
    expect(() => assertD69Seed(D69_SEED_MAX)).not.toThrow();
    expect(() => assertD69Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD69Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD69Seed(136_999_999)).toThrow(RangeError);
    expect(() => assertD69Seed(138_000_000)).toThrow(RangeError);
  });

  it('contains zero process.env references across D64–D68 module sources', () => {
    const files = [
      'packages/simulation-core/src/v4/ch5/d64_ai_gaps/types.ts',
      'packages/simulation-core/src/v4/ch5/d64_ai_gaps/d54_mlpRefusals.ts',
      'packages/simulation-core/src/v4/ch5/d64_ai_gaps/d55_adaptiveForesight.ts',
      'packages/simulation-core/src/v4/ch5/d64_ai_gaps/d58_deepSurpriseHunt.ts',
      'packages/simulation-core/src/v4/ch5/d64_ai_gaps/index.ts',
      'packages/simulation-core/src/v4/ch5/d66_unified_manifest/index.ts',
      'packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/types.ts',
      'packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/arbiter.ts',
      'packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/integration.ts',
      'packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/benchmark.ts',
      'packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/index.ts',
      'apps/web/src/commandRoom/types.ts',
      'apps/web/src/commandRoom/challenge.ts',
      'apps/web/src/commandRoom/engine.ts',
      'apps/web/src/commandRoom/canvas.ts',
      'apps/web/src/commandRoom/render.ts',
      'apps/web/src/commandRoom/main.ts',
      'apps/web/src/commandRoom/index.ts',
    ];
    for (const rel of files) {
      const raw = readFileSync(resolve(rel), 'utf8');
      const codeOnly = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
      expect(codeOnly, `process.env found in ${rel}`).not.toContain('process.env');
    }
  });

  it('achieves 0 conservation violations on D62 open_plains 300-agent soaks (dev + sealed 137M) with D65 fix', () => {
    const dev = runZeroViolationSoak(137_000_201, 300, 360);
    const sealed = runZeroViolationSoak(137_850_201, 300, 360);

    for (const r of [dev, sealed]) {
      expect(r.violations).toBe(0);
      expect(r.allFinite).toBe(true);
      expect(r.outOfBoundsAgents).toBe(0);
      expect(r.determinismMatch).toBe(true);
      expect(r.totalAlive + r.totalDeaths).toBe(300);
    }
  }, 60_000);

  it('achieves 0 conservation violations on D62 open_plains 1,200-agent soaks (dev + sealed 137M) with D65 fix', () => {
    const dev = runZeroViolationSoak(137_000_301, 1200, 360);
    const sealed = runZeroViolationSoak(137_850_301, 1200, 360);

    for (const r of [dev, sealed]) {
      expect(r.violations).toBe(0);
      expect(r.allFinite).toBe(true);
      expect(r.outOfBoundsAgents).toBe(0);
      expect(r.determinismMatch).toBe(true);
      expect(r.totalAlive + r.totalDeaths).toBe(1200);
    }
  }, 120_000);

  it('preserves bit-exact V3 contestedRidge digest and deterministic 137M contestedRidge replay', () => {
    // Baseline reference from D65 (seed 133000010, tick 200)
    const refSim = new BattleSimulation(contestedRidge(133000010), false);
    for (let t = 0; t < 200; t++) refSim.step(1 / 20, false);
    expect(refSim.getStateDigest()).toBe('261fe2f9743dce02');
    expect(refSim.getStateHash()).toBe('65104672');

    // D69 137M determinism check
    const s1 = new BattleSimulation(contestedRidge(137_000_010), false);
    const s2 = new BattleSimulation(contestedRidge(137_000_010), false);
    for (let t = 0; t < 200; t++) {
      s1.step(1 / 20, false);
      s2.step(1 / 20, false);
    }
    expect(s1.getStateDigest()).toBe(s2.getStateDigest());
    expect(s1.getStateHash()).toBe(s2.getStateHash());
  }, 30_000);

  it('imports and integrates D64, D66, D67, and D68 browser Command Room shell alongside simulation-core', () => {
    expect(D66_MANIFEST_VERSION).toBe('neon-d66-master-unified-v1');
    expect(D66_INCLUDED_DELIVERIES.length).toBeGreaterThanOrEqual(20);
    expect(D64).toBeDefined();
    expect(D67).toBeDefined();

    // Command Room session instantiates and renders cleanly (using D68's own validated dev seed)
    const session = new D68.CommandRoomSession({ seed: 139_100_001, missionId: 'court' });
    session.applyIntentPlan('rescue-escort');
    session.setAarOpen(true);
    const challenge = session.exportChallenge();
    const html = D68.renderCommandRoomMarkup(session.getState(), challenge);
    expect(html).toContain('id="cr-map"');
    expect(html).toContain('After-Action Review (AAR)');

    // Cross-check D68 shell HTML exists
    const shellHtml = readFileSync(resolve('apps/web/command-room.html'), 'utf8');
    expect(shellHtml).toContain('commandRoom');
  });
});
