import os from 'node:os';
import { COMMAND_STYLES, DEFAULT_ASSUMPTIONS, getPresetById, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, FIXED_DT } from '@battlelab/simulation-core';

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { MAX_PROJECTILES } from '@battlelab/simulation-core';

function makeScaledScenario(agentCount: number): ScenarioV1 {
  if (agentCount > 10000 && !process.argv.includes('--dense')) {
    const scenario = getPresetById('benchmark_10k')!;
    scenario.id = 'scaled_' + agentCount;
    scenario.name = 'Scaled Clash of Empires';
    let remaining = agentCount;
    for (const f of scenario.formations) {
      f.count = Math.floor(f.count * agentCount/10000);
      remaining -= f.count;
    }
    scenario.formations[0].count += remaining;
    return scenario;
  }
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
      {
        id: 0,
        name: 'Army Alpha',
        factionId: 'roman_republic',
        primaryColor: '#a62626',
        secondaryColor: '#d4af37',
      },
      {
        id: 1,
        name: 'Army Beta',
        factionId: 'classical_greece',
        primaryColor: '#255c8a',
        secondaryColor: '#c9a66b',
      },
    ],
    formations: [
      {
        id: 'a0_1',
        name: 'A0 Sword W',
        armyId: 0,
        unitType: 'sword_cohort',
        count: perFormation + rem,
        x: -45,
        z: 65,
        facing: Math.PI,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'a0_2',
        name: 'A0 Sword E',
        armyId: 0,
        unitType: 'sword_cohort',
        count: perFormation,
        x: 45,
        z: 65,
        facing: Math.PI,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'a0_3',
        name: 'A0 Archers',
        armyId: 0,
        unitType: 'archers',
        count: perFormation,
        x: 0,
        z: 115,
        facing: Math.PI,
        shape: 'loose',
        stance: 'skirmish',
      },
      {
        id: 'a0_4',
        name: 'A0 Cavalry',
        armyId: 0,
        unitType: 'cavalry',
        count: perFormation,
        x: -110,
        z: 75,
        facing: Math.PI,
        shape: 'wedge',
        stance: 'charge',
      },
      {
        id: 'a1_1',
        name: 'A1 Spear W',
        armyId: 1,
        unitType: 'spear_phalanx',
        count: perFormation,
        x: -45,
        z: -65,
        facing: 0,
        shape: 'phalanx',
        stance: 'advance',
      },
      {
        id: 'a1_2',
        name: 'A1 Spear E',
        armyId: 1,
        unitType: 'spear_phalanx',
        count: perFormation,
        x: 45,
        z: -65,
        facing: 0,
        shape: 'phalanx',
        stance: 'advance',
      },
      {
        id: 'a1_3',
        name: 'A1 Archers',
        armyId: 1,
        unitType: 'archers',
        count: perFormation,
        x: 0,
        z: -115,
        facing: 0,
        shape: 'loose',
        stance: 'skirmish',
      },
      {
        id: 'a1_4',
        name: 'A1 Cavalry',
        armyId: 1,
        unitType: 'cavalry',
        count: perFormation,
        x: 110,
        z: -75,
        facing: 0,
        shape: 'wedge',
        stance: 'charge',
      },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

const args = process.argv.slice(2);
const quick = args.includes('--quick');
function option(key: string, fallback: string) {
  return args.find((a) => a.startsWith('--' + key + '='))?.split('=')[1] ?? fallback;
}
function integer(value: string, limit: number) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > limit) throw new Error('Invalid benchmark argument ' + value);
  return n;
}
const sizes = option('sizes', quick ? '1000' : '1000,10000,20000,30000')
  .split(',')
  .map((n) => integer(n, 30000));
const repeats = integer(option('repeat', quick ? '1' : '2'), 50);
const warmup = integer(option('warmup', '10'), 10000);
const windows = option('windows', quick ? '11-130,401-450' : '11-170,401-600,901-1100')
  .split(',')
  .map((pair) => {
    const [start, end] = pair.split('-').map((n) => integer(n, 100000));
    if (!end || start <= warmup || end < start) throw new Error('Invalid window or warmup overlap');
    return { start, end };
  });
const history = args.includes('--history');
const generals = args.includes('--commanders');
const traceTail = args.includes('--trace-tail');
const round = (n: number) => Number(n.toFixed(3));
const rows = [];
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
for (const size of sizes) {
  const scenario = makeScaledScenario(size);
  if (generals) {
    scenario.commanders = { version: 1, sides: [COMMAND_STYLES.Daring, COMMAND_STYLES.Disciplined] };
  }
  for (let run = 1; run <= repeats; run++) {
    const began = performance.now();
    const sim = new BattleSimulation(scenario, history);
    const setupMs = round(performance.now() - began);
    for (let i = 0; i < warmup; i++) sim.step(FIXED_DT, history);
    for (const { start, end } of windows) {
      if (sim.tick >= start) throw new Error('Windows must be ordered and disjoint');
      while (sim.tick < start - 1) sim.step(FIXED_DT, history);
      const before = sim.getPopulationCounts();
      const times: number[] = [];
      const tail: { tick: number; wallMs: number; processCpuMs: number; checkpoint: boolean; order: boolean }[] = [];
      let peakProjectiles = 0,
        saturatedTicks = 0,
        peakEngaged = 0,
        overBudget = 0;
      while (sim.tick < end) {
        // Keep diagnostics outside the step timer. Process CPU includes
        // helper threads and can exceed elapsed time on multicore hosts.
        const previous = traceTail ? process.cpuUsage() : undefined;
        const t = performance.now();
        sim.step(FIXED_DT, history);
        const elapsed = performance.now() - t;
        if (previous) {
          const cpu = process.cpuUsage(previous);
          tail.push({
            tick: sim.tick,
            wallMs: round(elapsed),
            processCpuMs: round((cpu.user + cpu.system) / 1000),
            checkpoint: sim.snapshots.at(-1)?.tick === sim.tick,
            order: sim.orders.some((log) => log.at(-1)?.tick === sim.tick),
          });
        }
        times.push(elapsed);
        if (elapsed > 50) overBudget++;
        peakEngaged = Math.max(
          peakEngaged,
          sim.formations.reduce((sum, f) => sum + f.engagedCount, 0),
        );
        peakProjectiles = Math.max(peakProjectiles, sim.projCount);
        if (sim.projCount === MAX_PROJECTILES) saturatedTicks++;
      }
      times.sort((a, b) => a - b);
      const percentile = (p: number) => round(times[Math.ceil(times.length * p) - 1]);
      const mean = times.reduce((sum, n) => sum + n, 0) / times.length;
      const after = sim.getPopulationCounts();
      const result = {
        fixture: scenario.id,
        seed: scenario.seed,
        size,
        run,
        setupMs,
        ...(generals && {
          constrained: sim.deployment.constrained,
          recentOrders: sim.orders.map((side) => side.map((order) => order.tick)),
        }),
        start,
        end,
        meanMs: round(mean),
        p50: percentile(0.5),
        p95: percentile(0.95),
        p99: percentile(0.99),
        max: percentile(1),
        realtimeFactor: round(50 / mean),
        overBudget,
        ...(traceTail && { slowest: tail.sort((a, b) => b.wallMs - a.wallMs).slice(0, Math.max(5, overBudget)) }),
        before,
        after,
        peakEngaged,
        peakProjectiles,
        saturatedTicks,
        capacity: MAX_PROJECTILES,
        fingerprint: sim.getStateHash(),
        maxRssKiB: process.resourceUsage().maxRSS,
        history: 'historyStats' in sim ? sim.historyStats : undefined,
      };
      rows.push(result);
      console.log(
        size,
        run,
        start,
        end,
        'p95',
        result.p95,
        'ms, losses',
        after.dead - before.dead,
        'peak engaged',
        peakEngaged,
      );
    }
  }
}
const report = JSON.stringify(
  {
    commit,
    node: process.version,
    platform: os.platform(),
    arch: os.arch(),
    cpu: os.cpus()[0].model,
    cores: os.cpus().length,
    warmup,
    history,
    commanders: generals ? ['Daring', 'Disciplined'] : null,
    repeats,
    windows,
    rows,
  },
  null,
  2,
);
const file = option('out', '');
if (file) writeFileSync(file, report + '\n');
if (args.includes('--json')) console.log(report);
