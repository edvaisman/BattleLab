import os from 'node:os';
import {
  DEFAULT_ASSUMPTIONS,
  getPresetById,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, FIXED_DT } from '@battlelab/simulation-core';

interface BenchmarkRow {
  name: string;
  agents: number;
  ticks: number;
  totalMs: number;
  avgStepMs: number;
  p95StepMs: number;
  maxStepMs: number;
  simUpdatesPerSec: number;
  realtimeFactor20Hz: number;
  finalAlive: number;
  stateHash: string;
}

function makeScaledScenario(agentCount: number): ScenarioV1 {
  if (agentCount === 10000) {
    const p = getPresetById('benchmark_10k');
    if (p) return p;
  }
  const perFormation = Math.floor(agentCount / 8);
  const rem = agentCount - perFormation * 8;
  return {
    schemaVersion: 1,
    id: `bench_${agentCount}`,
    name: `Headless Benchmark (${agentCount.toLocaleString()} agents)`,
    description: 'Standardized symmetric combined-arms benchmark scenario.',
    era: 'Benchmark',
    seed: 900000 + agentCount,
    terrain: {
      preset: 'rolling_hills',
      size: agentCount >= 5000 ? 'large' : 'medium',
      seed: 4242,
      hillHeight: 0.45,
      forestDensity: 0.15,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      { id: 0, name: 'Army Alpha', factionId: 'roman_republic', primaryColor: '#a62626', secondaryColor: '#d4af37' },
      { id: 1, name: 'Army Beta', factionId: 'classical_greece', primaryColor: '#255c8a', secondaryColor: '#c9a66b' },
    ],
    formations: [
      { id: 'a0_1', name: 'A0 Sword W', armyId: 0, unitType: 'sword_cohort', count: perFormation + rem, x: -45, z: 65, facing: Math.PI, shape: 'line', stance: 'advance' },
      { id: 'a0_2', name: 'A0 Sword E', armyId: 0, unitType: 'sword_cohort', count: perFormation, x: 45, z: 65, facing: Math.PI, shape: 'line', stance: 'advance' },
      { id: 'a0_3', name: 'A0 Archers', armyId: 0, unitType: 'archers', count: perFormation, x: 0, z: 115, facing: Math.PI, shape: 'loose', stance: 'skirmish' },
      { id: 'a0_4', name: 'A0 Cavalry', armyId: 0, unitType: 'cavalry', count: perFormation, x: -110, z: 75, facing: Math.PI, shape: 'wedge', stance: 'charge' },
      { id: 'a1_1', name: 'A1 Spear W', armyId: 1, unitType: 'spear_phalanx', count: perFormation, x: -45, z: -65, facing: 0, shape: 'phalanx', stance: 'advance' },
      { id: 'a1_2', name: 'A1 Spear E', armyId: 1, unitType: 'spear_phalanx', count: perFormation, x: 45, z: -65, facing: 0, shape: 'phalanx', stance: 'advance' },
      { id: 'a1_3', name: 'A1 Archers', armyId: 1, unitType: 'archers', count: perFormation, x: 0, z: -115, facing: 0, shape: 'loose', stance: 'skirmish' },
      { id: 'a1_4', name: 'A1 Cavalry', armyId: 1, unitType: 'cavalry', count: perFormation, x: 110, z: -75, facing: 0, shape: 'wedge', stance: 'charge' },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

function runBenchCase(scenario: ScenarioV1, ticks: number): BenchmarkRow {
  const sim = new BattleSimulation(scenario, false);
  // Warm up 10 ticks to let JIT optimize hot loops
  for (let w = 0; w < 10; w++) sim.step(FIXED_DT, false);

  const times: number[] = new Array(ticks);
  const startAll = performance.now();
  for (let t = 0; t < ticks; t++) {
    const t0 = performance.now();
    sim.step(FIXED_DT, false);
    times[t] = performance.now() - t0;
  }
  const totalMs = performance.now() - startAll;
  const sorted = [...times].sort((a, b) => a - b);
  const avgStepMs = totalMs / ticks;
  const p95StepMs = sorted[Math.min(ticks - 1, Math.floor(ticks * 0.95))];
  const maxStepMs = sorted[ticks - 1];
  const simUpdatesPerSec = 1000 / Math.max(0.001, avgStepMs);
  const realtimeFactor20Hz = 50 / Math.max(0.001, avgStepMs);
  const pop = sim.getPopulationCounts();

  return {
    name: scenario.name,
    agents: sim.agentCount,
    ticks,
    totalMs: Number(totalMs.toFixed(1)),
    avgStepMs: Number(avgStepMs.toFixed(2)),
    p95StepMs: Number(p95StepMs.toFixed(2)),
    maxStepMs: Number(maxStepMs.toFixed(2)),
    simUpdatesPerSec: Number(simUpdatesPerSec.toFixed(1)),
    realtimeFactor20Hz: Number(realtimeFactor20Hz.toFixed(2)),
    finalAlive: pop.alive,
    stateHash: sim.getStateHash(),
  };
}

const isQuick = process.argv.includes('--quick');
const cases: Array<{ scenario: ScenarioV1; ticks: number }> = isQuick
  ? [{ scenario: makeScaledScenario(1000), ticks: 120 }]
  : [
      { scenario: makeScaledScenario(1000), ticks: 300 },
      { scenario: getPresetById('cannae_inspired')!, ticks: 300 },
      { scenario: makeScaledScenario(5000), ticks: 240 },
      { scenario: makeScaledScenario(10000), ticks: 160 },
    ];

const cpus = os.cpus();
console.log('BattleLab V1 Headless CPU Simulation Benchmark');
console.log(`Node ${process.version} | ${os.platform()} ${os.arch()} | CPU: ${cpus[0]?.model ?? 'unknown'} (${cpus.length} cores)`);
console.log('Fixed timestep: 20 Hz (50.0 ms real-time budget per simulation tick)\n');

const rows: BenchmarkRow[] = [];
for (const c of cases) {
  const r = runBenchCase(c.scenario, c.ticks);
  rows.push(r);
  console.log(
    `${r.name.padEnd(44)} | ${String(r.agents).padStart(6)} agents | avg ${String(r.avgStepMs).padStart(6)} ms | p95 ${String(r.p95StepMs).padStart(6)} ms | ${String(r.simUpdatesPerSec).padStart(6)} ticks/s | ${r.realtimeFactor20Hz}x RT | hash ${r.stateHash}`,
  );
}

if (process.argv.includes('--json')) {
  console.log('\nJSON_RESULT=' + JSON.stringify({ node: process.version, cpu: cpus[0]?.model, cores: cpus.length, rows }));
}
