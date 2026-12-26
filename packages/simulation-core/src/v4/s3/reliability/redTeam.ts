import {
  DEFAULT_ASSUMPTIONS,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { SeededRng } from '../../../rng.js';
import { FIXED_DT, LifecycleState } from '../../../types.js';
import type { ConservationSummary, RedTeamProbeResult } from './types.js';

function makeMinimalValidScenario(seed: number): ScenarioV1 {
  return {
    schemaVersion: 1,
    id: `t12_redteam_${seed}`,
    name: 'T12 Red-Team Minimal',
    description: 'Minimal valid scenario for adversarial reliability probes',
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: 'medium',
      seed: seed % 99_999,
      hillHeight: 0.15,
      forestDensity: 0.1,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Blue Line',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#93c5fd',
      },
      {
        id: 1,
        name: 'Red Opposition',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fca5a5',
      },
    ],
    formations: [
      {
        id: 'blue_inf',
        name: 'Blue Infantry',
        armyId: 0,
        unitType: 'sword_cohort',
        count: 40,
        x: -18,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'blue_arch',
        name: 'Blue Archers',
        armyId: 0,
        unitType: 'archers',
        count: 20,
        x: -32,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
      {
        id: 'red_inf',
        name: 'Red Infantry',
        armyId: 1,
        unitType: 'sword_cohort',
        count: 40,
        x: 18,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'red_arch',
        name: 'Red Archers',
        armyId: 1,
        unitType: 'archers',
        count: 20,
        x: 32,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

/**
 * Audit troop count, HP bounds, and ammo non-negativity across all formations and agents.
 */
export function auditConservation(
  sim: BattleSimulation,
  prevAmmoByAgent?: Uint16Array,
): ConservationSummary {
  const violations: string[] = [];
  let totalInitial = 0;
  let totalAlive = 0;
  let totalDeaths = 0;
  let totalAmmo = 0;
  let minHp = Number.POSITIVE_INFINITY;
  let maxHpObserved = Number.NEGATIVE_INFINITY;
  let nonFiniteHpCount = 0;

  for (const f of sim.formations) {
    totalInitial += f.initialCount;
    totalAlive += f.aliveCount;
    totalDeaths += f.deaths;
    if (f.aliveCount < 0 || f.aliveCount > f.initialCount) {
      violations.push(`formation ${f.id} aliveCount=${f.aliveCount} out of [0,${f.initialCount}]`);
    }
    if (f.deaths < 0 || f.deaths > f.initialCount) {
      violations.push(`formation ${f.id} deaths=${f.deaths} out of [0,${f.initialCount}]`);
    }
    if (f.aliveCount + f.deaths !== f.initialCount) {
      violations.push(
        `formation ${f.id} alive(${f.aliveCount}) + deaths(${f.deaths}) != initial(${f.initialCount})`,
      );
    }
  }

  for (let i = 0; i < sim.agentCount; i++) {
    const hp = sim.hp[i];
    const maxHp = sim.maxHp[i];
    if (!Number.isFinite(hp) || !Number.isFinite(maxHp)) {
      nonFiniteHpCount++;
    } else {
      if (hp < minHp) minHp = hp;
      if (hp > maxHpObserved) maxHpObserved = hp;
      if (hp < -1e-4) {
        violations.push(`agent ${i} negative hp=${hp}`);
      }
      if (hp > maxHp + 1e-3) {
        violations.push(`agent ${i} phantom hp=${hp} > maxHp=${maxHp}`);
      }
    }
    const ammo = sim.ammo[i];
    totalAmmo += ammo;
    if (prevAmmoByAgent && ammo > prevAmmoByAgent[i]) {
      violations.push(`agent ${i} ammo increased ${prevAmmoByAgent[i]} -> ${ammo}`);
    }
  }

  if (nonFiniteHpCount > 0) {
    violations.push(`${nonFiniteHpCount} non-finite hp/maxHp values detected`);
  }
  if (totalAlive + totalDeaths !== totalInitial) {
    violations.push(`global alive(${totalAlive}) + deaths(${totalDeaths}) != initial(${totalInitial})`);
  }

  return {
    tick: sim.tick,
    ok: violations.length === 0,
    violations,
    totalInitial,
    totalAlive,
    totalDeaths,
    totalAmmo,
    minHp: Number.isFinite(minHp) ? minHp : 0,
    maxHpObserved: Number.isFinite(maxHpObserved) ? maxHpObserved : 0,
    nonFiniteHpCount,
  };
}

function checkAgentKinematicsFiniteAndBounds(
  sim: BattleSimulation,
  prevX?: Float32Array,
  prevZ?: Float32Array,
  maxDisplacementPerTick = 4.0,
): { nonFiniteCount: number; outOfBoundsCount: number; maxDisplacement: number; teleports: number } {
  const halfW = sim.terrain.width * 0.5 + 25;
  const halfD = sim.terrain.depth * 0.5 + 25;
  let nonFiniteCount = 0;
  let outOfBoundsCount = 0;
  let maxDisplacement = 0;
  let teleports = 0;

  for (let i = 0; i < sim.agentCount; i++) {
    const i4 = i * 4;
    const x = sim.kinematicsA[i4];
    const y = sim.kinematicsA[i4 + 1];
    const z = sim.kinematicsA[i4 + 2];
    const yaw = sim.kinematicsA[i4 + 3];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(yaw)) {
      nonFiniteCount++;
      continue;
    }
    if (Math.abs(x) > halfW || Math.abs(z) > halfD) {
      outOfBoundsCount++;
    }
    const lifecycle = (sim.identityPacked[i] >>> 16) & 0xff;
    if (prevX && prevZ && lifecycle !== LifecycleState.DEAD && lifecycle !== LifecycleState.DYING) {
      const dx = x - prevX[i];
      const dz = z - prevZ[i];
      const dist = Math.hypot(dx, dz);
      if (dist > maxDisplacement) maxDisplacement = dist;
      if (dist > maxDisplacementPerTick) teleports++;
    }
  }
  return { nonFiniteCount, outOfBoundsCount, maxDisplacement, teleports };
}

/**
 * (a) Invalid / malformed command & payload injection rejection.
 */
export function probeCommandInjection(seed: number): RedTeamProbeResult {
  const base = makeMinimalValidScenario(seed);
  const badStance = structuredClone(base) as unknown as Record<string, unknown>;
  (badStance.formations as Record<string, unknown>[])[0].stance = 'teleport_kill_all';

  const protoInject = JSON.parse(
    JSON.stringify(base).replace('{', '{"__proto__":{"polluted":true},'),
  ) as unknown;

  const badCount = structuredClone(base) as unknown as Record<string, unknown>;
  (badCount.formations as Record<string, unknown>[])[0].count = 999_999;

  const badArmy = structuredClone(base) as unknown as Record<string, unknown>;
  (badArmy.formations as Record<string, unknown>[])[0].armyId = 7;

  const checks = [
    { name: 'badStance', ok: !validateScenario(badStance).ok },
    { name: 'protoPollutionKey', ok: !validateScenario(protoInject).ok },
    { name: 'excessAgentCount', ok: !validateScenario(badCount).ok },
    { name: 'invalidArmyId', ok: !validateScenario(badArmy).ok },
  ];
  const passed = checks.every((c) => c.ok);
  return {
    id: 'RT-A-CMD-INJ',
    name: 'Invalid/malformed command & schema injection rejection',
    category: 'command_injection',
    passed,
    details: checks.map((c) => `${c.name}=${c.ok ? 'REJECTED' : 'ACCEPTED'}`).join(', '),
    evidence: Object.fromEntries(checks.map((c) => [c.name, c.ok])),
  };
}

/**
 * (b) NaN / Infinity coordinate & parameter guards.
 */
export function probeNanInfinityGuards(seed: number): RedTeamProbeResult {
  const base = makeMinimalValidScenario(seed);
  const nanX = structuredClone(base) as unknown as Record<string, unknown>;
  (nanX.formations as Record<string, unknown>[])[0].x = Number.NaN;

  const infZ = structuredClone(base) as unknown as Record<string, unknown>;
  (infZ.formations as Record<string, unknown>[])[0].z = Number.POSITIVE_INFINITY;

  const negInfFacing = structuredClone(base) as unknown as Record<string, unknown>;
  (negInfFacing.formations as Record<string, unknown>[])[0].facing = Number.NEGATIVE_INFINITY;

  const nanHill = structuredClone(base) as unknown as Record<string, unknown>;
  (nanHill.terrain as Record<string, unknown>).hillHeight = Number.NaN;

  let constructorThrewOnNan = false;
  try {
    // eslint-disable-next-line no-new
    new BattleSimulation(nanX as unknown as ScenarioV1, false);
  } catch {
    constructorThrewOnNan = true;
  }

  const sim = BattleSimulation.forV4(base, false);
  for (let i = 0; i < 40; i++) sim.step(FIXED_DT, false);
  const fin = checkAgentKinematicsFiniteAndBounds(sim);

  const checks = {
    nanXRejected: !validateScenario(nanX).ok,
    infZRejected: !validateScenario(infZ).ok,
    negInfFacingRejected: !validateScenario(negInfFacing).ok,
    nanHillRejected: !validateScenario(nanHill).ok,
    constructorThrewOnNan,
    runtimeAllFinite: fin.nonFiniteCount === 0,
  };
  const passed = Object.values(checks).every(Boolean);
  return {
    id: 'RT-B-NAN-INF',
    name: 'NaN/Infinity coordinate & parameter guards',
    category: 'nan_infinity_guard',
    passed,
    details: `nonFiniteRuntime=${fin.nonFiniteCount}; schemaRejected=${
      checks.nanXRejected && checks.infZRejected && checks.negInfFacingRejected && checks.nanHillRejected
    }`,
    evidence: checks,
  };
}

/**
 * (c) Out-of-bounds crossing / teleportation rejection.
 */
export function probeBoundsAndTeleport(seed: number): RedTeamProbeResult {
  const base = makeMinimalValidScenario(seed);
  const oob = structuredClone(base) as unknown as Record<string, unknown>;
  (oob.formations as Record<string, unknown>[])[0].x = 50_000;

  const oobNeg = structuredClone(base) as unknown as Record<string, unknown>;
  (oobNeg.formations as Record<string, unknown>[])[1].z = -50_000;

  const oobRejected = !validateScenario(oob).ok && !validateScenario(oobNeg).ok;

  const sim = BattleSimulation.forV4(base, false);
  const prevX = new Float32Array(sim.agentCount);
  const prevZ = new Float32Array(sim.agentCount);
  let maxDisp = 0;
  let totalTeleports = 0;
  let totalOob = 0;
  let totalNonFinite = 0;

  for (let t = 0; t < 40; t++) {
    for (let i = 0; i < sim.agentCount; i++) {
      prevX[i] = sim.kinematicsA[i * 4];
      prevZ[i] = sim.kinematicsA[i * 4 + 2];
    }
    sim.step(FIXED_DT, false);
    const res = checkAgentKinematicsFiniteAndBounds(sim, prevX, prevZ, 4.0);
    if (res.maxDisplacement > maxDisp) maxDisp = res.maxDisplacement;
    totalTeleports += res.teleports;
    totalOob += res.outOfBoundsCount;
    totalNonFinite += res.nonFiniteCount;
  }

  const passed = oobRejected && totalTeleports === 0 && totalOob === 0 && totalNonFinite === 0;
  return {
    id: 'RT-C-BOUNDS',
    name: 'Out-of-bounds placement & teleportation guard',
    category: 'bounds_teleport',
    passed,
    details: `oobRejected=${oobRejected}, maxDisp=${maxDisp.toFixed(4)}, teleports=${totalTeleports}, oobAgents=${totalOob}`,
    evidence: {
      oobRejected,
      maxDisplacementPerTick: Number(maxDisp.toFixed(6)),
      teleports: totalTeleports,
      outOfBoundsAgents: totalOob,
      nonFiniteAgents: totalNonFinite,
    },
  };
}

/**
 * (d) Conservation audit across combat ticks (no phantom troops, HP bounds, ammo monotonic).
 */
export function probeConservation(seed: number, ticks = 80): RedTeamProbeResult {
  const scenario = makeMinimalValidScenario(seed);
  const sim = BattleSimulation.forV4(scenario, false);
  const prevAmmo = new Uint16Array(sim.ammo);
  let allViolations: string[] = [];
  let initialAmmo = 0;
  for (let i = 0; i < prevAmmo.length; i++) initialAmmo += prevAmmo[i];

  for (let t = 0; t < ticks; t++) {
    sim.step(FIXED_DT, false);
    const audit = auditConservation(sim, prevAmmo);
    if (!audit.ok) {
      allViolations = allViolations.concat(audit.violations.slice(0, 3));
      if (allViolations.length >= 10) break;
    }
    prevAmmo.set(sim.ammo);
  }
  const finalAudit = auditConservation(sim, prevAmmo);
  const passed = allViolations.length === 0 && finalAudit.ok;
  return {
    id: 'RT-D-CONSERV',
    name: 'Conservation audit (troops, HP, ammo monotonicity)',
    category: 'conservation',
    passed,
    details: passed
      ? `ok across ${ticks} ticks: alive=${finalAudit.totalAlive}, deaths=${finalAudit.totalDeaths}, initial=${finalAudit.totalInitial}, ammo=${initialAmmo}->${finalAudit.totalAmmo}`
      : `violations: ${allViolations.join('; ')}`,
    evidence: {
      ticks,
      totalInitial: finalAudit.totalInitial,
      totalAlive: finalAudit.totalAlive,
      totalDeaths: finalAudit.totalDeaths,
      initialAmmo,
      finalAmmo: finalAudit.totalAmmo,
      violationCount: allViolations.length,
    },
  };
}

/**
 * (e) RNG seed isolation across concurrent simulations and PRNG instances.
 */
export function probeRngIsolation(seedA: number, seedB: number): RedTeamProbeResult {
  const rng1 = new SeededRng(seedA);
  const rng2 = new SeededRng(seedA);
  const rngOther = new SeededRng(seedB);

  let prngExactMatch = true;
  let prngDiverged = false;
  for (let i = 0; i < 64; i++) {
    const a = rng1.next();
    const other = rngOther.next();
    const b = rng2.next();
    if (a !== b) prngExactMatch = false;
    if (a !== other) prngDiverged = true;
  }

  const sim1 = BattleSimulation.forV4(makeMinimalValidScenario(seedA), false);
  const simOther = BattleSimulation.forV4(makeMinimalValidScenario(seedB), false);
  const sim2 = BattleSimulation.forV4(makeMinimalValidScenario(seedA), false);

  // Interleave stepping with a different-seed simulation to verify zero shared mutable state.
  for (let t = 0; t < 40; t++) {
    sim1.step(FIXED_DT, false);
    simOther.step(FIXED_DT, false);
    sim2.step(FIXED_DT, false);
  }
  const d1 = sim1.getStateDigest();
  const d2 = sim2.getStateDigest();
  const dOther = simOther.getStateDigest();
  const simsIsolated = d1 === d2;
  const passed = prngExactMatch && prngDiverged && simsIsolated;
  return {
    id: 'RT-E-RNG-ISO',
    name: 'RNG seed isolation across concurrent simulations',
    category: 'rng_isolation',
    passed,
    details: `prngMatch=${prngExactMatch}, prngDiverged=${prngDiverged}, interleavedDigestMatch=${simsIsolated} (${d1})`,
    evidence: {
      prngExactMatch,
      prngDiverged,
      simsIsolated,
      digestA1: d1,
      digestA2: d2,
      digestB: dOther,
    },
  };
}

export function runAllRedTeamProbes(seedA = 104_000_001, seedB = 104_000_002): RedTeamProbeResult[] {
  return [
    probeCommandInjection(seedA),
    probeNanInfinityGuards(seedA),
    probeBoundsAndTeleport(seedA),
    probeConservation(seedA),
    probeRngIsolation(seedA, seedB),
  ];
}
