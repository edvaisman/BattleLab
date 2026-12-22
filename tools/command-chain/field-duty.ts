/** Ask the same sector to press or protect for one review. The normal
 * engine constructs and applies both options. Nothing changes in the player. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';
import { chooser, dispatch, open, reference, result, setup, type Fixture } from './field-menu.js';

type Stance = 'press' | 'protect';
const opposite = (id: Stance) => (id === 'press' ? 'protect' : 'press');
export function option(plans: DirectivePlan[], i: number) {
  const p = plans[i];
  if ((p.id !== 'press' && p.id !== 'protect') || p.focus < 0 || p.transfers.length) return -1;
  const id = opposite(p.id);
  return plans.findIndex((q) => q.id === id && q.focus === p.focus && q.transfers.length === 0);
}
function tally() {
  return {
    reviews: 0,
    multi: 0,
    offersPress: 0,
    offersBoth: 0,
    chosenPress: 0,
    chosenProtect: 0,
    pairPress: 0,
    pairProtect: 0,
  };
}
type Request = {
  tick: number;
  focus: number;
  chosen: Stance;
  other: Stance;
  input: string;
  index: number;
  replacement: number;
  gap: number;
  sight?: number;
  news?: { cause: string; observed: number; arrives: number };
};
type Local = { changedRank: boolean; changedScores: boolean; changedState: boolean; menu: string[] };
function pose(w: BattleSimulation, units: number[]) {
  const groups = w.mission!.current.groups;
  return units.map((j) => {
    const f = w.formations[j];
    return { x: f.centroidX, z: f.centroidZ, inside: groups[j].field!.inside };
  });
}
function compare(a: ReturnType<typeof pose>[], b: ReturnType<typeof pose>[], forward: number[]) {
  const n = Math.min(a.length, b.length);
  assert(n > 0 && n <= 100);
  const motion = a.slice(0, n).findIndex((p, t) => p.some((f, j) => f.x !== b[t][j].x || f.z !== b[t][j].z));
  const inside = a.slice(0, n).findIndex((p, t) => p.some((f, j) => f.inside !== b[t][j].inside));
  const advance =
    forward.reduce((v, sign, j) => v + sign * (a[n - 1][j].z - b[n - 1][j].z), 0) / forward.length;
  return { commonTicks: n, firstMove: motion, firstInside: inside, forwardDelta: advance };
}

export function duty(job: Fixture) {
  const side = job.seat,
    other = side === 0 ? 1 : 0;
  const actor = chooser(job, reference, 'released');
  const first = tally(),
    later = tally();
  let phase: 'natural' | 'repeat' | 'switch' = 'natural';
  let reading: Request | undefined;
  let event: Request | undefined;
  let local: Local | undefined;
  let snapshot: ReturnType<BattleSimulation['captureSnapshot']> | undefined;
  let applied = 0;
  const policy: Council = {
    fingerprint: actor.fingerprint,
    pick(...args) {
      const pick = actor.pick(...args);
      const [b, slot, duty, units, options, prior] = args;
      if (b.v.side !== side) return pick;
      if (slot >= 0) {
        if (event?.tick === b.v.tick && event.focus === slot) {
          assert(duty === 'press' || duty === 'protect');
          // Read-only check inspired by Neon delegation. Freeze the actual menu
          // and change only the duty input. Never use this choice in the world.
          const probe = actor.pick(b, slot, opposite(duty), units, options, prior);
          local = {
            changedRank: pick.index !== probe.index,
            changedScores: pick.logits.some((x, i) => x !== probe.logits[i]),
            changedState: digestState(pick.memory) !== digestState(probe.memory),
            menu: options.map((o) => o.id),
          };
        }
        return pick;
      }
      assert(options.every((p) => 'transfers' in p));
      const plans = options as DirectivePlan[];
      const selected = plans[pick.index];
      const j = option(plans, pick.index);
      const n = b.v.tick === 20 ? first : later;
      if (phase === 'natural') {
        n.multi++;
        n.offersPress += Number(plans.some((p) => p.id === 'press'));
        n.offersBoth += Number(plans.some((_, i) => option(plans, i) >= 0));
        if (j >= 0) {
          if (selected.id === 'press') n.pairPress++;
          else n.pairProtect++;
        }
      }
      if (b.v.tick < 120 || j < 0 || (event && b.v.tick !== event.tick)) return pick;
      const news = selected.report;
      if (news) assert(news.arrives <= b.v.tick && news.observed <= news.arrives);
      const chosen = selected.id as Stance;
      const found: Request = {
        tick: b.v.tick,
        focus: selected.focus,
        chosen,
        other: opposite(chosen),
        index: pick.index,
        replacement: j,
        input: digestState([observe(b, slot, duty, units, options), options, prior, pick]),
        gap: pick.logits[pick.index] - pick.logits[j],
        sight: b.contact?.observed,
        news: news && { cause: news.cause, observed: news.observed, arrives: news.arrives },
      };
      if (event) assert.deepEqual(found, event);
      else {
        assert(phase === 'natural');
        event = found;
      }
      reading = found;
      applied++;
      return phase === 'switch' ? { ...pick, index: j } : pick;
    },
  };

  type Work = ReturnType<typeof dispatch>;
  type Issued = {
    tactic: string;
    choices: number;
    units: number[];
    forward: number[];
    orders: Work['work'];
    other: string;
    local?: Local;
  };
  let issue: Issued | undefined;
  const issued: unknown[] = [];
  const w: BattleSimulation = new BattleSimulation(setup(job), false, undefined, undefined, policy, () => {
    if (job.id === 'v3_district' && w.tick === 20) return;
    const s = w.mission!.current,
      c = s.generalDecision!.sides[side].chain!;
    if (phase === 'natural') {
      const n = w.tick === 20 ? first : later;
      n.reviews++;
      n.chosenPress += Number(c.directive === 'press');
      n.chosenProtect += Number(c.directive === 'protect');
      if (c.choices === 1) assert(c.directive === 'continue');
    }
    if (!reading || w.tick < reading.tick) return;
    const own = dispatch(w, side);
    if (own.work.length) issued.push([w.tick, own.work]);
    if (reading.tick !== w.tick) return;
    const k = c.commanders[reading.focus];
    assert(c.focus === reading.focus && !c.transfers.length && k.members.length);
    assert.equal(c.directive, phase === 'switch' ? reading.other : reading.chosen);
    assert.equal(k.duty, c.directive);
    assert.equal(k.choices, local?.menu.length ?? 1);
    const group = (i: number) => k.members.includes(i);
    const forward = k.members.map(
      (i) =>
        Math.sign(s.score.zones[k.post].z - s.groups[i].homeZ) || -Math.sign(w.formations[i].centroidZ) || -1,
    );
    issue = {
      tactic: k.tactic,
      choices: k.choices,
      units: k.members.slice(),
      forward,
      orders: own.work.filter((o) => group(o.j)),
      local,
      other: digestState([
        dispatch(w, other),
        own.members,
        own.transfers,
        c.memory,
        own.work.filter((o) => !group(o.j)),
      ]),
    };
  });
  const common = open(w, job),
    limit = w.mission!.spec.seconds * 20;
  const finish = () => {
    const data: ReturnType<typeof pose>[] = [];
    assert(issue && reading && applied === 1 && w.tick === reading.tick);
    const start = w.tick;
    for (;;) {
      if (w.tick < start + 100) data.push(pose(w, issue.units));
      if (w.winnerArmyId >= 0 || w.tick === limit) break;
      w.step();
    }
    return { out: { ...issue, ordersAfter: digestState(issued), end: result(w, side) }, data };
  };
  while (w.winnerArmyId < 0 && w.tick < limit) {
    if (w.tick >= 119 && w.tick % 100 === 19) snapshot = w.captureSnapshot();
    w.step();
    if (event) break;
  }
  const meta = { ...job, common, field: w.mission!.spec.commandRules ?? 'original', first, later };
  if (!event) {
    assert(!applied);
    return { ...meta, event: null, base: result(w, side) };
  }
  assert(snapshot);
  const normal = finish(),
    prefix = digestState(snapshot);
  const replay = (mode: 'repeat' | 'switch') => {
    phase = mode;
    applied = 0;
    issue = undefined;
    local = undefined;
    reading = undefined;
    issued.length = 0;
    w.restoreSnapshot(snapshot!);
    assert.equal(digestState(w.captureSnapshot()), prefix, 'Pre-review snapshot changed');
    w.step();
    return finish();
  };
  const repeat = replay('repeat');
  assert.deepEqual(repeat, normal, 'Original did not reproduce');
  const altered = replay('switch');
  assert.equal(normal.out.other, altered.out.other, 'Other orders, rosters or army memory changed at issue');
  assert.deepEqual(normal.out.units, altered.out.units);
  assert.deepEqual(normal.out.forward, altered.out.forward);
  const [press, protect] = event.chosen === 'press' ? [normal, altered] : [altered, normal];
  const response = compare(press.data, protect.data, press.out.forward);
  const changed = digestState(press.out.orders) !== digestState(protect.out.orders);
  return {
    ...meta,
    event,
    prefix,
    originalRepeated: true,
    changed,
    response,
    press: press.out,
    protect: protect.out,
    base: normal.out.end,
  };
}
