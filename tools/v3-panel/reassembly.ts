// Offline observer for ordinary games. Never feeds decisions or changes snapshots.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  createMission,
  validateScenario,
  parseScenarioJson,
  serializeScenario,
  RULES_REVISION,
} from '@battlelab/scenario-schema';
import { Recorder, reviewHTML } from '@battlelab/analytics';
import { fixtures } from '../v3-lab/manifest.js';
import { Audit } from '../v3-lab/audit.js';

const { values: v } = parseArgs({
  options: {
    case: { type: 'string', default: 'contrasts' },
    out: { type: 'string' },
    html: { type: 'string' },
    check: { type: 'boolean' },
    reference: { type: 'string' },
  },
});
assert(v.out, 'Supply --out new.json');
const contrasts = () => {
  const s = createMission('grand');
  // This matches a previously saved setup. The simulation uses the current rules.
  s.mission!.revision = 4;
  s.commanders = {
    version: 1,
    sides: [
      { aggression: 95, creativity: 90, discipline: 25 },
      { aggression: 15, creativity: 35, discipline: 85 },
    ],
  };
  return s;
};
const scene = v.case === 'contrasts' ? contrasts() : fixtures().find((x) => x.id === v.case)?.scene;
const setup = validateScenario(scene).value;
assert.ok(setup?.mission, 'Missing or invalid scenario');
if (v.reference) assert.deepEqual(setup, parseScenarioJson(readFileSync(v.reference, 'utf8')).value);
assert.deepEqual(parseScenarioJson(serializeScenario(setup)).value, setup);
const w = new BattleSimulation(setup, false),
  audit = new Audit(w);
const state = w.mission!.current,
  rec = v.html ? new Recorder(w) : undefined;
const round = (x: number) => Math.round(x * 100) / 100;
const point = (i: number) => {
  const f = w.formations[i],
    g = state.groups[i];
  return {
    tick: w.tick,
    n: f.aliveCount,
    cohesion: round(f.cohesion),
    error: round(f.movement.mismatch),
    x: round(f.centroidX),
    z: round(f.centroidZ),
    guideX: round(f.anchorX),
    guideZ: round(f.anchorZ),
    speed: round(g.drift),
    pressure: g.pressureUntil > w.tick,
    energy: round(f.avgStamina),
  };
};
type Sample = ReturnType<typeof point>;
type Attempt = {
  group: number;
  team: number;
  start: Sample;
  reason: string;
  pressureTicks: number;
  closeTicks: number;
  end?: Sample;
  next?: string;
  rejoined?: boolean;
  priorCount: number;
};
const attempts: Attempt[] = [],
  pending = new Map<number, Attempt>();
const scorecard = w.formations.map((f, i) => ({
  group: i,
  team: f.armyId,
  count: f.initialCount,
  samples: 0,
  meanError: 0,
  peakError: 0,
  far: 0,
  peakSeparation: 0,
  farTick: 0,
  samplesInPlace: 0,
  eligible: 0,
  passing: 0,
  turns: 0,
  lastHeading: f.facing,
  turnDistance: 0,
}));
let saved: ReturnType<typeof w.captureSnapshot> | undefined;
while (w.tick < setup.mission.seconds * 20 && w.winnerArmyId < 0) {
  w.step();
  audit.step();
  rec?.capture(w);
  for (let i = 0; i < w.formations.length; i++) {
    const f = w.formations[i],
      g = state.groups[i],
      old = pending.get(i);
    const assembled = f.cohesion >= 0.65 && f.movement.mismatch < 4;
    if (g.intent === 'reform' && f.aliveCount && w.winnerArmyId === -1) {
      if (!old) {
        const attempt = {
          group: i,
          team: f.armyId,
          reason: g.reason,
          start: point(i),
          pressureTicks: 0,
          closeTicks: 0,
          priorCount: g.stats.rejoined,
        };
        pending.set(i, attempt);
        attempts.push(attempt);
      } else {
        if (g.pressureUntil > w.tick) old.pressureTicks++;
        if (assembled) old.closeTicks++;
      }
    } else if (old) {
      old.end = point(i);
      old.next = !f.aliveCount ? 'out' : g.intent === 'reform' ? 'end' : g.intent;
      old.rejoined = g.stats.rejoined > old.priorCount;
      if (old.rejoined) assert(assembled && g.intent !== 'leave' && g.intent !== 'reform');
      pending.delete(i);
    }
    if (w.tick % 20 || f.isRouting || !f.aliveCount) continue;
    const row = scorecard[i];
    row.samples++;
    row.meanError += f.movement.mismatch;
    row.peakError = Math.max(row.peakError, f.movement.mismatch);
    const d = Math.hypot(f.anchorX - f.centroidX, f.anchorZ - f.centroidZ);
    if (d > row.peakSeparation) {
      row.peakSeparation = d;
      row.farTick = w.tick;
    }
    if (d > 15) row.far++;
    if (f.movement.gateSide) row.passing++;
    if (assembled) row.samplesInPlace++;
    if (f.facing !== row.lastHeading) {
      const yaw = f.facing - row.lastHeading;
      const delta = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)));
      row.turnDistance += delta;
      if (delta > Math.PI / 4) row.turns++;
      row.lastHeading = f.facing;
    }
    row.eligible += f.aliveCount;
  }
  if (v.check && !saved && w.tick > 1 && pending.size > 0) saved = w.captureSnapshot();
  if (w.tick % 2400 === 0) console.log(w.tick, attempts.length, state.score.inside.join('/'));
}
const result = audit.finish(),
  total = (f: (r: (typeof scorecard)[number]) => number) => scorecard.reduce((a, b) => a + f(b), 0);
const summary = {
  time: w.tick / 20,
  reason: result.outcome.reason,
  winner: w.winnerArmyId,
  digest: result.digest,
  orders: result.behavior.stats.reforms,
  joined: result.behavior.stats.rejoined,
  pressured: attempts.filter((a) => a.pressureTicks > 0).length,
  timed: attempts.filter((a) => a.end!.tick - a.start.tick >= 150).length,
  missedEarly: attempts.filter(
    (a) =>
      !a.rejoined &&
      a.end!.tick - a.start.tick < 150 &&
      a.next !== 'leave' &&
      a.next !== 'out' &&
      a.next !== 'end',
  ).length,
  samples: total((r) => r.samples),
  meanError: round(total((r) => r.meanError) / total((r) => r.samples)),
  far: total((r) => r.far),
  maxSeparation: round(Math.max(...scorecard.map((r) => r.peakSeparation))),
  together: round(total((r) => r.samplesInPlace) / total((r) => r.samples)),
  arrived: result.outcome.arrived,
  groups: result.roll.arrivalsByGroup,
  participants: result.roll.participants,
  failures: result.failures,
};
console.log(JSON.stringify(summary));
assert.equal(attempts.length, summary.orders);
assert.equal(attempts.filter((a) => a.rejoined).length, summary.joined);
if (v.html && rec)
  writeFileSync(v.html, reviewHTML(readFileSync('apps/web/src/review.html', 'utf8'), rec.export(w)), {
    flag: 'wx',
  });
const observations = {
  version: 1,
  case: v.case,
  revision: RULES_REVISION,
  summary,
  scorecard: scorecard.map((r) => ({
    ...r,
    meanError: round(r.meanError / Math.max(1, r.samples)),
    peakError: round(r.peakError),
    peakSeparation: round(r.peakSeparation),
    lastHeading: round(r.lastHeading),
    turnDistance: round(r.turnDistance),
  })),
  attempts,
  result,
};
writeFileSync(v.out, JSON.stringify(observations) + '\n', { flag: 'wx' });
assert.deepEqual(result.failures, {});
if (v.check) {
  assert(saved, 'No mid-reform checkpoint');
  w.resumeMission(saved);
  while (w.tick < result.tick && w.winnerArmyId === -1) w.step();
  assert.equal(w.getStateDigest(), result.digest);
  console.log('Matched replay from tick', saved.tick, result.digest);
}
