/** Real-play evidence for the two levels of command. Only the diagnostic
 * copy loses a single delayed friendly dispatch. Neither policy receives
 * the observer's measurements or the result of any counterfactual. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState, unpackFormationIdx } from '@battlelab/simulation-core';
import {
  createMission,
  type ArmyId,
  type GeneralMode,
  type ScenarioV1,
  RULES_REVISION,
  serializeScenario,
} from '@battlelab/scenario-schema';
import { createHash } from 'node:crypto';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { MAX_DISPATCH_AGE, type Situation } from '../../packages/simulation-core/src/v3/fieldState.js';
import type { CommandMode } from '../../packages/simulation-core/src/v3/chain/types.js';
import { checked } from '../v3-panel/command-fixture.js';

export function fieldSetup(board: string, seed: number, mode: CommandMode & GeneralMode) {
  const s =
    board === 'mixed'
      ? createMission('ridge', { outriders: true })
      : board === 'challenge' || board === 'peer'
        ? createMission('relay', { opponent: board === 'challenge' ? 'mounted' : 'peer', opponents: 250 })
        : loadGame(board)!;
  assert(s?.mission);
  s.mission.engine = 'command-v1';
  s.mission.generals = [mode, mode];
  s.seed = seed;
  return checked(s);
}

const sides = [0, 1] as const;
const round = (n: number) => Math.round(n * 1000) / 1000;
function decision(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current;
  const r = s.generalDecision!.sides[side],
    c = r.chain!;
  assert(c && r.lastReviewTick === w.tick && !r.neuralFallback);
  const orders = r.recipients.map((job) => {
    const j = job.groupIndex,
      g = s.groups[j],
      a = g.field!.order;
    assert(job.accepted && a.issuer);
    return {
      j,
      id: job.groupId,
      post: job.post,
      task: job.task,
      method: a.method,
      partner: a.partner,
      target: [a.x, a.z],
      issuer: a.issuer,
    };
  });
  return {
    directive: c.directive,
    focus: c.focus,
    selectedSource: c.report?.source,
    transfers: c.transfers,
    commanders: c.commanders.map((cmd) => ({ slot: cmd.slot, members: cmd.members, tactic: cmd.tactic })),
    orders,
  };
}
type Decision = ReturnType<typeof decision>;
type Frame = ReturnType<BattleSimulation['captureSnapshot']>;
function play(setup: ScenarioV1) {
  const choices = new Map<ArmyId, Decision>();
  const w = new BattleSimulation(setup, false, undefined, undefined, undefined, () => {
    for (const side of sides) choices.set(side, decision(w, side));
  });
  return { w, choices };
}
function result(w: BattleSimulation) {
  const s = w.mission!.current;
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: s.score.reason,
    present: s.score.present,
    controlTicks: s.score.controlTicks,
    digest: w.getStateDigest(),
  };
}
// Ignore differences in labels, order of the jobs and the text of an
// explanation. Require different work to be issued to an actual unit.
function work(a: Decision['orders'][number]) {
  return [a.j, a.post, a.task, a.method, a.partner, a.target];
}
function jobs(x: Decision) {
  return x.orders
    .slice()
    .sort((a, b) => a.j - b.j)
    .map(work);
}
function responses(w: BattleSimulation, x: Decision, y: Decision, frame: Frame) {
  const jobs = x.orders.filter(
    (a) => !y.orders.some((b) => b.j === a.j && digestState(work(b)) === digestState(work(a))),
  );
  return jobs.map((job) => {
    const { j, target } = job;
    const f = frame.formations[j];
    const g = frame.mission!.groups[j];
    return {
      unit: w.formations[j].id,
      j,
      role: g.profile.role,
      goal: target,
      start: [f.centroidX, f.centroidZ],
      oldGoal: [g.goalX, g.goalZ],
      startInside: g.field!.inside,
      order: job,
      progress: 0,
      peakInside: 0,
      firstAct: -1,
      moved: -1,
      entered: -1,
      ended: -1,
    };
  });
}
type Flight = { tick: number; unit: string; source: number; left: number; contact: number; intent: string };
type Change = { tick: number; unit: string; real: number[]; missing: number[] };
type Impact = { flight?: Flight; tick: number; target?: number; kind: string };
function watchResponses(w: BattleSimulation, issued: number, units: ReturnType<typeof responses>) {
  for (const row of units) {
    if (row.ended >= 0) continue;
    const f = w.formations[row.j],
      g = w.mission!.current.groups[row.j];
    if (g.assignedAt !== issued || !f.aliveCount || g.lock || f.isRouting) {
      row.ended = w.tick;
      continue;
    }
    const pos = [f.centroidX, f.centroidZ],
      v = g.field!;
    const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    row.progress = Math.max(row.progress, round(distance(row.start, row.goal) - distance(pos, row.goal)));
    row.peakInside = Math.max(row.peakInside, v.inside);
    if (row.entered < 0 && v.inside > 0 && !row.startInside) row.entered = w.tick;
    if (row.firstAct < 0 && v.stats.lastAction >= issued) row.firstAct = w.tick;
    if (row.moved < 0 && distance(row.start, pos) > 1) row.moved = w.tick;
  }
}
function compare(
  w: BattleSimulation,
  copy: BattleSimulation,
  events: { motion?: Change; combat?: Change; inside?: number; control?: number },
) {
  const a = w.mission!.current,
    b = copy.mission!.current;
  if (a.score.controlTicks?.some((p, i) => p !== b.score.controlTicks?.[i])) events.control ??= w.tick;
  if (a.score.inside.some((p, i) => p !== b.score.inside[i])) events.inside ??= w.tick;
  if (events.motion && events.combat) return;
  for (const f of w.formations) {
    const j = f.index,
      g = copy.formations[j];
    const diff = (real: number[], missing: number[]) =>
      real.some((v, k) => v !== missing[k]) ? { tick: w.tick, unit: f.id, real, missing } : undefined;
    events.motion ??= diff([f.centroidX, f.centroidZ], [g.centroidX, g.centroidZ]);
    events.combat ??= diff(
      [a.groups[j].tokens, f.aliveCount, a.groups[j].field!.stats.damage],
      [b.groups[j].tokens, g.aliveCount, b.groups[j].field!.stats.damage],
    );
  }
}
function eligible(w: BattleSimulation) {
  // This copy is made at the end of the last tick *before* a review.
  if (w.tick % 100 !== 19) return [];
  const s = w.mission!.current;
  return s.command!.dispatches.filter(
    (r) =>
      ['losses', 'pressure', 'withdrawal'].includes(r.cause) &&
      r.arrives <= w.tick + 1 &&
      r.observed <= w.tick &&
      w.tick + 1 - r.observed <= MAX_DISPATCH_AGE &&
      !s.groups[r.source].lock &&
      s.groups[r.source].field!.order.tick <= r.observed,
  );
}
function erase(w: BattleSimulation, r: Situation) {
  const list = w.mission!.current.command!.dispatches;
  const index = list.findIndex(
    (x) =>
      x.source === r.source && x.observed === r.observed && x.arrives === r.arrives && x.cause === r.cause,
  );
  assert(index >= 0);
  assert.deepEqual(list[index], r);
  list.splice(index, 1);
}
function counterfactual(
  setup: ScenarioV1,
  before: Frame,
  prefix: string,
  report: Situation,
  side: ArmyId,
  actual: Decision,
) {
  const copy = play(setup);
  copy.w.resumeMission(before);
  assert.equal(copy.w.getStateDigest(), prefix);
  erase(copy.w, report);
  copy.w.step();
  const alternative = copy.choices.get(side)!;
  const changed = digestState(jobs(actual)) !== digestState(jobs(alternative));
  return { copy: copy.w, alternative, changed };
}
type Counts = Record<string, number>;
const add = (m: Counts, k: string) => (m[k] = (m[k] ?? 0) + 1);

export function demonstrate(setup: ScenarioV1, limit?: number) {
  const { w, choices } = play(setup);
  const { current: s, spec } = w.mission!,
    h = s.command!;
  const budget = s.groups.map((g) => g.tokens);
  const supply = () => s.groups.reduce((a, g) => a + g.tokens + g.stats.spent, 0);
  let last = supply(),
    tests = 0;
  const flights = new Map<number, Flight>(),
    impacts = new Map<number, Impact>();
  type Setback = {
    tick: number;
    damageTaken: number;
    lost: number;
    stress: number;
    fieldLossTick: number;
    lastImpact: number;
  };
  const recorded = s.groups.map(() => new Map<number, Setback>());
  const prior = s.groups.map((g) => ({ taken: g.field!.stats.taken, dead: 0 }));
  const rosterSizes = new Set<number>();
  const tactics: Counts = {},
    methods: Counts = {},
    directives: Counts = {};
  const swaps: { tick: number; unit: string; from: number; to: number }[] = [];
  const timings = s.groups.map(() => ({ movingShot: -1, contact: -1, charge: -1, recovery: -1, shield: -1 }));
  const events: { motion?: Change; combat?: Change; inside?: number; control?: number } = {};
  let effect:
    | {
        tick: number;
        source: string;
        side: ArmyId;
        reported: Situation;
        earlierImpact?: Impact;
        setback?: Setback;
        prefix: string;
        actual: Decision;
        alternative: Decision;
        orders: ReturnType<typeof responses>;
      }
    | undefined;
  let branch: BattleSimulation | undefined;
  const horizon = limit ?? spec.seconds * 20;
  while (w.tick < horizon && w.winnerArmyId < 0) {
    const offered = branch ? [] : eligible(w);
    const checkpoint = offered.length
      ? { frame: w.captureSnapshot(), prefix: w.getStateDigest() }
      : undefined;
    w.step();
    if (branch && branch.winnerArmyId < 0) branch.step();
    if (w.tick % 100 === 20) {
      for (const side of sides) {
        const choice = choices.get(side)!;
        add(directives, choice.directive);
        for (const c of choice.commanders) {
          rosterSizes.add(c.members.length);
          add(tactics, c.tactic);
        }
        for (const o of choice.orders) add(methods, s.groups[o.j].profile.role + '/' + (o.method ?? o.task));
        for (const t of choice.transfers)
          if (t.from >= 0)
            swaps.push({ unit: w.formations[t.unit].id, from: t.from, to: t.to, tick: w.tick });
      }
      if (checkpoint) {
        const { frame, prefix } = checkpoint;
        for (const report of offered) {
          const source = w.formations[report.source],
            side: ArmyId = source.armyId;
          const actual = choices.get(side)!;
          tests++;
          const { copy, alternative, changed } = counterfactual(setup, frame, prefix, report, side, actual);
          if (!changed) continue;
          // Leave both actors and all other reports, orders and physics intact.
          // A separate undeleted copy must reproduce the actual transition.
          const control = play(setup);
          control.w.resumeMission(frame);
          control.w.step();
          assert.equal(w.getStateDigest(), control.w.getStateDigest());
          assert.deepEqual(control.choices.get(side), actual);
          assert.deepEqual(choices.get(side === 0 ? 1 : 0), decision(copy, side === 0 ? 1 : 0));
          branch = copy;
          effect = {
            tick: w.tick,
            source: source.id,
            side,
            reported: report,
            earlierImpact: impacts.get(report.source),
            setback: recorded[report.source].get(report.eventTick),
            prefix,
            actual,
            alternative,
            orders: responses(w, actual, alternative, frame),
          };
          break;
        }
      }
    }
    if (branch && effect) {
      if (branch.tick === w.tick) compare(w, branch, events);
      watchResponses(w, effect.tick, effect.orders);
    }
    // The newest launch and first logged impact share the individual ID.
    // We only link an earlier launch, never a new one on this same tick.
    for (let k = h.history.length - 1; k >= 0; k--) {
      const e = h.history[k];
      if (e.tick !== w.tick) break;
      if (e.kind !== 'effect' || e.counterpart === undefined || impacts.has(e.group)) continue;
      const flight = e.text.startsWith('Ranged contact') ? flights.get(e.counterpart) : undefined;
      impacts.set(e.group, {
        tick: w.tick,
        kind: e.text,
        target: e.member,
        ...(flight && flight.tick < w.tick && { flight }),
      });
    }
    for (let j = 0; j < w.projCount; j++) {
      if (w.projMeta[j * 4] !== 0) continue;
      const i = w.projMeta[4 * j + 3],
        index = unpackFormationIdx(w.identityPacked[i]),
        g = s.groups[index];
      flights.set(i, {
        tick: w.tick,
        unit: w.formations[index].id,
        source: i,
        contact: g.contact?.tick ?? -1,
        intent: g.intent,
        left: w.ammo[i],
      });
    }
    for (const f of w.formations) {
      const i = f.index,
        g = s.groups[i],
        v = g.field!,
        t = timings[i];
      const history = recorded[i];
      if (!branch && (v.lastImpact === w.tick || v.lossTick === w.tick)) {
        history.set(w.tick, {
          tick: w.tick,
          damageTaken: round(v.stats.taken - prior[i].taken),
          lost: f.deaths - prior[i].dead,
          stress: round(v.stress),
          fieldLossTick: v.lossTick,
          lastImpact: v.lastImpact,
        });
      }
      prior[i].taken = v.stats.taken;
      prior[i].dead = f.deaths;
      if (t.movingShot < 0 && v.stats.harrying) t.movingShot = w.tick;
      if (t.contact < 0 && v.stats.shocks) {
        t.contact = w.tick;
        t.charge = v.chargeStart;
      }
      if (t.contact > 0 && t.recovery < 0 && w.tick > t.contact && g.intent === 'recover')
        t.recovery = w.tick;
      if (t.shield < 0 && v.stats.deflected) t.shield = w.tick;
    }
    const available = supply();
    assert(available <= last);
    last = available;
  }
  if (branch) while (branch.winnerArmyId < 0 && branch.tick < horizon) branch.step();
  if (!limit) assert(w.winnerArmyId >= 0 && (!branch || branch.winnerArmyId >= 0));
  const groups = s.groups.map((g, j) => {
    const f = w.formations[j],
      v = g.field!,
      a = v.stats;
    assert.equal(f.initialCount, f.aliveCount + f.deaths + f.movement.withdrawn);
    assert(g.stats.spent <= budget[j]);
    return {
      id: f.id,
      side: f.armyId,
      role: g.profile.role,
      drill: g.profile.drill,
      initial: f.initialCount,
      alive: f.aliveCount,
      stock: budget[j],
      spent: g.stats.spent,
      remaining: g.tokens,
      paired: a.paired,
      harrying: a.harrying,
      braced: a.braced,
      deflected: round(a.deflected),
      charges: a.charges,
      hits: a.shocks,
      recoveries: a.recoveries,
      damage: round(a.damage),
      supported: a.supported,
      timings: timings[j],
    };
  });
  const armies = sides.map((side) => {
    const units = groups.filter((g) => g.side === side);
    const sum = (
      k:
        | 'initial'
        | 'stock'
        | 'spent'
        | 'harrying'
        | 'braced'
        | 'deflected'
        | 'charges'
        | 'hits'
        | 'paired'
        | 'recoveries',
    ) => round(units.reduce((a, g) => a + g[k], 0));
    return {
      initial: sum('initial'),
      stock: sum('stock'),
      spent: sum('spent'),
      harrying: sum('harrying'),
      braced: sum('braced'),
      deflected: sum('deflected'),
      charges: sum('charges'),
      hits: sum('hits'),
      recoveries: sum('recoveries'),
      paired: sum('paired'),
    };
  });
  return {
    id: setup.id,
    rules: RULES_REVISION,
    seed: setup.seed,
    controllers: spec.generals,
    sha256: createHash('sha256').update(serializeScenario(setup)).digest('hex'),
    ordinary: result(w),
    missing: branch ? result(branch) : null,
    tests,
    effect,
    events,
    sizes: [...rosterSizes].sort((a, b) => a - b),
    swaps,
    directives,
    tactics,
    methods,
    armies,
    groups,
  };
}
