import { readFileSync, writeFileSync } from 'node:fs';
import { getPresetById, parseScenarioJson, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, FIXED_DT, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';

const arg = (name: string) =>
  process.argv
    .find((s) => s.startsWith('--' + name + '='))
    ?.split('=')
    .slice(1)
    .join('=');
const input = arg('input'),
  file = arg('out'),
  maxTicks = Number(arg('ticks') ?? 24000);
const base = getPresetById(arg('preset') ?? 'benchmark_10k')!;
if (!arg('preset'))
  base.terrain = {
    preset: 'hilltop_fortress',
    size: 'large',
    seed: 10000,
    hillHeight: 0.7,
    forestDensity: 0.2,
    riverWidth: 0,
    fortificationStrength: 1,
  };
const scenario: ScenarioV1 = input ? parseScenarioJson(readFileSync(input, 'utf8')).value! : base;
if (!scenario || !Number.isSafeInteger(maxTicks) || maxTicks < 1) throw Error('Invalid scenario or duration');
const sim = new BattleSimulation(scenario, false);
const previous = sim.formations.map(() => -1);
const events: Record<string, number> = {};
const snapshots = [];
const round = (v: number) => Math.round(v * 10) / 10;
const percentile = (list: number[], p: number) =>
  round(list.sort((a, b) => a - b)[Math.max(0, Math.ceil(list.length * p) - 1)] ?? 0);
let switches = 0,
  changes = 0;
const columns = sim.formations.map((f) => f.colsEff);
const sample = () => {
  let active = 0,
    routing = 0,
    edge = 0,
    routingEdge = 0,
    separated = 0,
    collapsed = 0,
    split = 0;
  let entirelyStuck = 0;
  const deviations: number[] = [],
    lags: number[] = [],
    cohesions: number[] = [];
  const forms = sim.formations.map((f) => {
    const alive: number[] = [];
    let x = 0,
      z = 0,
      moving = 0,
      nearEdge = 0,
      maxX = -Infinity,
      minX = Infinity,
      maxZ = -Infinity,
      minZ = Infinity;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      const k = i * 4,
        px = sim.kinematicsA[k],
        pz = sim.kinematicsA[k + 1];
      const state = unpackLifecycle(sim.identityPacked[i]);
      const margin = Math.min(sim.terrain.halfW - Math.abs(px), sim.terrain.halfD - Math.abs(pz));
      if (!Number.isFinite(margin)) throw Error('Non-finite position');
      if (state === LifecycleState.ROUTING) {
        routing++;
        if (margin < 10) routingEdge++;
        continue;
      }
      if (state !== LifecycleState.ALIVE) continue;
      active++;
      alive.push(i);
      if (margin < 10) {
        edge++;
        nearEdge++;
      }
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minZ = Math.min(minZ, pz);
      maxZ = Math.max(maxZ, pz);
      moving += Number(sim.kinematicsA[k + 2] ** 2 + sim.kinematicsA[k + 3] ** 2 > 0.2);
      x += px;
      z += pz;
    }
    if (!alive.length) return { id: f.id, n: 0, routing: f.routingCount };
    x /= alive.length;
    z /= alive.length;
    const lag = Math.hypot(f.anchorX - x, f.anchorZ - z);
    const radius = 0.5 * Math.hypot(f.width, f.depth);
    const distances = alive.map((i) =>
      Math.hypot(sim.kinematicsA[4 * i] - x, sim.kinematicsA[4 * i + 1] - z),
    );
    let isolated = 0;
    for (const d of distances) {
      if (d > radius + 18) {
        separated++;
        isolated++;
      }
      deviations.push(Math.max(0, d - radius));
    }
    if (isolated > 0.1 * alive.length) split++;
    if (f.cohesion < 0.1) collapsed++;
    if (!moving) entirelyStuck++;
    lags.push(lag);
    cohesions.push(f.cohesion);
    return {
      id: f.id,
      n: alive.length,
      x: round(x),
      z: round(z),
      width: round(maxX - minX),
      depth: round(maxZ - minZ),
      lag: round(lag),
      cohesion: round(f.cohesion),
      cols: f.colsEff,
      p95: percentile(distances, 0.95),
      isolated,
      nearEdge,
      moving,
      target: f.targetFormationIdx,
    };
  });
  const row = {
    sec: sim.tick * FIXED_DT,
    active,
    routing,
    edge,
    routingEdge,
    separated,
    split,
    collapsed,
    entirelyStuck,
    excessP95: percentile(deviations, 0.95),
    lagP95: percentile(lags, 0.95),
    cohesionMedian: percentile(cohesions, 0.5),
    switches,
    changes,
  };
  if (sim.tick % 600 === 0 || sim.tick < 600 || sim.winnerArmyId >= 0 || sim.tick === maxTicks) {
    console.log(JSON.stringify(row));
    if (arg('detail')) console.log('FORMATIONS', JSON.stringify(forms));
  }
  snapshots.push(row);
};
sample();
const began = performance.now();
while (sim.tick < maxTicks && sim.winnerArmyId < 0) {
  sim.step(FIXED_DT, false);
  if (sim.tick === 1 || sim.tick % 5 === 0) {
    for (const f of sim.formations) {
      if (previous[f.index] >= 0 && f.targetFormationIdx >= 0 && previous[f.index] !== f.targetFormationIdx)
        switches++;
      previous[f.index] = f.targetFormationIdx;
      if (columns[f.index] !== f.colsEff) changes++;
      columns[f.index] = f.colsEff;
    }
    for (const e of sim.consumeEvents()) events[e.type] = (events[e.type] ?? 0) + 1;
  }
  if (sim.tick % 200 === 0 || sim.tick === maxTicks || sim.winnerArmyId >= 0) sample();
}
const result = {
  fixture: scenario.id,
  seed: scenario.seed,
  terrain: scenario.terrain,
  maxTicks,
  ticks: sim.tick,
  wallSeconds: round((performance.now() - began) / 1e3),
  winner: sim.winnerArmyId,
  events,
  fingerprint: sim.getStateHash(),
};
console.log(result);
if (file) writeFileSync(file, JSON.stringify({ ...result, snapshots }, null, 2) + '\n');
