/** On Equal Relay defence, replace just the first learned commander tactic
 * that differs from the scripted one. This comparison reuses inspected
 * starts. It cannot be used as a fresh strength estimate. */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { RALLY_FIELD } from '@battlelab/scenario-schema';
import { digestState, type BattleSimulation } from '@battlelab/simulation-core';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { fieldSetup } from '../command-chain/field.js';
import { control } from '../command-chain/duel.js';
import { listing } from './listing.js';

type Choice = {
  tick: number;
  slot: number;
  duty: string;
  input: string;
  before: string;
  memory: string;
  trained: string;
  alternative: string;
  ids: string[];
  sight?: { observed: number; received: number; source: string };
  menu: { id: string; learned: number; rule: number }[];
};
function frame(w: BattleSimulation, ids: string[]) {
  const state = w.mission!.current;
  const group = (id: string) => w.formations.find((f) => f.id === id)!;
  return {
    tick: w.tick,
    held: state.score.held,
    leader: state.score.leader,
    members: ids.map((id) => {
      const f = group(id),
        g = state.groups[f.index];
      return {
        id,
        x: f.centroidX,
        z: f.centroidZ,
        alive: f.aliveCount,
        inside: g.field!.inside,
        kills: f.kills,
        stock: g.tokens,
        rally: g.rally?.phase,
      };
    }),
  };
}
function takeOrders(w: BattleSimulation, d: Choice, intervene: boolean) {
  const s = w.mission!.current,
    g = s.generalDecision!.sides[1],
    c = g.chain!,
    r = c.commanders[d.slot];
  assert(!g.neuralFallback && g.vision === 'fair-reports' && g.lastReviewTick === d.tick);
  assert.deepEqual(
    r.members.map((i) => w.formations[i].id),
    d.ids,
  );
  assert.equal(r.duty, d.duty);
  assert.equal(r.tactic, intervene ? d.alternative : d.trained);
  assert.equal(digestState(r.memory), d.memory);
  const members = r.members.map((i) => {
    const f = w.formations[i],
      t = s.groups[i],
      o = t.field!.order;
    const accepted = g.recipients.some((a) => a.groupIndex === i && a.accepted);
    if (accepted)
      assert(!t.lock && t.assignedAt === w.tick && o.issuer?.slot === d.slot && o.issuer.tactic === r.tactic);
    return {
      id: f.id,
      accepted,
      task: o.task,
      method: o.method,
      since: o.tick,
      x: o.x,
      z: o.z,
      partner: w.formations[o.partner]?.id ?? null,
    };
  });
  assert.equal(members.filter((t) => t.accepted).length, r.accepted);
  return { general: c.directive, focus: c.focus, tactic: r.tactic, goal: r.goal, members };
}
function actor(intervene: boolean) {
  const model = control(['fair', 'commanders'], policyFor('neural-v2'))!;
  let choice: Choice | undefined,
    receipt: ReturnType<typeof takeOrders> | undefined,
    before = '';
  const frames: ReturnType<typeof frame>[] = [];
  const effect = {
    firstInside: {} as Record<string, number>,
    longestAttack: 0,
    peakAt: 0,
    targetTicks: 0,
    reason: '',
    timeline: [] as {
      tick: number;
      inside: number[];
      present: number[];
      held: number;
      leader: number;
      members: ReturnType<typeof frame>['members'];
    }[],
  };
  const policy: Council = {
    fingerprint: model.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      assert.equal(b.v.side, 1);
      const result = model.pick(b, slot, duty, units, options, previous);
      if (slot < 0 || choice) return result;
      const rule = scripted.pick(b, slot, duty, units, options, previous);
      if (rule.index === result.index) return result;
      assert(before && result.memory?.length === 24 && options.length > 1);
      const contact = b.contact;
      const idOf = (i: number) => b.units.find((u) => u.index === i)?.id ?? '';
      choice = {
        tick: b.v.tick,
        slot,
        duty,
        before,
        input: digestState({ b, slot, duty, units, options, previous, result }),
        memory: digestState(result.memory),
        ids: units.map((f) => f.id),
        trained: options[result.index].id,
        alternative: options[rule.index].id,
        ...(contact && {
          sight: { observed: contact.observed, received: contact.received, source: idOf(contact.source) },
        }),
        menu: options.map((o, i) => ({ id: o.id, learned: result.logits[i], rule: rule.logits[i] })),
      };
      return intervene ? { ...result, index: rule.index } : result;
    },
  };
  return {
    policy,
    before(w: BattleSimulation) {
      if (!choice) before = w.getStateDigest();
    },
    after(w: BattleSimulation) {
      const s = w.mission!.current;
      effect.targetTicks = w.mission!.spec.sustain * 20;
      if (s.score.leader === 0 && s.score.held > effect.longestAttack) {
        effect.longestAttack = s.score.held;
        effect.peakAt = w.tick;
      }
      if (w.winnerArmyId >= 0) effect.reason = s.score.reason ?? '';
      if (!choice) return;
      for (const f of w.formations) {
        if (f.armyId === 1 && choice.ids.includes(f.id) && s.groups[f.index].field!.inside > 0)
          effect.firstInside[f.id] ??= w.tick;
      }
      if (w.scenario.seed === 31000003 && (w.tick % 20 === 0 || w.winnerArmyId >= 0 || w.tick === 1647))
        effect.timeline.push({
          ...frame(w, choice.ids),
          inside: s.score.inside.slice(),
          present: s.score.present.slice(),
        });
      if (w.tick - choice.tick >= 100) return;
      if (w.tick === choice.tick) receipt = takeOrders(w, choice, intervene);
      frames.push(frame(w, choice.ids));
    },
    read: () => ({ choice, receipt, frames, effect }),
  };
}
export function replayChoice(seed: number, intervene: boolean, record?: (w: BattleSimulation) => void) {
  const game = fieldSetup('peer', seed, 'command-rules');
  game.mission!.commandRules = RALLY_FIELD;
  game.mission!.generals = ['fair', 'balanced-v1'];
  const players = [actor(intervene), actor(intervene)];
  if (record) {
    const capture = players[0].after;
    // Offline observer on the first listing, after the step. The second
    // listing runs without any map capture.
    players[0].after = (w) => {
      capture(w);
      record(w);
    };
  }
  const { first, result } = listing(game, undefined, undefined, players);
  assert.deepEqual(first, {});
  assert(result.every((x) => x.winner >= 0));
  const logs = players.map((p) => p.read());
  const normalized = ({ choice, receipt, frames, effect }: (typeof logs)[number]) => {
    if (!choice) return { receipt, frames, effect };
    const { input, before, ...decision } = choice;
    return { decision, receipt, frames, effect };
  };
  assert.deepEqual(normalized(logs[0]), normalized(logs[1]));
  return {
    choices: logs.map((x) => x.choice),
    receipt: logs[0].receipt,
    frames: logs[0].frames,
    effect: logs[0].effect,
    result,
  };
}
export function oneChoice(seed: number) {
  const learned = replayChoice(seed, false),
    alt = replayChoice(seed, true);
  assert.deepEqual(learned.choices, alt.choices, 'changed pre-state, observations, menu, scores or memory');
  const decision = learned.choices[0];
  if (!decision) assert.deepEqual(learned, alt);
  const first = learned.frames.findIndex(
    (f, i) => alt.frames[i] && !isDeepStrictEqual(f.members, alt.frames[i].members),
  );
  const firstMotion = learned.frames.findIndex(
    (f, i) =>
      alt.frames[i] &&
      f.members.some((m, j) => {
        const other = alt.frames[i].members[j];
        return m.x !== other.x || m.z !== other.z;
      }),
  );
  const compact = ({ frames, receipt, result, effect }: typeof learned) => ({
    result,
    receipt,
    effect,
    frames: frames.filter(
      (_, i) => i % 20 === 0 || i === frames.length - 1 || i === first || i === firstMotion,
    ),
  });
  return {
    seed,
    field: RALLY_FIELD,
    seat: 1,
    choices: learned.choices,
    firstEffect: learned.frames[first]?.tick ?? null,
    firstMotion: learned.frames[firstMotion]?.tick ?? null,
    normal: compact(learned),
    changed: compact(alt),
  };
}
if (process.argv.includes('--relay-first')) {
  for (let i = 0; i < 40; i++) console.log(JSON.stringify(oneChoice(31000000 + i)));
}
