import {
  DEFAULT_ASSUMPTIONS,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT } from '../../../types.js';
import { auditConservation } from './redTeam.js';
import {
  assertTeam12Seed,
  type LoadBenchmarkOptions,
  type LoadBenchmarkResult,
} from './types.js';

/**
 * Build a valid 10,000-agent (5,000 vs 5,000 by default) mixed-force scenario
 * within the Team 12 seed partition.
 */
export function build10kScenario(seed: number, armySizePerSide = 5000): ScenarioV1 {
  assertTeam12Seed(seed);
  if (armySizePerSide < 100 || armySizePerSide > 15_000) {
    throw new RangeError(`armySizePerSide=${armySizePerSide} out of [100, 15000]`);
  }
  const infPerBlock = Math.floor(armySizePerSide * 0.12);
  const archPerBlock = Math.floor(armySizePerSide * 0.08);
  const cavPerBlock = Math.floor(armySizePerSide * 0.05);
  const remainder =
    armySizePerSide - (infPerBlock * 5 + archPerBlock * 3 + cavPerBlock * 2);

  const formations: FormationPlacement[] = [];
  for (const side of [0, 1] as const) {
    const dir = side === 0 ? 1 : -1;
    const facing = side === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = side === 0 ? 's0' : 's1';

    for (let i = 0; i < 5; i++) {
      const z = (i - 2) * 32;
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${prefix.toUpperCase()} Inf ${i + 1}`,
        armyId: side,
        unitType: i % 2 === 0 ? 'sword_cohort' : 'spear_phalanx',
        count: infPerBlock + (i === 2 ? remainder : 0),
        x: -dir * 45,
        z,
        facing,
        shape: 'line',
        stance: 'advance',
      });
    }
    for (let i = 0; i < 3; i++) {
      const z = (i - 1) * 44;
      formations.push({
        id: `${prefix}_arch_${i}`,
        name: `${prefix.toUpperCase()} Arch ${i + 1}`,
        armyId: side,
        unitType: 'archers',
        count: archPerBlock,
        x: -dir * 75,
        z,
        facing,
        shape: 'line',
        stance: 'skirmish',
      });
    }
    for (let i = 0; i < 2; i++) {
      const z = i === 0 ? -96 : 96;
      formations.push({
        id: `${prefix}_cav_${i}`,
        name: `${prefix.toUpperCase()} Cav ${i + 1}`,
        armyId: side,
        unitType: 'cavalry',
        count: cavPerBlock,
        x: -dir * 52,
        z,
        facing,
        shape: 'wedge',
        stance: i === 0 ? 'flank_left' : 'flank_right',
      });
    }
  }

  return {
    schemaVersion: 1,
    id: `v4_s3_t12_load_${armySizePerSide * 2}_${seed}`,
    name: `T12 Load Stress (${armySizePerSide * 2} agents)`,
    description: 'Measured large-scale load and determinism benchmark',
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: 'large',
      seed: seed % 99_999,
      hillHeight: 0.2,
      forestDensity: 0.12,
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

export function runLoadBenchmark(opts: LoadBenchmarkOptions): LoadBenchmarkResult {
  const armySizePerSide = opts.armySizePerSide ?? 5000;
  const dt = opts.dt ?? FIXED_DT;
  const scenario = build10kScenario(opts.seed, armySizePerSide);

  const memBefore = process.memoryUsage().heapUsed;
  const start = performance.now();
  const sim = BattleSimulation.forV4(scenario, false);

  const prevX = new Float32Array(sim.agentCount);
  const prevZ = new Float32Array(sim.agentCount);
  let maxStepDisplacement = 0;

  for (let t = 0; t < opts.ticks; t++) {
    for (let i = 0; i < sim.agentCount; i++) {
      prevX[i] = sim.kinematicsA[i * 4];
      prevZ[i] = sim.kinematicsA[i * 4 + 2];
    }
    sim.step(dt, false);
    for (let i = 0; i < sim.agentCount; i++) {
      const dx = sim.kinematicsA[i * 4] - prevX[i];
      const dz = sim.kinematicsA[i * 4 + 2] - prevZ[i];
      const d = Math.hypot(dx, dz);
      if (d > maxStepDisplacement) maxStepDisplacement = d;
    }
  }

  const wallMs = performance.now() - start;
  const memAfter = process.memoryUsage().heapUsed;

  const halfW = sim.terrain.width * 0.5 + 25;
  const halfD = sim.terrain.depth * 0.5 + 25;
  let allFinite = true;
  let outOfBoundsAgents = 0;
  for (let i = 0; i < sim.agentCount; i++) {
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

  const conservation = auditConservation(sim);
  return {
    seed: opts.seed,
    agentCount: sim.agentCount,
    formationCount: sim.formations.length,
    ticks: opts.ticks,
    wallMs: Number(wallMs.toFixed(2)),
    msPerTick: Number((wallMs / Math.max(1, opts.ticks)).toFixed(2)),
    heapUsedBeforeBytes: memBefore,
    heapUsedAfterBytes: memAfter,
    heapDeltaBytes: memAfter - memBefore,
    digest: sim.getStateDigest(),
    stateHash: sim.getStateHash(),
    allFinite,
    conservationOk: conservation.ok,
    maxStepDisplacement: Number(maxStepDisplacement.toFixed(4)),
    outOfBoundsAgents,
  };
}
