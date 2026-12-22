/** Replicate Gemini Neon Team 4 samples and expose all three reward ledgers
 * for a single decision stream. The physical observer stays outside the actor. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../../packages/simulation-core/src/rng.js';
import { initial, infer, type Bundle } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { TeamCredit } from '../feedback.js';
import { reference, dispatch, result, type Fixture } from '../field-menu.js';

const boards = [
  'neon_salt_plain_standard',
  'neon_north_market_peer_40v40',
  'neon_four_bells_standard',
  'v3_court',
];
type Step = {
  tick: number;
  slot: number;
  obs: ReturnType<typeof observe>;
  memory: number[];
  logits: number[];
  next: number[];
  action: number;
  name: string;
  interval: { reward: number };
  decision: { reward: number };
  terminal: number;
};
export function sample(job: Fixture, model: Bundle, observeProposals = false) {
  const layout = loadGame(job.id);
  const seat = job.seat;
  assert(layout?.mission && boards.includes(job.id) && !layout.mission.commandRules);
  assert(job.rival === 'neural-v2' || job.rival === 'command-rules');
  layout.mission.engine = 'command-v1';
  layout.seed = job.seed;
  // The submitted training packet labels both controllers as command-rules
  // on these boards and supplies the actual two policies through Council.
  layout.mission.generals = ['command-rules', 'command-rules'];
  const earlier = new TeamCredit(seat, 'interval'),
    corrected = new TeamCredit(seat, 'decision');
  const streams = new Map<number, { rng: SeededRng; path: Step[] }>();
  const rivalFallback = new Map<number, number[]>();
  const potential = () => {
    const s = w.mission!.current,
      q = s.score,
      p = q.controlTicks;
    const margin = p ? (p[0] - p[1]) / (layout.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (q.present[0] / s.initial[0] - q.present[1] / s.initial[1]);
  };
  // Reproduce Team 4's separate "complianceAll" diagnostic for the
  // original 36 reported steps. It looks only at proposed actions from
  // sampled menus, and counts a one-metre advance as a success.
  const active = new Map<number, { x: number; z: number; start: number }>();
  const proposalTotals = { sent: 0, nearAtStart: 0, nearAtEnd: 0, progressOnly: 0 };
  function close(j: number) {
    const a = active.get(j);
    if (!a) return;
    const f = w.formations[j];
    const d = Math.hypot(a.x - f.centroidX, a.z - f.centroidZ);
    proposalTotals.sent++;
    if (a.start <= 12) proposalTotals.nearAtStart++;
    else if (d <= 12) proposalTotals.nearAtEnd++;
    else if (d < a.start - 1) proposalTotals.progressOnly++;
    active.delete(j);
  }
  const actor: Council = {
    fingerprint: 't4-worker',
    pick(...args) {
      const [b, slot, duty, units, options, previous] = args;
      assert(b.v.vision === 'fair-reports' && options.length > 1);
      if (b.v.side !== seat) {
        if (job.rival === 'command-rules') return scripted.pick(...args);
        const enemy = reference.pick(b, slot, duty, units, options, previous ?? rivalFallback.get(slot));
        rivalFallback.set(slot, enemy.memory!);
        return enemy;
      }
      const obs = observe(b, slot, duty, units, options),
        memory = previous ?? initial(slot);
      const out = infer(model, slot, obs, memory);
      const top = Math.max(...out.logits);
      if (slot < 0) return { ...out, index: out.logits.indexOf(top) };
      let stream = streams.get(slot);
      if (!stream) {
        stream = { rng: new SeededRng(`t4/${job.seed}/${seat}/${slot}`), path: [] };
        streams.set(slot, stream);
      }
      const scores = out.logits.map((x) => Math.exp(x - top));
      let left = stream.rng.next() * scores.reduce((a, c) => a + c, 0),
        action = 0;
      while (action < scores.length - 1 && (left -= scores[action]) > 0) action++;
      const interval = { reward: 0 },
        decision = { reward: 0 };
      const value = potential();
      earlier.choose(slot, interval, value);
      corrected.choose(slot, decision, value);
      stream.path.push({
        tick: b.v.tick,
        slot,
        obs,
        memory,
        logits: out.logits,
        next: out.memory,
        action,
        name: options[action].id,
        interval,
        decision,
        terminal: 0,
      });
      if (observeProposals) {
        const chosen = options[action];
        assert('orders' in chosen);
        for (const { groupIndex: j, x, z } of chosen.orders) {
          close(j);
          const f = w.formations[j];
          active.set(j, { x, z, start: Math.hypot(x - f.centroidX, z - f.centroidZ) });
        }
      }
      return { ...out, index: action };
    },
  };
  const assignments: unknown[] = [];
  const w = new BattleSimulation(layout, false, undefined, undefined, actor, () => {
    for (const side of [0, 1] as const) {
      const d = dispatch(w, side);
      if (d.work.length) assignments.push([w.tick, side, d.work]);
    }
  });
  while (w.winnerArmyId < 0 && w.tick < layout.mission.seconds * 20) {
    w.step();
    if (w.tick % 20 === 0 || w.winnerArmyId >= 0) {
      const p = potential();
      earlier.score(w.tick, p, w.winnerArmyId);
      if (w.winnerArmyId >= 0) corrected.score(w.tick, p, w.winnerArmyId);
    }
  }
  const base = result(w, seat);
  const paths = [...streams.entries()].sort(([a], [b]) => a - b).map(([, s]) => s.path);
  for (const path of paths) path.at(-1)!.terminal = 2 * base.score - 1;
  for (const j of [...active.keys()]) close(j);
  return {
    ...job,
    paths,
    base,
    orders: digestState(assignments),
    ...(observeProposals ? { proposalTotals } : {}),
  };
}
