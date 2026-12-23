/** A matched, one-review intervention for credit assignment. Only the
 * simulation's Council callback ranks actions. The result observer below
 * can measure both sides but never supplies features or runs in the player. */
import assert from 'node:assert/strict';
import {
  FIELD_RULES,
  isProfile,
  type ArmyId,
  type GeneralMode,
  type ProfileMode,
} from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import { initial } from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { handoff } from './duel.js';

export interface Fixture {
  id: string;
  seed: number;
  seat: ArmyId;
  rival: 'self' | 'neural-v2' | 'command-rules' | 'fair' | ProfileMode;
}
export const reference = policyFor('neural-v2');
assert.notEqual(reference, scripted);
const mixed = ['v3_contested_ridge', 'v4_wooded_valley', 'v3_mixed_crossing'];
const district = 'v3_district';
export type Player = 'learn' | 'rules' | 'released';

export function setup({ id, seed, seat, rival }: Fixture) {
  const s = loadGame(id);
  assert(s?.mission?.engine === 'command-v1' && Number.isSafeInteger(seed));
  assert(seat === 0 || seat === 1);
  s.seed = seed;
  const field = mixed.includes(id);
  assert.equal(field, isProfile(rival));
  if (field) {
    assert.equal(FIELD_RULES, 'profiles-v8');
    s.mission.commandRules = FIELD_RULES;
    assert.equal(
      s.formations.reduce((n, f) => n + f.count, 0),
      3000,
    );
  } else assert(!s.mission.commandRules);
  const other: GeneralMode = rival === 'self' ? 'neural-v2' : rival;
  s.mission.generals = seat ? [other, 'neural-v2'] : ['neural-v2', other];
  if (id === district) {
    assert.equal(rival, 'fair');
    s.mission.generals = ['neural-v1', 'neural-v1'];
  }
  return s;
}

// The opponent remains frozen on each branch, including in self-play.
// Scripted commanders see the same options under the frozen neural General.
export function chooser(job: Fixture, actor: Council, player: Player): Council {
  return {
    fingerprint:
      player === 'learn'
        ? actor.fingerprint
        : player === 'rules'
          ? 'offline-scripted-field'
          : reference.fingerprint,
    pick(...args) {
      const [b, slot] = args;
      assert.equal(b.v.vision, 'fair-reports');
      const ours = b.v.side === job.seat;
      if (mixed.includes(job.id)) {
        assert.equal(b.fieldRevision, FIELD_RULES);
        assert.equal(b.profile, ours ? 'balanced-v1' : job.rival);
      }
      let policy: Council;
      if (ours)
        policy = slot < 0 || player === 'released' ? reference : player === 'rules' ? scripted : actor;
      else {
        assert(job.rival !== 'fair'); // Fair doesn't go through the chain.
        policy = job.rival === 'self' ? actor : job.rival === 'neural-v2' ? reference : scripted;
      }
      return policy.pick(...args);
    },
  };
}

export function open(w: BattleSimulation, job: Fixture) {
  if (job.id !== district) return;
  const groups = w.mission!.current.groups;
  const reserves = w.formations.filter((f) => !groups[f.index].released).map((f) => f.index);
  while (w.tick < 20) w.step();
  return handoff(w, job.seat ? ['fair', 'both'] : ['both', 'fair'], reserves);
}

export function result(w: BattleSimulation, seat: ArmyId) {
  const { current: s, spec } = w.mission!;
  const r = s.score,
    opp = 1 - seat;
  assert(w.winnerArmyId >= 0 && r.reason && w.tick <= spec.seconds * 20);
  const clamp = (x: number) => Math.max(-1, Math.min(1, x));
  const margin = r.controlTicks ? r.controlTicks[seat] - r.controlTicks[opp] : 0;
  const score = w.winnerArmyId === 2 ? 0.5 : Number(w.winnerArmyId === seat);
  const control = clamp(margin / Math.max(1, 20 * spec.sustain));
  const strength = clamp(r.present[seat] / s.initial[seat] - r.present[opp] / s.initial[opp]);
  return {
    winner: w.winnerArmyId,
    reason: r.reason,
    ticks: w.tick,
    score,
    control,
    strength,
    margin,
    points: r.controlTicks?.slice(),
    remaining: r.present.slice(),
    losses: w.getArmySummaries().map((a) => a.casualties),
    utility: score + 0.25 * control + 0.1 * strength,
    digest: w.getStateDigest(),
  };
}

/** Read after both dispatches. Omit descriptions, scores, and tactic labels
 * when deciding whether troops got different work. */
export function dispatch(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current;
  const m = s.generalDecision!.sides[side],
    c = m.chain;
  assert(m.vision === 'fair-reports' && !m.neuralFallback && m.lastReviewTick === w.tick);
  const work = m.recipients
    .filter((r) => r.accepted)
    .map((r) => {
      const j = r.groupIndex,
        g = s.groups[j],
        o = g.field!.order;
      assert(!g.lock && w.formations[j].armyId === side && g.assignedAt === w.tick);
      if (c) assert(o.issuer && c.commanders[o.issuer.slot].members.includes(j));
      return {
        j,
        post: r.post,
        task: r.task,
        x: g.goalX,
        z: g.goalZ,
        method: o.method,
        partner: o.partner,
      };
    })
    .sort((a, b) => a.j - b.j);
  return {
    plan: m.planId,
    focus: c?.focus,
    transfers: c?.transfers,
    members: c?.commanders.map((k) => k.members),
    work,
  };
}

type Decision = {
  tick: number;
  slot: number;
  side: ArmyId;
  duty: string;
  labels: string[];
  prior: number[];
  memory: number[];
  scores: number[];
  selected: number;
  obs: ReturnType<typeof observe>;
};
function opportunity(args: Parameters<Council['pick']>, pick: ReturnType<Council['pick']>): Decision {
  const [b, slot, duty, units, options, prior] = args;
  assert(pick.memory && slot >= 0 && options.length > 1);
  return {
    tick: b.v.tick,
    slot,
    side: b.v.side,
    duty,
    labels: options.map((o) => o.id),
    prior: prior ?? initial(slot),
    memory: pick.memory,
    scores: pick.logits,
    selected: pick.index,
    obs: observe(b, slot, duty, units, options),
  };
}

const choose = <T>(a: T[], rng: SeededRng) => a[Math.floor(rng.next() * a.length)];
const times = [20, 120, 420, 720, 1020, 1420];
const both = [0, 1] as const;
type Dispatch = ReturnType<typeof dispatch>;
function local(orders: Dispatch[], seat: ArmyId, slot: number) {
  const own = orders[seat],
    members = own.members![slot];
  const related = (o: Dispatch['work'][number]) => members.includes(o.j);
  return {
    changed: own.work.filter(related),
    others: digestState([orders[1 - seat], { ...own, work: own.work.filter((x) => !related(x)) }]),
  };
}

export function menu(job: Fixture, actor: Council, target?: number) {
  const rng = new SeededRng('field-credit/' + [job.seed, job.id, job.seat, job.rival].join('/'));
  const start = target ?? choose(times, rng);
  const normal = chooser(job, actor, 'learn');
  let reading = false,
    force: { slot: number; index: number } | undefined,
    applied = 0;
  const picks: Decision[] = [];
  const control: Council = {
    fingerprint: normal.fingerprint,
    pick(...args) {
      const p = normal.pick(...args);
      if (!reading || args[1] < 0 || args[0].v.side !== job.seat) return p;
      const d = opportunity(args, p);
      picks.push(d);
      if (!force || force.slot !== d.slot) return p;
      applied++;
      return { ...p, index: force.index };
    },
  };
  const orders: Dispatch[] = [];
  const w = new BattleSimulation(setup(job), false, undefined, undefined, control, () => {
    if (reading) for (const i of both) orders[i] = dispatch(w, i);
  });
  const common = open(w, job),
    limit = w.mission!.spec.seconds * 20;
  const meta = {
    ...job,
    start,
    common,
    field: w.mission!.spec.commandRules ?? 'original',
  };
  while (w.winnerArmyId < 0 && w.tick < limit) {
    if (w.tick % 100 !== 19 || w.tick + 1 < start) {
      w.step();
      continue;
    }
    const save = w.captureSnapshot(),
      prefix = w.getStateDigest();
    reading = true;
    w.step();
    if (!picks.length) continue;
    const d = choose(picks, rng),
      input = digestState(picks);
    const { changed, others } = local(orders, job.seat, d.slot);
    const members = orders[job.seat].members![d.slot];
    const finish = () => {
      reading = false;
      const motion: number[][] = [];
      while (w.winnerArmyId < 0 && w.tick < limit) {
        w.step();
        if (w.tick < d.tick + 100 && w.tick % 5 === 0)
          for (const j of members) {
            const f = w.formations[j];
            motion.push([w.tick, j, f.centroidX, f.centroidZ]);
          }
      }
      return { motion: digestState(motion), ...result(w, job.seat) };
    };
    const base = finish();
    const branches = d.labels.map((label, index) => {
      w.restoreSnapshot(save);
      assert.equal(w.getStateDigest(), prefix, 'Different pre-order state');
      picks.length = orders.length = applied = 0;
      reading = true;
      force = { slot: d.slot, index };
      w.step();
      assert(applied === 1 && digestState(picks) === input, 'Changed legal input or recurrent transition');
      const branch = local(orders, job.seat, d.slot);
      assert.equal(branch.others, others, 'Same-review plan, membership or unrelated orders changed');
      const end = finish();
      if (index === d.selected) {
        assert.deepEqual(branch.changed, changed);
        assert.deepEqual(end, base, 'Unchanged branch did not reproduce');
      }
      return { label, orders: branch.changed, ...end };
    });
    return { ...meta, base, decision: d, prefix, input, others, branches };
  }
  return { ...meta, base: result(w, job.seat), decision: undefined, prefix: undefined, branches: [] };
}
