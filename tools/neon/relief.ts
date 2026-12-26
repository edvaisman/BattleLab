/** Test the cost of ordering relief against both one-order deletions.
 * Only our own troop count, assigned zone and arrival can trigger an order.
 * The decision is offline. No automatic player order in the browser. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { profileGame, type ArmyId, type Directive } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

type Trial = {
  seed: number;
  seat: ArmyId;
  opponent: 'daring-v1' | 'disciplined-v1';
  arm: string;
  root: string;
  digest: string;
};
const list: Trial[] = gunzipSync(readFileSync('benchmarks/v3/neon/west-orders.jsonl.gz'))
  .toString()
  .trim()
  .split('\n')
  .map((x) => JSON.parse(x));
const fixtures = list.filter((r) => r.arm === 'spears' && r.seed >= 68930000 && r.seed < 68930006);
assert.equal(fixtures.length, 12);
function run({ seed, seat, opponent, root, digest }: Trial) {
  const game = profileGame('v4_supply_lines', seed)!;
  game.mission!.generals = seat === 0 ? ['balanced-v1', opponent] : [opponent, 'balanced-v1'];
  const leader = 'side' + seat + '_2';
  const relief = 'side' + seat + '_9';
  const base = new BattleSimulation(structuredClone(game), false);
  while (base.tick < 520) base.step();
  assert.equal(base.getStateDigest(), root);
  const saved = base.captureSnapshot();
  const spawn = (
    w: BattleSimulation,
    snap: ReturnType<BattleSimulation['captureSnapshot']>,
    hash: string,
  ) => {
    const clone = structuredClone(game);
    clone.mission!.orders = structuredClone(w.mission!.spec.orders);
    const f = new BattleSimulation(clone, false);
    f.resumeMission(structuredClone(snap));
    assert.equal(f.getStateDigest(), hash);
    return f;
  };
  const controller = new MatchContinuityAdapter();
  controller.setUiState({ controlledSide: seat });
  const form = (w: BattleSimulation, id: string) => w.formations.find((g) => g.id === id)!;
  const issue = (w: BattleSimulation, id: string, order: Directive) => {
    const out = controller.issueOrder(w, id, order);
    if (out.ok) assert.equal(out.value?.tick, w.tick + 1);
    return { when: w.tick, id, order, ok: out.ok, error: out.error ?? null };
  };
  const finish = (w: BattleSimulation) => {
    const score = w.mission!.current.score;
    assert(w.winnerArmyId >= 0 && score.reason && w.tick <= 3600);
    return {
      points: controlPoints(score.controlTicks!),
      winner: w.winnerArmyId,
      tick: w.tick,
      reason: score.reason,
      army: w.formations.filter((g) => g.armyId === seat).reduce((t, g) => t + g.aliveCount, 0),
      digest: w.getStateDigest(),
      spears: form(w, leader).aliveCount,
      relief: form(w, relief).aliveCount,
      orders: w.mission!.spec.orders,
    };
  };
  for (const call of ['unassisted', 'early', 'atLoss'] as const) {
    const w = spawn(base, saved, root);
    assert(issue(w, leader, 'supply-center').ok);
    const front = form(w, leader),
      back = form(w, relief);
    assert.equal(front.initialCount, 200);
    assert.equal(back.initialCount, 200);
    let request = call === 'early' ? issue(w, relief, 'supply-center') : null;
    const observations = () => {
      const friends = fairGeneralView(w, seat).groups;
      const a = friends.find((u) => u.id === leader && u.relation === 'own');
      const b = friends.find((u) => u.id === relief && u.relation === 'own');
      if (!a || !b || a.relation !== 'own' || b.relation !== 'own') return;
      return {
        tick: w.tick,
        main: a.people,
        replacement: b.people,
        post: b.post,
        inside: b.inside,
        ready: !b.heldBack && !b.retreating && b.post === 1 && b.inside >= 100,
      };
    };
    type Seen = NonNullable<ReturnType<typeof observations>>;
    function save(s: Seen) {
      const d = w.getStateDigest();
      return { seen: s, hash: d, sim: spawn(w, w.captureSnapshot(), d) };
    }
    let trigger: ReturnType<typeof save> | undefined, arrival: typeof trigger;
    let peak = 0;
    while (w.tick < 3600 && w.winnerArmyId < 0) {
      w.step();
      if (w.winnerArmyId >= 0 || arrival) continue;
      const seen = observations();
      if (!seen) continue;
      peak = Math.max(peak, seen.post === 1 ? seen.inside : 0);
      if (!trigger && seen.main <= 160) {
        if (call === 'atLoss') request = issue(w, relief, 'supply-center');
        trigger = save(seen);
      }
      if (trigger && seen.ready) arrival = trigger.seen.tick === seen.tick ? trigger : save(seen);
    }
    const held = finish(w);
    if (call === 'unassisted') assert.equal(held.digest, digest);
    const handback = (fork: typeof trigger | undefined) => {
      if (!fork) return { result: held, handover: null };
      const sim = fork.sim;
      const outcome = issue(sim, leader, 'release');
      let rejoined: number | null = null;
      const f = form(sim, leader);
      while (sim.tick < 3600 && sim.winnerArmyId < 0) {
        sim.step();
        const state = sim.mission!.current;
        if (outcome.ok && sim.tick === outcome.when + 1) assert(!state.groups[f.index].lock);
        if (
          rejoined === null &&
          sim.tick % 100 === 20 &&
          !state.groups[f.index].lock &&
          state.generalDecision!.sides[seat].chain!.commanders.some((c) => c.members.includes(f.index))
        )
          rejoined = sim.tick;
      }
      const result = finish(sim);
      if (!outcome.ok) assert.equal(result.digest, held.digest);
      return { result, handover: { ...outcome, rejoined } };
    };
    const now = handback(trigger),
      wait = arrival && arrival === trigger ? now : handback(arrival);
    console.log(
      JSON.stringify({
        seed,
        seat,
        opponent,
        root,
        call,
        request,
        atLoss: trigger?.seen ?? null,
        arrival: arrival?.seen ?? null,
        triggerDigest: trigger?.hash ?? null,
        readyDigest: arrival?.hash ?? null,
        peakBeforeHandover: peak,
        held,
        now,
        wait,
      }),
    );
  }
}
for (const f of fixtures) run(f);
