/** Compare an extremely small legal change through the ordinary game.
 * Keep all information about the other worker, battle and future outside
 * the policy. We never call a local planner to see what it would do. */
import { strict as assert } from 'node:assert';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { field } from '../../../../apps/web/src/desk/engine.js';
import { finish } from '../../../../apps/web/src/desk/report.js';
import { first, type Setup } from '../../../../apps/web/src/desk/rules.js';
import type { Council, Proposal } from '../../../../packages/simulation-core/src/v3/chain/review.js';
import { policyFor } from '../../../../packages/simulation-core/src/v3/chain/controller.js';

const army = policyFor('neural-v2');
export const fields = [
  'v3_contested_ridge',
  'v4_wooded_valley',
  'v4_open_steppe',
  'v3_mixed_crossing',
] as const;
export function agenda() {
  return fields.flatMap((field, i) =>
    Array.from({ length: 8 }, (_, j) =>
      (['daring-v1', 'balanced-v1'] as const).flatMap((rival) =>
        ([0, 1] as const).map((side) => ({
          setup: { ...first, field, rival, side, seed: 60_000_000 + 10_000 * i + j },
          control: !j && rival === 'daring-v1' && side === 0,
        })),
      ),
    ).flat(),
  );
}
export function matchPost(options: Proposal[], normal: number, foot: ReadonlySet<number>) {
  const current = options[normal]?.id;
  if (current !== 'near' && current !== 'spread') return;
  const near = options.findIndex((p) => p.id === 'near'),
    spread = options.findIndex((p) => p.id === 'spread');
  const n = options[near],
    s = options[spread];
  if (!n || !s || !('orders' in n) || !('orders' in s) || n.orders.length !== 1 || s.orders.length !== 1)
    return;
  const a = n.orders[0],
    b = s.orders[0];
  if (
    !foot.has(a.groupIndex) ||
    a.task !== 'support' ||
    a.method !== 'cover' ||
    a.releaseReserve ||
    a.handoff
  )
    return;
  if (!(Math.abs(Math.abs(a.x - b.x) - 0.96) < 1e-8)) return;
  // Tactic labels may differ, but there can be no second changed assignment.
  if (
    a.groupIndex !== b.groupIndex ||
    a.groupId !== b.groupId ||
    a.z !== b.z ||
    b.method !== a.method ||
    b.task !== a.task ||
    b.post !== a.post ||
    b.partner !== a.partner ||
    b.releaseReserve ||
    b.handoff ||
    a.reason !== b.reason
  )
    return;
  return {
    near,
    spread,
    unit: a.groupIndex,
    partner: a.partner,
    post: a.post,
    z: a.z,
    x: [a.x, b.x],
    current,
  };
}

type Snapshot = ReturnType<BattleSimulation['captureSnapshot']>;
type Intervention = NonNullable<ReturnType<typeof matchPost>> & {
  tick: number;
  slot: number;
  prior: string;
  normal: number;
  duty: string;
  memory: number;
  after: string;
  labels: string[];
};
type Branch = 'near' | 'spread';
type Job = {
  setup: Setup;
  control: boolean;
  exact?: { tick: number; slot: number };
  opening?: { tick: number; focus: number };
};

function policies(job: Job, change?: Branch) {
  const { setup } = job;
  const game = field(setup);
  const rival = policyFor(setup.rival);
  const foot = new Set(
    game.formations.flatMap((f, i) =>
      f.armyId === setup.side && !f.rider && f.unitType === 'archers' ? [i] : [],
    ),
  );
  assert.equal(foot.size, 2);
  const mark: { decision?: Intervention; opening: number } = { opening: 0 };
  const policy: Council = {
    fingerprint: 'command-desk-v1',
    pick(...args) {
      const [b, slot, duty, units, menu] = args;
      assert.equal(b.v.vision, 'fair-reports');
      assert.equal(b.fieldRevision, 'profiles-v8');
      if (b.v.side !== setup.side) return rival.pick(...args);
      const vote = army.pick(...args);
      assert(vote.memory);
      const tick = b.v.tick;
      if (slot === -1 && tick === job.opening?.tick) {
        const index = menu.findIndex(
          (m) => m.id === 'reinforce' && 'focus' in m && m.focus === job.opening?.focus,
        );
        assert(index >= 0);
        mark.opening++;
        return { ...vote, index };
      }
      if (
        slot < 0 ||
        tick < 1020 ||
        mark.decision ||
        (job.exact && (tick !== job.exact.tick || job.exact.slot !== slot))
      )
        return vote;
      const choice = matchPost(menu, vote.index, foot);
      if (!choice) return vote;
      const u = units.find((q) => q.index === choice.unit);
      assert(u && u.available && !u.mounted);
      const reset = army.pick(b, slot, duty, units, menu, undefined);
      mark.decision = {
        ...choice,
        tick,
        slot,
        prior: digestState(args),
        normal: vote.index,
        duty,
        memory: reset.index,
        after: digestState(vote.memory),
        labels: menu.map((q) => q.id),
      };
      return change ? { ...vote, index: choice[change] } : vote;
    },
  };
  return { game, policy, mark };
}

function accepted(w: BattleSimulation) {
  const m = w.mission!.current;
  return m.generalDecision!.sides.map((v) => {
    assert(v.vision === 'fair-reports' && !v.neuralFallback && v.lastReviewTick === w.tick);
    return v.recipients
      .filter((r) => r.accepted)
      .map((r) => {
        const unit = r.groupIndex,
          g = m.groups[unit],
          o = g.field!.order;
        assert(!g.lock && g.assignedAt === w.tick && o.issuer);
        return {
          unit,
          slot: o.issuer.slot,
          task: o.task,
          method: o.method,
          partner: o.partner,
          post: r.post,
          x: g.goalX,
          z: g.goalZ,
        };
      })
      .sort((a, b) => a.unit - b.unit);
  });
}
function sample(w: BattleSimulation, unit: number) {
  const g = w.mission!.current.groups[unit],
    f = w.formations[unit],
    v = g.field!;
  const r = (x: number) => Math.round(x * 10000) / 10000;
  return {
    tick: w.tick,
    position: [r(f.centroidX), r(f.centroidZ)],
    anchor: [r(f.anchorX), r(f.anchorZ)],
    intent: g.intent,
    reason: g.reason,
    leg: v.leg ? [r(v.leg.x), r(v.leg.z), v.leg.expires] : null,
    sight: v.front && [r(v.front.x), r(v.front.z), v.front.count],
    assigned: g.assignedAt,
    post: [r(g.goalX), r(g.goalZ)],
    alive: f.aliveCount,
    shots: g.stats.spent,
    supported: v.stats.supported,
    deflected: v.stats.deflected,
    taken: v.stats.taken,
    contacts: v.stats.contacts,
    damage: v.stats.damage,
    inside: v.inside,
  };
}
function frame(w: BattleSimulation, unit: number) {
  const s = w.mission!.current,
    g = s.groups[unit],
    a = g.field!,
    l = a.leg;
  return {
    tick: w.tick,
    leg: l ? [l.intent, l.x, l.z, l.facing, l.expires, g.intent] : [g.intent],
    anchors: w.formations.flatMap((f) => [f.anchorX, f.anchorZ]),
    motion: w.tick % 5 === 0 ? w.formations.flatMap((f) => [f.centroidX, f.centroidZ]) : [],
    people: w.formations.map((f) => f.aliveCount),
    shots: s.groups.map((g) => g.stats.spent),
    control: [...s.score.controlTicks!],
    orders: w.tick % 100 === 20 ? accepted(w) : null,
  };
}
type Frame = ReturnType<typeof frame>;
function simulate(job: Job, from?: Snapshot, change?: Branch) {
  const { game, policy, mark } = policies(job, change);
  const w = new BattleSimulation(game, false, undefined, undefined, policy);
  if (from) w.restoreSnapshot(structuredClone(from));
  let start: Snapshot | undefined,
    prefix: string | undefined,
    before: ReturnType<typeof sample>[] = [];
  const frames: Frame[] = [];
  const marks: ReturnType<typeof sample>[] = [];
  const intervals: { tick: number; through: number; intent: string; reason: string }[] = [];
  let reassigned: number | null = null,
    origin: ReturnType<typeof sample> | undefined;
  while (w.winnerArmyId < 0) {
    if (
      !mark.decision &&
      w.tick % 100 === 19 &&
      w.tick >= 1019 &&
      (!job.exact || w.tick + 1 === job.exact.tick)
    ) {
      start = w.captureSnapshot();
      // We can inspect the saved snapshot after eligibility is known.
      before = game.formations.flatMap((f, i) =>
        f.armyId === job.setup.side && f.unitType === 'archers' ? [sample(w, i)] : [],
      );
    }
    w.step();
    if (!mark.decision) continue;
    const d = mark.decision;
    const g = w.mission!.current.groups[d.unit];
    const span = w.tick - d.tick;
    if (!span) {
      assert(start);
      prefix = digestState(start);
      const ids = game.formations.flatMap((f, i) =>
        f.armyId === job.setup.side && f.unitType === 'archers' ? [i] : [],
      );
      origin = before[ids.indexOf(d.unit)];
      assert(origin && origin.tick === d.tick - 1);
    }
    const f = frame(w, d.unit);
    frames.push(f);
    if (!span) {
      const orders = f.orders![job.setup.side];
      const o = orders.find((q) => q.unit === d.unit);
      assert(
        o &&
          o.x === d.x[(change ?? d.current) === 'near' ? 0 : 1] &&
          o.z === d.z &&
          o.method === 'cover' &&
          o.task === 'support' &&
          o.slot === d.slot &&
          o.partner === d.partner &&
          o.post === d.post,
      );
    }
    if (g.assignedAt !== d.tick && reassigned === null) reassigned = w.tick;
    if (span > 600) continue;
    if (span === 0 || span === 5 || span === 25 || span === 29 || span % 100 === 0)
      marks.push(sample(w, d.unit));
    const old = intervals.at(-1);
    if (old && old.intent === g.intent && old.reason === g.reason) old.through = w.tick;
    else intervals.push({ tick: w.tick, through: w.tick, intent: g.intent, reason: g.reason });
  }
  if (!change) assert.equal(mark.opening, Number(!!job.opening));
  const ending = finish(w, job.setup.side),
    digest = w.getStateDigest();
  const trace = mark.decision
    ? {
        prefix,
        origin,
        initial: frames[0].orders,
        marks,
        intervals,
        reassigned,
        frameDigest: digestState(frames),
        ending,
        digest,
      }
    : null;
  return { decision: mark.decision, ending, digest, frames, trace, start };
}
type Run = ReturnType<typeof simulate>;

function difference(a: Run, b: Run, side: number) {
  assert.deepEqual(a.decision, b.decision);
  const d = a.decision;
  assert(d && a.trace && b.trace && a.trace.prefix && a.trace.prefix === b.trace.prefix);
  assert.deepEqual(a.trace.origin, b.trace.origin);
  const omit = (x: Run) =>
    x.trace!.initial!.map((orders, i) => orders.filter((q) => i !== side || q.unit !== d.unit));
  assert.deepEqual(omit(a), omit(b));
  const n = Math.min(a.frames.length, b.frames.length);
  const first = (k: Exclude<keyof Frame, 'tick' | 'orders'>) => {
    for (let i = 0; i < n; i++) {
      const u = a.frames[i][k],
        v = b.frames[i][k];
      assert.equal(a.frames[i].tick, b.frames[i].tick);
      if (u.length !== v.length || u.some((x, j) => x !== v[j])) {
        const j = u.findIndex((x, j) => x !== v[j]);
        return { tick: a.frames[i].tick, index: j, near: u[j] ?? null, spread: v[j] ?? null };
      }
    }
    return null;
  };
  const work = (i: number) => {
    for (let j = 1; j < n; j++) {
      const x = a.frames[j].orders?.[i],
        y = b.frames[j].orders?.[i];
      if (x && JSON.stringify(x) !== JSON.stringify(y)) return { tick: a.frames[j].tick, near: x, spread: y };
    }
    return null;
  };
  return {
    until: d.tick + n - 1,
    leg: first('leg'),
    anchors: first('anchors'),
    motion: first('motion'),
    people: first('people'),
    shots: first('shots'),
    control: first('control'),
    own: work(side),
    rival: work(1 - side),
  };
}

export function study(job: Job, duplicate: boolean) {
  const a = simulate(job);
  let control: { native: string; desk: string; fingerprints: string[] } | undefined;
  if (job.control) {
    const w = new BattleSimulation(field(job.setup), false);
    while (w.winnerArmyId < 0) w.step();
    assert.deepEqual(finish(w, job.setup.side), a.ending);
    // An uninstrumented battle identifies policies separately per seat.
    // The exercise adapter has one ID on both. Require the exact default
    // IDs first, change only those two labels on a detached snapshot,
    // and compare the entire world, including every other metadata field.
    const native = w.getStateDigest(),
      snapshot = structuredClone(w.captureSnapshot());
    const fingerprints = snapshot.mission!.generalDecision!.sides.map((p, i) => {
      const chain = p.chain!,
        actual = chain.fingerprint;
      assert.equal(actual, policyFor(i === job.setup.side ? 'neural-v2' : job.setup.rival).fingerprint);
      chain.fingerprint = 'command-desk-v1';
      return actual;
    });
    assert.equal(fingerprints.length, 2);
    const desk = digestState({ scenario: w.scenario, maxHp: w.maxHp, snapshot, formations: w.formations });
    assert.equal(w.getStateDigest(), native);
    assert.equal(desk, a.digest);
    control = { native, desk, fingerprints };
  }
  if (!a.decision) return { job, control, eligible: false as const, ending: a.ending, digest: a.digest };
  assert(a.start);
  const normal = a.decision.current;
  assert(normal === 'near' || normal === 'spread');
  if (duplicate) {
    const replay = simulate(job, a.start, normal);
    assert.deepEqual(replay.decision, a.decision);
    assert.deepEqual(replay.trace, a.trace);
    assert.deepEqual(replay.frames, a.frames);
  }
  const b = simulate(job, a.start, normal === 'near' ? 'spread' : 'near');
  const [near, spread] = normal === 'near' ? [a, b] : [b, a];
  const effect = difference(near, spread, job.setup.side);
  return {
    job,
    eligible: true as const,
    control,
    duplicate,
    choice: a.decision,
    near: near.trace!,
    spread: spread.trace!,
    effect,
  };
}
