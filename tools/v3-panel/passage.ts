/** Read-only sampling of ordinary command worlds. Compatible with revision
 * 10 as well as the candidate. All threshold assertions are on physically
 * occupied ground or executed actions, independent of planner labels. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  inZone,
  unpackFormationIdx,
} from '@battlelab/simulation-core';
import { parseScenarioJson, RULES_REVISION, serializeScenario } from '@battlelab/scenario-schema';
import { checked } from './command-fixture.js';

const { values } = parseArgs({
  options: {
    case: { type: 'string', default: 'owner' },
    seed: { type: 'string' },
    out: { type: 'string' },
    verify: { type: 'boolean' },
  },
});
const which = values.case;
const raw = parseScenarioJson(
  readFileSync('docs/reviews/fixtures/owner-grand-siege-2026-12-15.battlelab.json', 'utf8'),
).value!;
raw.mission!.engine = 'command-v1';
if (values.seed !== undefined) raw.seed = Number(values.seed);
if (which === 'clear') {
  // A small, stationary opponent at the back. Extend the required hold so
  // the trial still runs when the first few people enter a vacant circle.
  const guard = raw.formations[13];
  Object.assign(guard, { x: 0, z: -160, count: 40 });
  raw.formations = raw.formations.filter((f) => !f.armyId || f === guard);
  raw.mission!.sustain = 240;
  raw.mission!.orders = [{ tick: 1, group: guard.id, order: 'hold' }];
} else if (which === 'half') {
  for (const f of raw.formations) if (f.armyId) f.count = Math.round(f.count * 0.5);
} else if (which === 'double') raw.mission!.opening = 'double';
else if (which !== 'owner') throw Error('Expected owner, clear, half or double');
const setup = checked(raw),
  m = setup.mission!,
  w = new BattleSimulation(setup, false),
  s = w.mission!.current;
const gate = w.terrain.fortifications.find((g) => g.isGate)!,
  edge = w.terrain.fortLineZ,
  half = gate.length * 0.5;
const rows = w.formations.map((f, i) => {
  const g = s.groups[i];
  return {
    id: i,
    name: f.name,
    side: f.armyId,
    role: g.profile.role,
    count: f.initialCount,
    queueTicks: 0,
    behindSupportTicks: 0,
    entered: 0,
    cleared: 0,
    wide: 0,
    deep: 0,
    peakOutsideLane: 0,
    peakInside: 0,
    firstEntry: -1,
    firstPlay: -1,
    firstShot: -1,
    spent: 0,
    capacity: g.tokens,
    shotsBehind: 0,
    supported: 0,
    close: 0,
    losses: 0,
    partners: [g.field!.order.partner],
  };
});
const reached = new Uint8Array(w.agentCount);
const marks: Array<{
  tick: number;
  coverage: number;
  occupants: number;
  apron: number;
  inside: number[];
  present: number[];
}> = [];
let open = -1,
  peak = 0,
  peakSeal = 0;
while (w.tick < m.seconds * 20 && w.winnerArmyId < 0) {
  w.step();
  const opened = gate.breached && open < 0;
  if (opened) open = w.tick;
  const sample = w.tick % 20 === 0 || opened || w.winnerArmyId >= 0;
  const filled = new Set<number>();
  let occupants = 0,
    apron = 0;
  for (const f of w.formations) {
    const i = f.index,
      g = s.groups[i],
      v = g.field!,
      r = rows[i];
    if (g.preceding >= 0) {
      r.queueTicks++;
      if (['support', 'relay'].includes(s.groups[g.preceding].profile.role)) r.behindSupportTicks++;
    }
    if (v.order.partner !== r.partners.at(-1)) r.partners.push(v.order.partner);
    if (v.inside && r.firstEntry === -1) r.firstEntry = w.tick;
    if ((g.stats.spent || g.stats.close) && r.firstPlay === -1) r.firstPlay = w.tick;
    if (g.stats.spent && r.firstShot === -1) r.firstShot = w.tick;
    r.peakInside = Math.max(r.peakInside, v.inside);
    if (!sample) continue;
    let wide = 0;
    const a = w.kinematicsA;
    for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++) {
      if (unpackLifecycle(w.identityPacked[j]) !== LifecycleState.ALIVE) continue;
      const x = a[j * 4],
        z = a[j * 4 + 1],
        side = Math.abs(x - gate.centerX);
      if (inZone(m, x, z) && !(reached[j] & 1)) {
        r.entered++;
        reached[j] |= 1;
      }
      if (z < edge - 5) {
        if (!(reached[j] & 2)) {
          r.cleared++;
          reached[j] |= 2;
        }
        if (side > half) {
          wide++;
          if (!(reached[j] & 4)) {
            r.wide++;
            reached[j] |= 4;
          }
          if (!f.armyId) apron++;
        }
      }
      if ((x - m.x) ** 2 + (z - m.z) ** 2 < (m.radius * 0.5) ** 2 && !(reached[j] & 8)) {
        r.deep++;
        reached[j] |= 8;
      }
      if (f.armyId && !g.profile.stock && side < half && z <= edge && z >= edge - 16) {
        occupants++;
        filled.add(Math.floor((16 * (x - gate.centerX + half)) / (2 * half)));
      }
    }
    r.peakOutsideLane = Math.max(r.peakOutsideLane, wide);
  }
  for (let j = 0; j < w.projCount; j++) {
    if (w.projMeta[4 * j] !== 0) continue;
    const i = w.projMeta[4 * j + 3],
      id = unpackFormationIdx(w.identityPacked[i]),
      r = rows[id],
      a = s.groups[id].field!.order.partner;
    if (a < 0 || !s.groups[a].active || w.formations[a].isRouting) continue;
    if ((w.kinematicsA[i * 4 + 1] - w.formations[a].centroidZ) * (r.side ? -1 : 1) > 0) r.shotsBehind++;
  }
  peak = Math.max(peak, s.score.inside[0]);
  if (sample) {
    peakSeal = Math.max(peakSeal, occupants);
    if (w.tick % 1200 === 0 || opened || w.winnerArmyId >= 0)
      marks.push({
        tick: w.tick,
        coverage: filled.size,
        occupants,
        apron,
        inside: [...s.score.inside],
        present: [...s.score.present],
      });
  }
}
for (const f of w.formations) {
  const i = f.index,
    g = s.groups[i],
    r = rows[i];
  r.spent = g.stats.spent;
  r.supported = g.field!.stats.supported;
  r.close = g.stats.close;
  r.losses = f.deaths;
  assert.equal(f.initialCount, f.aliveCount + f.deaths + f.movement.withdrawn);
  assert(r.supported <= r.spent && r.spent <= r.capacity);
}
const side = (i: number) => rows.filter((r) => r.side === i);
const summary = ([0, 1] as const).map((i) => {
  const roster = side(i);
  const sum = (
    k:
      | 'count'
      | 'queueTicks'
      | 'behindSupportTicks'
      | 'cleared'
      | 'wide'
      | 'deep'
      | 'losses'
      | 'spent'
      | 'shotsBehind'
      | 'supported'
      | 'close',
  ) => roster.reduce((a, r) => a + r[k], 0);
  return {
    total: sum('count'),
    arrived: s.score.arrived[i],
    inside: s.score.inside[i],
    losses: sum('losses'),
    queued: sum('queueTicks') / 20,
    behindSupport: sum('behindSupportTicks') / 20,
    cleared: sum('cleared'),
    wide: sum('wide'),
    deep: sum('deep'),
    spent: sum('spent'),
    shotsBehind: sum('shotsBehind'),
    supported: sum('supported'),
    close: sum('close'),
  };
});
const result = {
  source: process.env.V3_SOURCE ?? 'local',
  revision: RULES_REVISION,
  case: which,
  seed: setup.seed,
  setup: createHash('sha256').update(serializeScenario(setup)).digest('hex'),
  digest: w.getStateDigest(),
  tick: w.tick,
  winner: w.winnerArmyId,
  reason: s.score.reason,
  open,
  peak,
  peakSeal,
  summary,
  marks,
  rows,
};
if (values.out) writeFileSync(values.out, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ...result, marks: undefined, rows: undefined }));
if (values.verify) {
  assert(open > 0);
  assert.equal(summary[0].behindSupport, 0);
  if (which === 'owner') {
    assert(marks.find((a) => a.tick === open)!.coverage >= 12);
    assert(
      side(0)
        .filter((r) => r.capacity)
        .every((r) => r.supported > 0 && r.shotsBehind > 0),
    );
    assert(
      side(1)
        .filter((r) => r.capacity)
        .every((r) => r.supported > 0),
    );
  } else if (which === 'clear') {
    assert.equal(w.winnerArmyId, 0);
    assert(
      side(0)
        .filter((r) => !r.capacity)
        .every((r) => r.cleared >= 0.8 * r.count),
    );
  }
}
