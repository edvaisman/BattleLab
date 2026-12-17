/** Matched alternatives for training. A reference game and its variants
 * start from ordinary setup. Change one legal index in one review, then
 * let both sides play to the official end. No future data enters play. */
import assert from 'node:assert/strict';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import { initial } from '../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { handoff } from './duel.js';

const times = [20, 120, 420, 720, 1020, 1420];
export interface World {
  id: string;
  seed: number;
  seat: ArmyId;
  opening: 'free' | 'release';
}
interface Opportunity {
  tick: number;
  slot: number;
  obs: ReturnType<typeof observe>;
  memory: number[];
  logits: number[];
  next?: number[];
  chosen: number;
  labels: string[];
}
export interface Intervention extends Opportunity {
  alternative: number;
  prefix: string;
  otherChoices: string;
  orders: string;
}

function outcome(w: BattleSimulation, side: ArmyId) {
  const { current: s, spec } = w.mission!,
    r = s.score,
    opp = 1 - side;
  assert(w.winnerArmyId >= 0 && r.reason);
  const clamp = (x: number) => Math.max(-1, Math.min(x, 1));
  const margin = r.controlTicks ? r.controlTicks[side] - r.controlTicks[opp] : 0;
  const present = [r.present[side], r.present[opp]];
  const score = w.winnerArmyId === 2 ? 0.5 : Number(w.winnerArmyId === side);
  const control = clamp(margin / Math.max(1, 20 * spec.sustain));
  const strength = clamp(present[0] / s.initial[side] - present[1] / s.initial[opp]);
  return {
    winner: w.winnerArmyId,
    reason: r.reason,
    ticks: w.tick,
    score,
    margin,
    present,
    control,
    strength,
    utility: score + 0.25 * control + 0.1 * strength,
    digest: w.getStateDigest(),
  };
}
const choose = <T>(items: T[], rng: SeededRng) => items[Math.floor(rng.next() * items.length)];
type Role = 'general' | 'commander';
const role = (slot: number): Role => (slot < 0 ? 'general' : 'commander');

export function branchGame(
  job: World,
  model: Council,
  change?: Intervention,
  afterTick?: (w: BattleSimulation) => void,
) {
  const { id, seat, seed, opening } = job;
  const key = [id, seed, seat, opening].join('/');
  const schedule = (label: string) => new SeededRng('paired/' + key + '/' + label);
  const time = {
    general: choose(times, schedule('army-time')),
    commander: choose(times, schedule('local-time')),
  };
  const targets: Partial<Record<Role, Intervention>> = {};
  const choices: Opportunity[] = [];
  let changed = 0,
    changedOrders = false,
    watch = false;
  const control: Council = {
    fingerprint: 'offline-preference-' + model.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      const p = model.pick(b, slot, duty, units, options, previous);
      assert(b.v.side === seat);
      if (!watch) return p;
      const decision: Opportunity = {
        tick: b.v.tick,
        slot,
        obs: observe(b, slot, duty, units, options),
        memory: previous ?? initial(slot),
        logits: p.logits,
        next: p.memory,
        chosen: p.index,
        labels: options.map((o) => ('focus' in o ? o.id + '/' + o.focus : o.id)),
      };
      choices.push(decision);
      if (change && change.tick === b.v.tick && change.slot === slot) {
        const { alternative, prefix, otherChoices, orders, ...reference } = change;
        assert.equal(changed++, 0);
        assert.deepEqual(decision, reference, 'Actor input, scores or recurrent transition differ');
        assert(Number.isInteger(alternative) && alternative >= 0 && alternative < options.length);
        return { ...p, index: alternative };
      }
      return p;
    },
  };
  const setup = loadGame(id)!;
  assert(setup.mission?.engine === 'command-v1');
  const matched = opening === 'release';
  assert(!matched || id === 'v3_district');
  setup.seed = seed;
  const players = seat === 0 ? (['both', 'fair'] as const) : (['fair', 'both'] as const);
  setup.mission.generals = matched
    ? ['neural-v1', 'neural-v1']
    : seat === 0
      ? ['command-rules', 'fair']
      : ['fair', 'command-rules'];
  const w = new BattleSimulation(setup, false, undefined, undefined, control);
  const state = w.mission!.current,
    reserves = w.formations.filter((f) => !state.groups[f.index].released).map((f) => f.index);
  afterTick?.(w);
  let common: string | undefined;
  const roles: Role[] = ['general', 'commander'];
  const other = (slot: number) =>
    digestState(choices.filter((q) => q.slot !== slot).map((q) => [q.slot, q.chosen, q.logits, q.next]));
  while (w.tick < setup.mission.seconds * 20 && w.winnerArmyId < 0) {
    choices.length = 0;
    watch =
      w.tick % 100 === 19 &&
      (change ? w.tick + 1 === change.tick : roles.some((k) => !targets[k] && w.tick + 1 >= time[k]));
    const prefix = watch ? w.getStateDigest() : '';
    w.step();
    if (matched && w.tick === 20) {
      common = handoff(w, [...players], reserves);
      afterTick?.(w);
      continue;
    }
    afterTick?.(w);
    if (!watch) continue;
    const r = state.generalDecision!.sides[seat],
      chain = r.chain!;
    assert(chain && r.lastReviewTick === w.tick);
    const orders = digestState(
      r.recipients
        .map((a) => {
          const g = state.groups[a.groupIndex],
            o = g.field!.order;
          return [a.groupIndex, a.post, a.task, a.accepted, g.goalX, g.goalZ, o.method, o.partner];
        })
        .sort((a, b) => Number(a[0]) - Number(b[0])),
    );
    if (change) {
      assert.equal(changed, 1);
      assert.equal(prefix, change.prefix, 'Different state at intervention');
      if (change.slot >= 0)
        assert.equal(other(change.slot), change.otherChoices, 'Unrelated commander changed in that review');
      changedOrders = change.orders !== orders;
      continue;
    }
    for (const k of roles) {
      if (targets[k] || w.tick < time[k]) continue;
      const legal = choices.filter((d) => role(d.slot) === k);
      if (!legal.length) continue;
      const stream = schedule(k);
      const d = choose(legal, stream);
      const alternative = choose(
        d.logits.map((_, i) => i).filter((i) => i !== d.chosen),
        stream,
      );
      assert(alternative !== undefined && alternative !== d.chosen);
      targets[k] = { ...d, alternative, prefix, otherChoices: other(d.slot), orders };
    }
  }
  assert.equal(changed, Number(!!change));
  return { result: outcome(w, seat), time, targets, common, changedOrders };
}

export function contrast(job: World, model: Council, duplicate = false) {
  const base = branchGame(job, model);
  const branches = [];
  for (const role of ['general', 'commander'] as const) {
    const p = base.targets[role];
    if (!p) continue;
    const branch = branchGame(job, model, p);
    assert.equal(base.common, branch.common);
    if (duplicate) {
      const same = branchGame(job, model, { ...p, alternative: p.chosen });
      assert.equal(same.changedOrders, false);
      assert.deepEqual(same.result, base.result);
    }
    branches.push({
      role,
      ...p,
      changedOrders: branch.changedOrders,
      result: branch.result,
      advantage: branch.result.utility - base.result.utility,
    });
  }
  return { ...job, time: base.time, common: base.common, base: base.result, branches };
}
