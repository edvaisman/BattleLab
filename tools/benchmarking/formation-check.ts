import { readFileSync, writeFileSync } from 'node:fs';
import {
  COMMAND_STYLES,
  getPresetById,
  parseScenarioJson,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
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
const verify = process.argv.includes('--verify');
if (process.argv.includes('--commanders')) {
  scenario.commanders = { version: 1, sides: [COMMAND_STYLES.Daring, COMMAND_STYLES.Disciplined] };
}
if (process.argv.includes('--river')) {
  scenario.terrain = {
    ...scenario.terrain,
    preset: 'river_crossing',
    riverWidth: 0.55,
    fortificationStrength: 0,
  };
}
if (arg('seed')) scenario.seed = Number(arg('seed'));
const sim = new BattleSimulation(scenario, false);
const peaks = { edge: 0, routingEdge: 0, separated: 0, split: 0, lagP95: 0, collapsed: 0 };
const transitions = new Map<number, { x: number; z: number; tick: number }>();
const retreats: Array<{ id: string; result: string; seconds: number; distance: number }> = [];
let longestQuiet = 0,
  lastLoss = 0,
  losses = 0,
  firstLoss = 0;
const totals = () => sim.getPopulationCounts();
const previous = sim.formations.map(() => -1);
const events: Record<string, number> = {};
const perimeter = sim.terrain.enclosure
  ? {
      segments: sim.terrain.fortifications.length,
      firstOpeningSec: null as number | null,
      firstEntrySec: null as number | null,
      wrongSideBeforeOpening: 0,
      peakAttackersInCourtyard: 0,
    }
  : undefined;
const snapshots: Record<string, number>[] = [];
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
  let entirelyStuck = 0,
    inCourt = 0;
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
      if (perimeter && (state === LifecycleState.ALIVE || state === LifecycleState.ROUTING)) {
        const inside = sim.terrain.insideFort(px, pz);
        if (inside && f.armyId === 0) inCourt++;
        if (perimeter.firstOpeningSec === null && inside !== (f.armyId === 1))
          perimeter.wrongSideBeforeOpening++;
      }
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
      anchor: [round(f.anchorX), round(f.anchorZ)],
      goal: [round(f.movement.goalX), round(f.movement.goalZ)],
      gate: [
        f.movement.gateSide,
        round(f.movement.gateX),
        round(f.movement.gateZ),
        round(f.movement.gateHalf),
      ],
      next: [round(f.movement.nextX), round(f.movement.nextZ)],
      phase: f.movement.phase,
      mismatch: round(f.movement.mismatch),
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
  if (perimeter) {
    if (inCourt && perimeter.firstEntrySec === null) perimeter.firstEntrySec = sim.tick * FIXED_DT;
    perimeter.peakAttackersInCourtyard = Math.max(inCourt, perimeter.peakAttackersInCourtyard);
  }
  const pop = totals();
  if (
    active + routing + pop.withdrawn !== pop.alive ||
    pop.alive + pop.dead !== sim.agentCount ||
    routing !== pop.routing
  )
    throw Error('Incorrect lifecycle accounting at tick ' + sim.tick);
  if (pop.dead !== losses) {
    if (!firstLoss) firstLoss = sim.tick;
    lastLoss = sim.tick;
    losses = pop.dead;
  }
  if (firstLoss) longestQuiet = Math.max(longestQuiet, sim.tick - lastLoss);
  const row = {
    sec: sim.tick * FIXED_DT,
    withdrawn: pop.withdrawn,
    dead: pop.dead,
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
  if (
    sim.tick % Number(arg('detailEvery') ?? 600) === 0 ||
    sim.tick < 600 ||
    sim.winnerArmyId >= 0 ||
    sim.tick === maxTicks
  ) {
    console.log(JSON.stringify(row));
    if (arg('detail')) console.log('FORMATIONS', JSON.stringify(forms));
  }
  if (sim.tick > 0)
    for (const k of Object.keys(peaks) as (keyof typeof peaks)[]) peaks[k] = Math.max(peaks[k], row[k]);
  if (sim.tick % 200 === 0 || sim.tick === maxTicks || sim.winnerArmyId >= 0) snapshots.push(row);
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
    for (const e of sim.consumeEvents()) {
      events[e.type] = (events[e.type] ?? 0) + 1;
      if (e.type === 'breach' && perimeter && perimeter.firstOpeningSec === null)
        perimeter.firstOpeningSec = e.tick * FIXED_DT;
      if (e.type === 'rout') transitions.set(e.formationIndex, { x: e.x, z: e.z, tick: e.tick });
      else if (e.type === 'rally' || e.type === 'withdrawal') {
        const start = transitions.get(e.formationIndex);
        if (!start) throw Error('Missing retreat origin');
        retreats.push({
          id: sim.formations[e.formationIndex].id,
          result: e.type,
          seconds: (e.tick - start.tick) * FIXED_DT,
          distance: round(Math.hypot(e.x - start.x, e.z - start.z)),
        });
        transitions.delete(e.formationIndex);
      }
    }
  }
  if (sim.tick % 20 === 0 || sim.tick === maxTicks || sim.winnerArmyId >= 0) sample();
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
  perimeter,
  commanders: scenario.commanders ?? null,
  sampleSeconds: 1,
  peaks,
  firstLossSec: firstLoss * FIXED_DT,
  longestQuietSec: longestQuiet * FIXED_DT,
  switches,
  changes,
  survivors: sim.getArmySummaries(),
  retreats,
  fingerprint: sim.getStateHash(),
};
console.log({ ...result, retreats: undefined, survivors: undefined });
if (file) writeFileSync(file, JSON.stringify({ ...result, snapshots }, null, 2) + '\n');
if (verify) {
  const issues = [];
  if (![0, 1].includes(result.winner) || !firstLoss || result.events.victory !== 1)
    issues.push('no decisive result');
  if (
    perimeter &&
    (perimeter.firstOpeningSec === null ||
      perimeter.firstEntrySec === null ||
      perimeter.firstEntrySec < perimeter.firstOpeningSec ||
      perimeter.wrongSideBeforeOpening)
  )
    issues.push('fortress bypassed or never entered');
  if (peaks.edge || peaks.routingEdge) issues.push('edge camping');
  if (peaks.separated > sim.agentCount * 0.005 || peaks.split > 0) issues.push('formations dispersed');
  if (peaks.lagP95 > 24) issues.push('guide left its ranks');
  if (switches > sim.formations.length * 6) issues.push('unstable objectives');
  if (result.longestQuietSec > 90) issues.push('battle stalled after contact');
  if (issues.length) throw Error(issues.join(', '));
}
