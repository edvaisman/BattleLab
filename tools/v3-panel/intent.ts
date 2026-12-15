// Offline only. Keep the scenario, world and tick loop identical across revisions.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Recorder, reviewHTML } from '@battlelab/analytics';
import { AnimClipId, BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import {
  createMission,
  getPresetById,
  missionVariant,
  RULES_REVISION,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { allSpace } from './paired-space.js';
import { spaceSample, type SpaceRow } from './space.js';
import { Audit } from '../v3-lab/audit.js';

const { values: v } = parseArgs({
  options: {
    out: { type: 'string' },
    html: { type: 'string' },
    positions: { type: 'string' },
    space: { type: 'string' },
    places: { type: 'boolean' },
    reference: { type: 'string' },
    seed: { type: 'string' },
    commanders: { type: 'boolean' },
    check: { type: 'boolean' },
    verify: { type: 'boolean' },
  },
});
assert(!v.places || v.positions, '--places requires --positions');
assert(v.out || v.verify, 'Supply --out file.json or --verify');
assert(!v.verify || !v.commanders, 'The live behavior check is for the eight-minute public game.');
const raw = v.commanders ? createMission('grand') : missionVariant(getPresetById('siege_10k')!);
raw.mission!.revision = v.commanders ? 4 : 7;
if (v.commanders)
  raw.commanders = {
    version: 1,
    sides: [
      { aggression: 95, creativity: 90, discipline: 25 },
      { aggression: 15, creativity: 35, discipline: 85 },
    ],
  };
if (v.seed !== undefined) {
  assert(!v.verify && !v.commanders, 'Use the baseline seed for verification and the commander control');
  raw.seed = Number(v.seed);
  assert(
    Number.isSafeInteger(raw.seed) && String(raw.seed) === v.seed && raw.seed >= 0 && raw.seed <= 2147483647,
    'Invalid seed',
  );
}
const setup = validateScenario(raw).value;
assert(setup?.mission);
if (v.reference) assert.deepEqual(setup, parseScenarioJson(readFileSync(v.reference, 'utf8')).value);
assert.deepEqual(parseScenarioJson(serializeScenario(setup)).value, setup);
const w = new BattleSimulation(setup, false),
  audit = new Audit(w),
  rec = v.html ? new Recorder(w) : null;
const m = w.mission!,
  state = m.current,
  groups = state.groups,
  zone = state.score.zones[0];
const round = (x: number) => Math.round(x * 100) / 100;
const people = w.formations.map((f, i) => ({
  id: i,
  name: f.name,
  side: f.armyId,
  role: groups[i].profile.role,
  specialist: ['relay', 'support'].includes(groups[i].profile.role),
  n: f.initialCount,
  arrived: 0,
  inner: 0,
  peakGate: 0,
  gateSeconds: 0,
  firstPlay: 0,
  firstVisit: 0,
  samples: 0,
  formed: 0,
  error: 0,
  blocked: 0,
  guardPose: 0,
  closePose: 0,
  reforms: 0,
  joined: 0,
  timeout: 0,
  durable: 0,
  cut: 0,
  releasedAt: 0,
  spent: 0,
  close: 0,
}));
const visited = new Uint8Array(w.agentCount),
  insideCore = new Uint8Array(w.agentCount);
// Optional exact stills for the offline comparison. These are display
// coordinates and the public scoreboard, never restorable world state.
const stills: unknown[] = [];
const rows: SpaceRow[] = [];
const measure = !!(v.space || v.verify);
const marks = [8358, 9590],
  pictures: unknown[] = [];
let saved: ReturnType<typeof w.captureSnapshot> | undefined;
const point = (i: number) => {
  const f = w.formations[i];
  return {
    tick: w.tick,
    error: round(f.movement.mismatch),
    x: round(f.centroidX),
    z: round(f.centroidZ),
    guideX: round(f.anchorX),
    guideZ: round(f.anchorZ),
  };
};
type Point = ReturnType<typeof point>;
const attempts: { group: number; start: Point; end: Point; rejoined: boolean }[] = [];
const open = new Map<number, (typeof attempts)[number]>();
while (w.tick < setup.mission.seconds * 20 && w.winnerArmyId < 0) {
  w.step();
  audit.step();
  rec?.capture(w);
  const sample = !(w.tick % 20),
    save = !(w.tick % 1200) || marks.includes(w.tick) || w.winnerArmyId >= 0;
  const still =
    marks.includes(w.tick) ||
    (v.places ? [1200, 2400, 3600, 4800, 6000, 7200] : [2400, 4800, 7200]).includes(w.tick);
  const places = v.places && still ? w.formations.map(() => [] as number[]) : undefined;
  if (places || (measure && sample)) {
    const measurement = spaceSample(w, places);
    if (measure && sample) rows.push(...measurement);
  }
  const counts = [0, 0],
    inner = [0, 0],
    center = [0, 0],
    gate = [0, 0],
    specialists = [0, 0];
  for (const f of w.formations) {
    const i = f.index,
      g = groups[i],
      p = people[i],
      live = f.aliveCount > 0 && !f.isRouting;
    const ok = live && f.cohesion >= 0.65 && f.movement.mismatch < 4;
    if (g.stats.spent && !p.firstPlay) p.firstPlay = w.tick;
    let attempt = open.get(i);
    if (g.stats.reforms > p.reforms) {
      assert(!attempt);
      p.reforms = g.stats.reforms;
      const start = point(i);
      attempt = { group: i, start, end: start, rejoined: false };
      open.set(i, attempt);
      attempts.push(attempt);
    }
    if (attempt && (g.intent !== 'reform' || !live || w.winnerArmyId >= 0)) {
      attempt.end = point(i);
      attempt.rejoined = g.stats.rejoined > p.joined;
      open.delete(i);
    }
    if (g.stats.rejoined !== p.joined) {
      p.joined = g.stats.rejoined;
      p.releasedAt = w.tick;
    }
    if (p.releasedAt) {
      if (!ok) p.releasedAt = 0;
      else if (w.tick - p.releasedAt === 100) {
        p.durable++;
        p.releasedAt = 0;
      }
    }
    if (v.check && !saved && w.tick > 100 && g.intent === 'reform') saved = w.captureSnapshot();
    if (!sample && !save) continue;
    if (!live) continue;
    if (sample) {
      p.samples++;
      p.error += f.movement.mismatch;
      if (ok) p.formed++;
      if (g.stuck) p.blocked++;
    }
    const a = f.armyId;
    let onGate = 0;
    for (let id = f.startAgentIdx; id < f.startAgentIdx + f.initialCount; id++) {
      if (unpackLifecycle(w.identityPacked[id]) !== LifecycleState.ALIVE || m.carried[id]) continue;
      const k = id * 4,
        x = w.kinematicsA[k],
        z = w.kinematicsA[k + 1],
        r2 = (x - zone.x) ** 2 + (z - zone.z) ** 2;
      if (sample && w.animLive[k] === AnimClipId.BLOCK) p.guardPose++;
      if (sample && w.animLive[k] === AnimClipId.ATTACK) p.closePose++;
      if (Math.abs(z - w.terrain.fortLineZ) <= 10 && Math.abs(x) <= 30) {
        gate[a]++;
        onGate++;
      }
      if (r2 > zone.radius ** 2) continue;
      if (sample && !visited[id]) {
        p.arrived++;
        visited[id] = 1;
        if (!p.firstVisit) p.firstVisit = w.tick;
      }
      if (p.specialist) specialists[a]++;
      else counts[a]++;
      if (r2 <= (zone.radius * 0.5) ** 2) {
        if (!p.specialist) inner[a]++;
        if (sample && !insideCore[id]) {
          p.inner++;
          insideCore[id] = 1;
        }
      }
      if (r2 <= (zone.radius * 0.2) ** 2) center[a]++;
    }
    if (sample) {
      p.peakGate = Math.max(p.peakGate, onGate);
      p.gateSeconds += onGate;
    }
  }
  if (v.positions && still) {
    const frame = new Recorder(w).export(w).frames[0];
    const bodies = w.formations.map((f) => {
      const p: number[] = [];
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE || m.carried[i]) continue;
        p.push(Math.round(w.kinematicsA[4 * i] * 16), Math.round(w.kinematicsA[4 * i + 1] * 16));
      }
      return p;
    });
    if (places) for (const [id, p] of places.entries()) assert.equal(2 * p.length, 3 * bodies[id].length);
    stills.push({ frame: { ...frame, buffer: [...frame.buffer] }, bodies, places, inner, gate });
  }
  if (save) {
    const b = state.score;
    pictures.push({
      tick: w.tick,
      inside: [...b.inside],
      present: [...b.present],
      ordinary: counts,
      specialists,
      inner,
      center,
      gate,
      groups: groups.map((g, i) => {
        const f = w.formations[i];
        return [
          i,
          g.intent,
          f.aliveCount,
          round(f.centroidX),
          round(f.centroidZ),
          round(f.movement.mismatch),
          g.stats.spent,
          g.stats.close,
        ];
      }),
    });
    console.log(w.tick, b.inside, counts, inner, gate);
  }
}
const result = audit.finish();
for (const p of people) {
  const stats = groups[p.id].stats;

  p.reforms = stats.reforms;
  p.timeout = stats.reformTimeouts;
  p.spent = stats.spent;
  p.close = stats.close;
  if (p.releasedAt) p.cut++;
}
const totals = (ps: typeof people) => {
  const sum = (fn: (p: (typeof ps)[number]) => number) => ps.reduce((v, p) => v + fn(p), 0);
  return {
    arrived: sum((p) => p.arrived),
    inner: sum((p) => p.inner),
    gateSeconds: sum((p) => p.gateSeconds),
    spent: sum((p) => p.spent),
    close: sum((p) => p.close),
    guardPose: sum((p) => p.guardPose),
    orders: sum((p) => p.reforms),
    joined: sum((p) => p.joined),
    durable: sum((p) => p.durable),
    cut: sum((p) => p.cut),
    timeouts: sum((p) => p.timeout),
    blocked: sum((p) => p.blocked),
    error: round(
      sum((p) => p.error) /
        Math.max(
          1,
          sum((p) => p.samples),
        ),
    ),
    formed: sum((p) => p.formed),
    samples: sum((p) => p.samples),
  };
};
const digest = w.getStateDigest();
const summary = {
  revision: RULES_REVISION,
  scenarioHash: createHash('sha256').update(serializeScenario(setup)).digest('hex'),
  setup: setup.id,
  tick: w.tick,
  digest,
  winner: w.winnerArmyId,
  reason: state.score.reason,
  totals: totals(people),
  ordinary: [0, 1].map((a) => totals(people.filter((p) => !p.specialist && p.side === a))),
  specialists: [0, 1].map((a) => totals(people.filter((p) => p.specialist && p.side === a))),
  failures: result.failures,
};
for (const p of people) p.error = round(p.error / Math.max(1, p.samples));
assert.equal(summary.totals.orders, attempts.length);
assert.equal(summary.totals.joined, attempts.filter((a) => a.rejoined).length);
assert.equal(open.size, 0);
assert.equal(digest, result.digest);
assert.deepEqual(summary.failures, {});
console.log(JSON.stringify(summary));
// Compare behavior with the frozen Rule 7 setup. Deliberately do not
// prescribe the winner, end tick, casualty count or exact platform digest.
if (v.verify) {
  const base = JSON.parse(readFileSync('benchmarks/v3/diagnostics/intent/classic7.json', 'utf8')).summary;
  assert.equal(summary.scenarioHash, base.scenarioHash, 'Different setup');
  const ordinary = summary.ordinary[0],
    totals = summary.totals;
  assert(ordinary.inner > base.ordinary[0].inner, 'Too few distinct visitors reached the inner half');
  assert(totals.gateSeconds / summary.tick < base.totals.gateSeconds / base.tick, 'Gate occupancy regressed');
  assert(totals.error < base.totals.error, 'Average assigned distance regressed');
  assert(ordinary.durable > 0 && totals.durable > base.totals.durable, 'No lasting recovery');
  assert(
    totals.timeouts / Math.max(totals.orders, 1) < base.totals.timeouts / base.totals.orders,
    'Timeout rate regressed',
  );
  // Run live, without an archived movement tape. Compare full-game
  // member-weighted rates to full-game rates, never to the matched slice.
  const control = JSON.parse(readFileSync('benchmarks/v3/diagnostics/space/1000001.json', 'utf8'));
  assert.equal(summary.scenarioHash, control.scenarioHash);
  const prior = control.runs[0];
  assert.equal(prior.revision, 8);
  const earlier = control.teams[0].all[0];
  const sampled = allSpace(rows.filter(({ id }) => !people[id].specialist && people[id].side === 0));
  assert(sampled.members > 0 && sampled.seconds === ordinary.samples, 'Missing visitor measurements');
  for (const field of ['ally', 'shared', 'mixed', 'error'] as const) {
    const value = sampled[field];
    assert(value !== null && value < earlier[field], 'Visitor measure regressed: ' + field);
  }
  assert(ordinary.durable > prior.ordinary[0].durable, 'Visitors need more lasting regroups');
  assert(ordinary.timeouts < prior.ordinary[0].timeouts, 'Visitors need fewer expired attempts');
  assert(
    totals.gateSeconds / summary.tick < prior.gateSeconds / prior.tick,
    'A longer queue at the entrance',
  );
  console.log('Ordinary visitors, all active seconds', sampled);
  for (const p of people)
    if (p.specialist) {
      assert.equal(p.close, 0, p.name + ' used the generic close action');
      assert(p.spent > 0, p.name + ' did not play any markers');
      if (p.role === 'support') assert.equal(p.arrived, 0, p.name + ' entered the court');
    }
}
if (v.html && rec)
  writeFileSync(v.html, reviewHTML(readFileSync('apps/web/src/review.html', 'utf8'), rec.export(w)), {
    flag: 'wx',
  });
if (v.positions)
  writeFileSync(
    v.positions,
    JSON.stringify({ revision: RULES_REVISION, scenarioHash: summary.scenarioHash, digest, stills }) + '\n',
    { flag: 'wx' },
  );
if (v.check) {
  assert(saved);
  w.resumeMission(saved);
  while (w.winnerArmyId < 0 && w.tick < summary.tick) w.step();
  assert.equal(w.getStateDigest(), digest);
}
if (v.space) writeFileSync(v.space, JSON.stringify({ summary, people, rows }) + '\n', { flag: 'wx' });
if (v.out)
  writeFileSync(
    v.out,
    JSON.stringify({ summary, people, pictures, attempts, verifiedRestore: !!v.check }) + '\n',
    {
      flag: 'wx',
    },
  );
