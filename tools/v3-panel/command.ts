/** Browser-independent evidence from ordinary fixed-tick worlds.
 * Read-only samples, no forced destinations, replays or injected effects. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  BattleSimulation,
  shotWindow,
  unpackFormationIdx,
  type FieldEvent,
} from '@battlelab/simulation-core';
import {
  createMission,
  parseScenarioJson,
  RULES_REVISION,
  serializeScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { checked, contactSetup } from './command-fixture.js';
const { values } = parseArgs({
  options: {
    case: { type: 'string', default: 'mixed' },
    out: { type: 'string' },
    seed: { type: 'string' },
    verify: { type: 'boolean' },
  },
});
const which = values.case!;
const build = process.env.V3_SOURCE ?? 'local';
const sha = (x: string) => createHash('sha256').update(x).digest('hex');
const header = { engine: 'command-v1', source: build, rules: RULES_REVISION, case: which };
const rounds = (v: number) => Math.round(v * 100) / 100;
const ownerFile = 'docs/reviews/fixtures/owner-grand-siege-2026-12-15.battlelab.json';
const ownerTimes = [6264, 6370, 6534, 6642, 6756, 7356, 9516, 9600];
const mode = which === 'owner';
function scenario() {
  const raw = mode
    ? parseScenarioJson(readFileSync(ownerFile, 'utf8')).value
    : which === 'mixed'
      ? createMission('ridge', { outriders: true })
      : which === 'challenge' || which === 'peer'
        ? createMission('relay', { opponent: which === 'peer' ? 'peer' : 'mounted', opponents: 250 })
        : which === 'crossing'
          ? createMission('gate', { bridge: true })
          : which === 'district'
            ? createMission('district')
            : which === 'junction'
              ? createMission('junction')
              : which === 'crossroads'
                ? createMission('crossroads')
                : undefined;
  if (!raw?.mission)
    throw Error('Choose mixed, challenge, peer, controls, owner, junction, crossroads, crossing or district');
  raw.mission.engine = 'command-v1';
  if (values.seed !== undefined) raw.seed = Number(values.seed);
  return checked(raw);
}
function paired(s: ScenarioV1) {
  const w = new BattleSimulation(s, false),
    g = w.mission!.current.groups[0];
  let guard: number | null = null;
  const samples = [];
  while (w.tick < 200 && w.winnerArmyId < 0) {
    w.step();
    if (g.intent === 'guard') guard ??= w.tick;
    if ([20, 40, 80, 200].includes(w.tick))
      samples.push({
        tick: w.tick,
        order: g.intent,
        z: rounds(w.formations[0].centroidZ),
        spent: w.mission!.current.groups[1].stats.spent,
        received: rounds(g.field!.stats.taken),
        protected: rounds(g.field!.stats.deflected),
        lost: w.formations[0].deaths,
      });
  }
  return { sha256: sha(serializeScenario(s)), seed: s.seed, guard, samples };
}
function controls() {
  const light = contactSetup('patient', 'light', true, 24),
    reinforced = contactSetup('patient', 'reinforced', true, 24);
  const patient = contactSetup('patient'),
    bold = contactSetup('bold');
  const strip = (s: ScenarioV1, key: 'protection' | 'drill') => {
    const copy = structuredClone(s);
    delete copy.formations[0][key];
    return copy;
  };
  assert.deepEqual(strip(light, 'protection'), strip(reinforced, 'protection'));
  assert.deepEqual(strip(patient, 'drill'), strip(bold, 'drill'));
  const gear = [paired(light), paired(reinforced)],
    drill = [paired(patient), paired(bold)];
  assert.equal(gear[0].samples[3].spent, gear[1].samples[3].spent);
  assert(gear[0].samples[3].received > gear[1].samples[3].received);
  assert(drill[0].guard !== null && drill[1].guard !== null && drill[0].guard < drill[1].guard);
  return { ...header, light: gear[0], reinforced: gear[1], patient: drill[0], bold: drill[1] };
}

function run() {
  const setup = scenario(),
    m = setup.mission!,
    w = new BattleSimulation(setup, false),
    s = w.mission!.current,
    h = s.command!;
  const events: FieldEvent[] = [],
    sightings = s.groups.map(() => -1),
    launches = new Map<
      number,
      { tick: number; group: number; sighting: number; intent: string; left: number; x: number; z: number }
    >();
  const impacts = new Map<number, object>();
  const responses: Array<{
    tick: number;
    from: number;
    to: number;
    losses: number;
    observed: number;
    delivery: number;
    reason: string;
    reportEffect: number;
    initial: [number, number];
    oldGoal: [number, number];
    goal: [number, number];
    firstInside: number | null;
    peakInside: number;
    progress: number;
    firstAct: number | null;
    handoverTick: number | null;
  }> = [];
  const oldGoals = s.groups.map((g) => ({ x: g.goalX, z: g.goalZ }));
  const stills: object[] = [];
  const startBudget = s.groups.map((g) => g.tokens);
  const sampled = 4916;
  const sampleHistory: { tick: number; remaining: number }[] = [];
  const blocks: Record<string, number> = {};
  const startedAt = w.formations.map((f) => [f.centroidX, f.centroidZ]);
  let lostAmmo = 0,
    lastSupply = startBudget.reduce((a, b) => a + b, 0);
  let peakRules = 0,
    peakInside = [0, 0];
  const peakDisplacement = w.formations.map(() => 0);
  const maxSupport = w.formations.map(() => 0);
  // A change of plan, an actual arrival and subsequent contact are three
  // separate observations. Contact alone says nothing about its outcome.
  const turns: Array<{
    group: number;
    partner: number;
    observed: number;
    issued: number;
    start: number[];
    approach: number[];
    arrived?: number;
    actual?: number[];
    closeAtArrival?: number;
    subsequentContact?: number;
  }> = [];
  const lastTurn = new Map<number, (typeof turns)[number]>();
  const reached = w.formations.map(() => 0);
  const registered = w.formations.map(() => false);
  const traces: {
    group: number;
    firstContact: number;
    committedAt: number;
    cohesion: number;
    energy: number;
  }[] = [];
  while (w.tick < m.seconds * 20 && w.winnerArmyId < 0) {
    w.step();
    // The packed flight's first frame has elapsed time zero. The resolver
    // never steers it to follow a lost contact. Link the actual contact back
    // to that launch, including its remaining budget.
    if (which === 'mixed')
      for (let n = 0; n < w.projCount; n++) {
        if (w.projMeta[4 * n] !== 0) continue;
        const i = w.projMeta[4 * n + 3],
          group = unpackFormationIdx(w.identityPacked[i]),
          g = s.groups[group];
        launches.set(i, {
          tick: w.tick,
          group,
          sighting: g.contact?.tick ?? -1,
          intent: g.intent,
          left: w.ammo[i],
          x: rounds(w.kinematicsA[i * 4]),
          z: rounds(w.kinematicsA[i * 4 + 1]),
        });
      }
    for (let n = h.history.length - 1; n >= 0; n--) {
      const e = h.history[n];
      if (e.tick !== w.tick) break;
      if (e.kind === 'observe') sightings[e.group] = w.tick;
      if (e.kind === 'effect' && e.counterpart !== undefined && e.text.startsWith('Ranged contact')) {
        const launch = launches.get(e.counterpart);
        if (launch && launch.tick < w.tick && !impacts.has(e.group))
          impacts.set(e.group, { launch, impact: e });
      }
      if (which === 'mixed') events.push(e);
    }
    for (const f of w.formations) {
      const g = s.groups[f.index],
        v = g.field!,
        r = g.release;
      if (r && r.tick === w.tick && r.cause === 'relief' && h.latest[f.armyId]) {
        const latest = h.latest[f.armyId]!;
        const a = oldGoals[f.index];
        responses.push({
          tick: w.tick,
          from: r.source,
          to: f.index,
          losses: latest.losses,
          observed: r.observed,
          delivery: r.received,
          reason: latest.cause,
          reportEffect: latest.eventTick,
          initial: [rounds(f.centroidX), rounds(f.centroidZ)],
          oldGoal: [rounds(a.x), rounds(a.z)],
          goal: [rounds(g.goalX), rounds(g.goalZ)],
          firstInside: null,
          peakInside: 0,
          progress: 0,
          firstAct: null,
          handoverTick: null,
        });
      }
      if (v.order.tick === w.tick) oldGoals[f.index] = { x: g.goalX, z: g.goalZ };
      peakDisplacement[f.index] = Math.max(
        peakDisplacement[f.index],
        Math.hypot(f.centroidX - startedAt[f.index][0], f.centroidZ - startedAt[f.index][1]),
      );
      maxSupport[f.index] = Math.max(maxSupport[f.index], v.stats.supported);
      const move = v.maneuver;
      if (move && lastTurn.get(f.index)?.observed !== move.observed) {
        const row = {
          group: f.index,
          partner: move.partner,
          observed: move.observed,
          issued: w.tick,
          start: [rounds(f.centroidX), rounds(f.centroidZ)],
          approach: [rounds(move.approach.x), rounds(move.approach.z)],
        };
        turns.push(row);
        lastTurn.set(f.index, row);
      }
      const turn = lastTurn.get(f.index);
      if (turn && v.stats.reachedSide > reached[f.index]) {
        reached[f.index] = v.stats.reachedSide;
        turn.arrived = w.tick;
        turn.actual = [rounds(f.centroidX), rounds(f.centroidZ)];
        turn.closeAtArrival = g.stats.close;
      }
      if (turn?.arrived && w.tick - turn.arrived <= 400 && g.stats.close > turn.closeAtArrival!)
        turn.subsequentContact ??= w.tick;
      if (v.stats.shocks > 0 && !registered[f.index]) {
        registered[f.index] = true;
        traces.push({
          group: f.index,
          firstContact: w.tick,
          committedAt: v.chargeStart,
          cohesion: rounds(f.cohesion),
          energy: rounds(f.avgStamina),
        });
      }
    }
    for (const a of responses) {
      const f = w.formations[a.to],
        v = s.groups[a.to].field!;
      if (v.inside) a.firstInside ??= w.tick;
      a.peakInside = Math.max(a.peakInside, v.inside);
      const before = Math.hypot(a.goal[0] - a.initial[0], a.goal[1] - a.initial[1]);
      const after = Math.hypot(a.goal[0] - f.centroidX, a.goal[1] - f.centroidZ);
      a.progress = Math.max(a.progress, rounds(before - after));
      if (v.stats.lastAction >= a.tick) a.firstAct ??= w.tick;
      if (s.groups[a.from].field!.reliefArrived >= a.tick)
        a.handoverTick ??= s.groups[a.from].field!.reliefArrived;
    }
    if (mode) {
      const f = w.formations[unpackFormationIdx(w.identityPacked[sampled])];
      const window = shotWindow(w, f, sampled);
      const type = typeof window === 'string' ? window : 'available';
      blocks[type] = (blocks[type] ?? 0) + 1;
      if (!sampleHistory.length || sampleHistory.at(-1)?.remaining !== w.ammo[sampled])
        sampleHistory.push({ tick: w.tick, remaining: w.ammo[sampled] });
      if (ownerTimes.includes(w.tick)) {
        const g = s.groups[f.index],
          i = w.inspectAgent(sampled)!;
        stills.push({
          tick: w.tick,
          present: [...s.score.present],
          inside: [...s.score.inside],
          specialist: {
            id: sampled,
            group: f.name,
            hp: rounds(i.hp),
            x: rounds(i.x),
            z: rounds(i.z),
            kills: i.kills,
            ammo: i.ammo,
            window: type,
            order: g.intent,
            reason: g.reason,
            seen: g.contact?.seen ?? false,
            groupDistance: g.field!.front ? rounds(g.field!.front.distance) : null,
            reach: g.profile.reach,
            aim: type === 'available' && typeof window !== 'string' ? window.other : null,
          },
        });
      }
    }
    const supply = s.groups.reduce((r, g) => r + g.tokens + g.stats.spent, 0);
    assert(supply <= lastSupply, 'Supply grew during play');
    lostAmmo += lastSupply - supply;
    lastSupply = supply;
    peakRules = Math.max(peakRules, w.projCount);
    peakInside[0] = Math.max(peakInside[0], s.score.inside[0]);
    peakInside[1] = Math.max(peakInside[1], s.score.inside[1]);
  }
  const all = s.groups.map((g, i) => {
    const f = w.formations[i],
      v = g.field!,
      a = v.stats;
    assert.equal(f.initialCount, f.aliveCount + f.deaths + f.movement.withdrawn);
    return {
      index: i,
      name: f.name,
      role: g.profile.role,
      side: f.armyId,
      starting: f.initialCount,
      present: f.aliveCount,
      lost: f.deaths,
      withdrawn: f.movement.withdrawn,
      inside: v.inside,
      shots: g.stats.spent,
      budget: startBudget[i],
      remaining: g.tokens,
      close: g.stats.close,
      movingShots: a.harrying,
      paired: a.paired,
      supporting: maxSupport[i],
      maneuvers: a.maneuvers,
      reachedSide: a.reachedSide,
      stations: a.stations,
      runs: a.charges,
      impacts: a.shocks,
      recovered: a.recoveries,
      braced: a.braced,
      guarded: g.stats.blocks,
      guardSaved: rounds(a.deflected),
      suppressionSamples: a.suppressed,
      exposure: rounds(a.taken),
      moved: rounds(peakDisplacement[i]),
      shaped: a.reshaped,
      firstSight: sightings[i],
      finalPartner: v.order.partner,
    };
  });
  const sides = ([0, 1] as const).map((side) => {
    const roster = all.filter((g) => g.side === side);
    const add = (key: Exclude<keyof (typeof all)[number], 'name' | 'role'>) =>
      rounds(roster.reduce((a, b) => a + b[key], 0));
    return {
      starting: add('starting'),
      present: add('present'),
      withdrawn: add('withdrawn'),
      lost: add('lost'),
      inside: add('inside'),
      peakInside: peakInside[side],
      changes: h.changes[side],
      budget: add('budget'),
      shots: add('shots'),
      remaining: add('remaining'),
      close: add('close'),
      paired: add('paired'),
      movingShots: add('movingShots'),
      supporting: add('supporting'),
      maneuvers: add('maneuvers'),
      reachedSide: add('reachedSide'),
      stations: add('stations'),
      runs: add('runs'),
      impacts: add('impacts'),
      braced: add('braced'),
      recovered: add('recovered'),
      guarded: add('guarded'),
      guardSaved: add('guardSaved'),
      suppressionSamples: add('suppressionSamples'),
      reshaped: add('shaped'),
    };
  });
  const picked =
    responses.find((a) => a.handoverTick && impacts.has(a.from)) ??
    responses.find((a) => impacts.has(a.from)) ??
    responses[0];
  const causal = picked
    ? {
        source: w.formations[picked.from].name,
        responder: w.formations[picked.to].name,
        action: impacts.get(picked.from),
        response: picked,
        events: events.filter(
          (e) =>
            (e.group === picked.from || e.group === picked.to) && e.tick <= (picked.handoverTick ?? w.tick),
        ),
      }
    : undefined;
  if (values.verify) {
    assert(w.winnerArmyId >= 0);
    if (which === 'mixed') {
      assert.equal(w.agentCount, 5000);
      assert(sides[0].movingShots > 0 && sides[0].impacts && sides[0].recovered && sides[1].guardSaved);
      assert(
        causal?.action &&
          responses.some(
            (a) => a.progress > 5 && a.peakInside > 0 && a.observed < a.delivery && a.tick >= a.delivery,
          ),
      );
    }
    if (which === 'mixed' && values.seed === undefined) {
      assert(responses.some((a) => a.handoverTick && a.handoverTick > a.tick && a.progress > 5));
      assert(responses.some((a) => a.firstAct && a.firstAct > a.tick));
    }
    if (which === 'challenge' || which === 'peer') {
      assert.equal(sides[1].starting, 40);
      assert.equal(sides[1].budget, 960);
      assert(sides[1].paired && sides[1].shots <= sides[1].budget);
      if (which === 'peer') assert(sides[0].paired && sides[0].suppressionSamples);
    }
    if (mode) {
      assert(stills.length > 0);
      assert.equal(
        Object.values(blocks).reduce((a, b) => a + b, 0),
        w.tick,
      );
    }
  }
  return {
    ...header,
    seed: setup.seed,
    setup: setup.id,
    setupRevision: m.revision,
    sha256: sha(serializeScenario(setup)),
    orders: m.orders.length,
    tick: w.tick,
    reason: s.score.reason,
    winner: w.winnerArmyId,
    digest: w.getStateDigest(),
    individuallySimulated: w.agentCount,
    groups: s.groups.length,
    peakFlights: peakRules,
    capacityRefusals: s.unserved,
    unspentOnRemovedMembers: lostAmmo,
    sides,
    turns,
    ...(which === 'mixed' ? { causal, responses, traces } : {}),
    ...(mode
      ? {
          originalSha256: sha(readFileSync(ownerFile, 'utf8')),
          stills,
          afterTickStates: blocks,
          ammoTransitions: sampleHistory,
          specialistGroups: all.filter((g) => g.role === 'relay' || g.role === 'support'),
        }
      : {}),
  };
}
const report = which === 'controls' ? controls() : run();
if (values.out) writeFileSync(values.out, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
