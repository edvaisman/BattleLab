import { createHash } from 'node:crypto';
import { getPresetById } from '@battlelab/scenario-schema';
import { BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import { cap, fronts, key, prepare, presets, seedSet, type Trial } from './release.js';

export type Observation = Trial & { hold: boolean };
export const label = (j: Observation) => key(j) + (j.hold ? '/hold' : '/normal');
export const authored = (j: Trial) => j.seed === getPresetById(j.preset)!.seed;
export const saveTrack = (j: Trial) => authored(j) && j.preset === 'siege_10k';
export const series = 'fortress/v1/occupancy';

export function observationDesign() {
  const list: Observation[] = [];
  for (const draw of [null, ...seedSet(8, series)]) {
    for (const preset of presets) {
      const seed = draw ?? getPresetById(preset)!.seed;
      for (const front of fronts) list.push({ seed, preset, front, hold: false, generals: 'original' });
      if (preset === 'siege_10k') {
        if (draw === null) list.push({ seed, preset, front: 'intact', generals: 'both', hold: false });
        for (const front of fronts) list.push({ seed, preset, front, hold: true, generals: 'original' });
      }
    }
  }
  for (const front of fronts)
    list.push({ seed: seedSet(1)[0], preset: 'siege_10k', front, hold: false, generals: 'original' });
  return list;
}

function layout(sim: BattleSimulation) {
  return createHash('sha256')
    .update(new Uint8Array(sim.terrain.heights.buffer))
    .update(new Uint8Array(sim.kinematicsA.buffer))
    .update(new Uint8Array(sim.kinematicsB.buffer))
    .update(JSON.stringify(sim.terrain.fortifications))
    .digest('hex')
    .slice(0, 24);
}
export function prepareObservation(j: Observation) {
  const ref = prepare(j);
  if (!j.hold) return ref;
  if (j.preset !== 'siege_10k' || j.generals !== 'original') throw Error('Invalid order variant');
  const s = getPresetById(j.preset)!;
  s.seed = j.seed;
  const changes = s.formations.filter((f) => f.armyId === 1 && f.stance === 'advance');
  if (changes.length !== 6) throw Error('Changed reference preset');
  for (const f of changes) f.stance = 'hold';
  const sim = new BattleSimulation(s, false);
  for (const w of ref.terrain.fortifications)
    if (w.breached) sim.terrain.damageFortification(w.id, sim.terrain.fortifications[w.id].hp);
  if (layout(sim) !== layout(ref) || sim.rng.getState() !== ref.rng.getState())
    throw Error('Order variant changed starting state');
  return sim;
}

// Two signed little-endian deltas per individual, quantized to half a game
// unit. A missing actor is -32768. 16384 added to dx means it is routing.
// The per-agent index never changes. Playback uses no reconstructed motion.
export function trackRecorder(sim: BattleSimulation) {
  const frames: Buffer[] = [];
  const previous = new Int16Array(2 * sim.agentCount);
  const samples: { tick: number; active: number[]; inside: number[]; gaps: number[] }[] = [];
  const info = {
    size: [sim.terrain.width, sim.terrain.depth],
    walls: sim.terrain.fortifications.map((w) => [w.x0, w.z0, w.x1, w.z1]),
    groups: sim.formations.map((g) => ({
      name: g.name,
      side: g.armyId,
      first: g.startAgentIdx,
      count: g.initialCount,
    })),
    agents: sim.agentCount,
    samples,
  };
  function record(active: number[], inside: number[]) {
    const chunk = Buffer.alloc(sim.agentCount * 4);
    for (let i = 0; i < sim.agentCount; i++) {
      const life = unpackLifecycle(sim.identityPacked[i]);
      if (life > LifecycleState.ROUTING) {
        chunk.writeInt16LE(-32768, 4 * i);
        continue;
      }
      const x = Math.round(2 * sim.kinematicsA[4 * i]),
        z = Math.round(2 * sim.kinematicsA[4 * i + 1]);
      chunk.writeInt16LE(x - previous[2 * i] + (life === LifecycleState.ROUTING ? 16384 : 0), 4 * i);
      chunk.writeInt16LE(z - previous[2 * i + 1], 4 * i + 2);
      previous[2 * i] = x;
      previous[2 * i + 1] = z;
    }
    frames.push(chunk);
    samples.push({
      tick: sim.tick,
      active,
      inside,
      gaps: sim.terrain.fortifications.filter((w) => w.breached).map((w) => w.id),
    });
  }
  return { record, info, frames };
}

export function observeOccupancy(job: Observation, track = saveTrack(job), limit = cap) {
  const sim = prepareObservation(job);
  const input = layout(sim);
  const recorder = track ? trackRecorder(sim) : null;
  const initial = sim.getArmySummaries().map((s) => s.initial);
  let finish = '',
    maxOutside = 0,
    peakVisitors = 0,
    end = [0, 0],
    last = -1,
    lastRun = -1,
    longest = 0,
    firstMajority: number | null = null;
  function sample(final = false) {
    const active = [0, 0],
      inside = [0, 0];
    for (const f of sim.formations)
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(sim.identityPacked[i]) !== LifecycleState.ALIVE) continue;
        active[f.armyId]++;
        if (sim.terrain.insideFort(sim.kinematicsA[4 * i], sim.kinematicsA[4 * i + 1])) inside[f.armyId]++;
      }
    maxOutside = Math.max(maxOutside, active[1] - inside[1]);
    peakVisitors = Math.max(peakVisitors, inside[0]);
    end = inside;
    if (inside[0] > inside[1] && inside[0] >= initial[0] * 0.05) {
      if (lastRun < 0) lastRun = sim.tick;
      longest = Math.max(longest, sim.tick - lastRun);
      if (firstMajority === null && longest >= 300) firstMajority = sim.tick;
    } else lastRun = -1;
    if (final || sim.tick % 40 === 0) recorder?.record(active, inside);
    last = sim.tick;
  }
  sample();
  while (sim.winnerArmyId === -1 && sim.tick < limit) {
    sim.step(undefined, false);
    if (sim.recentEvents.length)
      for (const e of sim.consumeEvents()) if (e.type === 'victory') finish = e.message;
    if (sim.tick % 20 === 0 || sim.winnerArmyId >= 0 || sim.tick === limit)
      sample(sim.winnerArmyId >= 0 || sim.tick === limit);
  }
  if (last !== sim.tick || (sim.winnerArmyId !== -1 && !finish))
    throw Error('Missing final sample or decision');
  const sides = sim.getArmySummaries().map((s) => [s.fighting, s.routing, s.withdrawn, s.casualties]);
  const remaining = sim.formations
    .filter((f) => f.aliveCount && !f.isRouting)
    .map((f) => ({
      id: f.index,
      side: f.armyId,
      active: f.aliveCount,
      stance: f.stance,
      phase: f.movement.phase,
      target: f.targetFormationIdx,
      idleTicks: sim.tick - f.movement.progressTick,
      center: [Math.round(f.centroidX), Math.round(f.centroidZ)],
    }));
  const summary = {
    ...job,
    input,
    ticks: sim.tick,
    winner: sim.winnerArmyId,
    end,
    maxOutside,
    peakVisitors,
    longest,
    firstMajority,
    sides,
    remaining,
    finish,
    digest: sim.getStateDigest(),
  };
  return { summary, recorder };
}
export type Occupancy = ReturnType<typeof observeOccupancy>['summary'];
