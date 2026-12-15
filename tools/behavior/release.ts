import { createHash } from 'node:crypto';
import { COMMAND_STYLES, getPresetById } from '@battlelab/scenario-schema';
import { BattleSimulation, LifecycleState, SeededRng, unpackLifecycle } from '@battlelab/simulation-core';

export const fronts = ['intact', 'gaps', 'open'] as const;
export const generals = ['original', 'both', 'custom', 'disciplined'] as const;
export type Trial = {
  preset: 'siege_10k' | 'hilltop_siege';
  generals: (typeof generals)[number];
  front: (typeof fronts)[number];
  seed: number;
};
export const key = (job: Trial) => [job.preset, job.seed, job.generals, job.front].join('/');
export const cap = 24000;
export const presets = ['siege_10k', 'hilltop_siege'] as const;

export function seedSet(n = 64, series = 'fortress/v1/confirm') {
  if (!Number.isSafeInteger(n) || n < 1 || n > 10000) throw Error('Invalid sample size');
  const rng = new SeededRng(series);
  const excluded = presets.map((id) => getPresetById(id)!.seed);
  const seeds = new Set<number>();
  while (seeds.size < n) {
    const seed = rng.int(1, 2147483648);
    if (!excluded.includes(seed)) seeds.add(seed);
  }
  return [...seeds];
}

export function design(seeds: number[] = seedSet(), published = true): Trial[] {
  const cases: Trial[] = [];
  for (const draw of [...(published ? [null] : []), ...seeds]) {
    for (const preset of presets) {
      const seed = draw ?? getPresetById(preset)!.seed;
      for (const g of preset === 'siege_10k' ? generals : (['original'] as const)) {
        for (const front of fronts) cases.push({ preset, generals: g, front, seed });
      }
    }
  }
  return cases;
}

// Apply the test intervention only after the game has placed both armies.
// Zero strength would leave a wall in place in the release terrain generator.
export function prepare(job: Trial) {
  const s = getPresetById(job.preset)!;
  s.seed = job.seed;
  const g = job.generals;
  if (g !== 'original') {
    s.commanders = {
      version: 1,
      sides: [
        g === 'both' || g === 'custom' ? { aggression: 100, creativity: 100, discipline: 50 } : null,
        g === 'both' || g === 'disciplined' ? COMMAND_STYLES.Disciplined : null,
      ],
    };
  }
  const sim = new BattleSimulation(s, false);
  for (const w of sim.terrain.fortifications) {
    if ((job.front === 'open' && w.face === 'front') || (job.front === 'gaps' && [4, 5].includes(w.id))) {
      sim.terrain.damageFortification(w.id, w.hp);
    }
  }
  return sim;
}

export function runRelease(job: Trial, maxTicks = cap) {
  const sim = prepare(job);
  const t = sim.terrain;
  const input = createHash('sha256')
    .update(JSON.stringify(sim.scenario))
    .update(new Uint8Array(t.heights.buffer))
    .update(new Uint8Array(sim.kinematicsA.buffer))
    .digest('hex')
    .slice(0, 20);
  const initial = sim.getArmySummaries().map((a) => a.initial);
  const start = performance.now();
  let breach: number | null = job.front === 'intact' ? null : 0;
  let second = breach,
    entry: number | null = null,
    loss: number | null = null;
  let premature = 0,
    outward = 0,
    edge = 0,
    separated = 0,
    split = 0,
    inside = 0,
    peakInside = 0;
  let low = 0,
    activeGroups = 0,
    lastLoss = 0,
    quiet = 0,
    dead = 0;
  const events = { rout: 0, rally: 0, withdrawal: 0, command: 0 };
  // The pre-opening and first-entry tests inspect every tick. Other peaks
  // sample on whole simulated seconds, with the final tick always included.
  function sample(detail: boolean) {
    let detached = 0,
      splits = 0,
      boundary = 0,
      court = 0,
      deaths = 0;
    for (const f of sim.formations) {
      let n = 0,
        x = 0,
        z = 0;
      const end = f.startAgentIdx + f.initialCount;
      for (let i = f.startAgentIdx; i < end; i++) {
        const l = unpackLifecycle(sim.identityPacked[i]);
        if (l > LifecycleState.ROUTING) {
          if (l !== LifecycleState.WITHDRAWN) deaths++;
          continue;
        }
        const px = sim.kinematicsA[i * 4],
          pz = sim.kinematicsA[i * 4 + 1];
        if (!Number.isFinite(px + pz)) throw Error('Non-finite pose ' + key(job));
        const interior = t.insideFort(px, pz);
        if (breach === null && interior !== (f.armyId === 1)) premature++;
        if (l !== LifecycleState.ALIVE) {
          if (detail && Math.min(t.halfW - Math.abs(px), t.halfD - Math.abs(pz)) < 10) boundary++;
          continue;
        }
        if (interior && f.armyId === 0) court++;
        if (!detail) continue;
        if (!interior && f.armyId === 1) outward++;
        if (Math.min(t.halfW - Math.abs(px), t.halfD - Math.abs(pz)) < 10) boundary++;
        n++;
        x += px;
        z += pz;
      }
      if (!n) continue;
      activeGroups++;
      if (f.cohesion < 0.1) low++;
      const r = 0.5 * Math.hypot(f.width, f.depth) + 18;
      x /= n;
      z /= n;
      let far = 0;
      for (let i = f.startAgentIdx; i < end; i++) {
        if (unpackLifecycle(sim.identityPacked[i]) !== LifecycleState.ALIVE) continue;
        const dx = sim.kinematicsA[i * 4] - x,
          dz = sim.kinematicsA[i * 4 + 1] - z;
        if (dx * dx + dz * dz > r * r) far++;
      }
      detached += far;
      if (far > 0.1 * n) splits++;
    }
    if (deaths && loss === null) loss = sim.tick;
    if (court && entry === null) entry = sim.tick;
    if (detail) {
      if (deaths !== dead) lastLoss = sim.tick;
      if (dead) quiet = Math.max(quiet, sim.tick - lastLoss);
      dead = deaths;
      edge = Math.max(edge, boundary);
      separated = Math.max(separated, detached);
      split = Math.max(split, splits);
      peakInside = Math.max(peakInside, court);
      inside = court;
    }
  }
  sample(true);
  while (sim.tick < maxTicks && sim.winnerArmyId === -1) {
    sim.step(undefined, false);
    if (sim.recentEvents.length)
      for (const e of sim.consumeEvents()) {
        if (e.type === 'breach') {
          if (breach === null) breach = e.tick;
          else if (second === null) second = e.tick;
        }
        if (e.type === 'rout' || e.type === 'rally' || e.type === 'withdrawal' || e.type === 'command')
          events[e.type]++;
      }
    const detail = sim.tick % 20 === 0 || sim.tick === maxTicks || sim.winnerArmyId >= 0;
    if (detail || entry === null || loss === null || breach === null) sample(detail);
  }
  const ms = Math.round(performance.now() - start);
  const sides = sim.getArmySummaries().map((a) => [a.fighting, a.routing, a.withdrawn, a.casualties]);
  if (sides.some((s, i) => s.reduce((a, b) => a + b) !== initial[i]) || dead !== sides[0][3] + sides[1][3])
    throw Error('Accounting failure ' + key(job));
  return {
    ...job,
    input,
    ticks: sim.tick,
    winner: sim.winnerArmyId,
    breach,
    second,
    entry,
    loss,
    peakInside,
    inside,
    premature,
    edge,
    separated,
    split,
    low,
    activeGroups,
    outward,
    quiet,
    ...events,
    sides,
    hud: sim.getStateHash(),
    digest: sim.getStateDigest(),
    ms,
  };
}
export type ReleaseResult = ReturnType<typeof runRelease>;
