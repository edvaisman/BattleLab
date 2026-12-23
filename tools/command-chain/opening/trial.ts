/** Try each legal order at the first commander disagreement. The only
 * comparison inside the policy is between picks on its filtered input. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { chooser, dispatch, reference, result, setup, type Fixture } from '../field-menu.js';
import { describe, type Pick } from '../missions/input.js';

type Work = ReturnType<typeof dispatch>;
const sides = [0, 1] as const;

function question(args: Pick, p: ReturnType<Council['pick']>, rule: ReturnType<Council['pick']>) {
  const [b, slot, duty, units, items] = args;
  assert(b.v.vision === 'fair-reports' && slot >= 0 && p.memory?.length === 24);
  const expected = items.map((opt) => {
    assert('orders' in opt);
    return opt.orders
      .map((o) => ({
        j: o.groupIndex,
        post: o.post,
        task: o.task,
        x: o.x,
        z: o.z,
        method: o.method,
        partner: o.partner,
      }))
      .sort((a, b) => a.j - b.j);
  });
  return {
    tick: b.v.tick,
    slot,
    duty,
    selected: p.index,
    rule: rule.index,
    names: items.map((i) => i.id),
    learned: p.logits,
    script: rule.logits,
    next: digestState(p.memory),
    members: units.map((u) => ({ id: u.index, role: u.role, drill: u.drill })),
    features: describe(args),
    expected,
  };
}
type Question = ReturnType<typeof question>;
type Receipt = Work[];
function paid(orders: Receipt, seat: number, q: Question, index: number) {
  const own = orders[seat];
  const inside = own.members![q.slot];
  assert.deepEqual(
    inside,
    q.members.map((m) => m.id),
  );
  const work = own.work.filter((x) => inside.includes(x.j));
  assert.deepEqual(work, q.expected[index], 'The selected assignment was not accepted');
  const other = own.work.filter((x) => !inside.includes(x.j));
  return { work, outside: digestState([orders[1 - seat], { ...own, work: other }]) };
}
function final(w: BattleSimulation, seat: Fixture['seat'], orders: Receipt[], paths: number[][]) {
  const armies = w.getArmySummaries();
  return {
    ...result(w, seat),
    withdrawn: armies.map((a) => a.withdrawn),
    present: armies.map((a) => a.alive - a.withdrawn),
    orders: digestState(orders),
    movement: digestState(paths),
  };
}
function snapshot(w: BattleSimulation) {
  return w.formations.flatMap((f) => [f.centroidX, f.centroidZ]);
}
export function play(job: Fixture, stockControl = false) {
  assert(['neon_north_market_peer_40v40', 'neon_salt_plain_standard'].includes(job.id));
  assert(['neural-v2', 'command-rules', 'fair'].includes(job.rival));
  const { seat } = job;
  const base = chooser(job, reference, 'released');
  const receipts: string[] = [];
  const asked: Question[] = [];
  let finding = true,
    choice: number | undefined;
  const actor: Council = {
    fingerprint: base.fingerprint,
    pick(...args) {
      const [b, slot] = args;
      const p = base.pick(...args);
      if (!finding) return p;
      receipts.push(digestState([args, p]));
      if (b.v.side !== seat || slot < 0 || asked.length) return p;
      const other = scripted.pick(...args);
      if (other.index === p.index) return p;
      asked.push(question(args, p, other));
      if (choice === undefined) return p;
      assert(args[4][choice]);
      return { ...p, index: choice };
    },
  };
  const orders: Receipt[] = [],
    motion: number[][] = [];
  const w = new BattleSimulation(setup(job), false, undefined, undefined, actor, () => {
    orders.push(sides.map((side) => dispatch(w, side)));
  });
  const limit = w.mission!.spec.seconds * 20;
  const step = () => {
    w.step();
    if (w.tick % 5 === 0) motion.push(snapshot(w));
  };
  const finish = (q?: Question) => {
    finding = false;
    const local: number[][] = [];
    let inside = 0;
    const measure = () => {
      if (!q || w.tick >= q.tick + 100) return;
      for (const u of q.members) {
        inside += w.mission!.current.groups[u.id].field!.inside;
        if (w.tick % 5 === 0) {
          const f = w.formations[u.id];
          local.push([u.id, f.centroidX, f.centroidZ]);
        }
      }
    };
    measure();
    while (w.winnerArmyId < 0 && w.tick < limit) {
      step();
      measure();
    }
    return { ...final(w, seat, orders, motion), earlyMotion: digestState(local), inside };
  };
  function compareStock(r: ReturnType<typeof finish>) {
    if (!stockControl) return undefined;
    const turns: Receipt[] = [],
      positions: number[][] = [];
    const stock = new BattleSimulation(setup(job), false, undefined, undefined, undefined, () => {
      turns.push(sides.map((side) => dispatch(stock, side)));
    });
    while (stock.winnerArmyId < 0 && stock.tick < limit) {
      stock.step();
      if (stock.tick % 5 === 0) positions.push(snapshot(stock));
    }
    const { earlyMotion, inside, ...expected } = r;
    const actual = final(stock, seat, turns, positions);
    // The observer routes both sides through one callback. Only the scripted
    // opponent has a different policy label in the ordinary game. Account
    // for that single field on a detached snapshot. Keep both real digests.
    const snapshotState = stock.captureSnapshot();
    if (job.rival === 'command-rules') {
      const other = snapshotState.mission!.generalDecision!.sides[1 - seat].chain!;
      assert.equal(other.fingerprint, scripted.fingerprint);
      other.fingerprint = reference.fingerprint;
    }
    const digest = digestState({
      scenario: stock.scenario,
      maxHp: stock.maxHp,
      snapshot: snapshotState,
      formations: stock.formations,
    });
    assert.deepEqual({ ...actual, digest }, expected, 'Ordinary player changed');
    assert.deepEqual(snapshotState, w.captureSnapshot());
    return actual.digest;
  }
  while (w.winnerArmyId < 0 && w.tick < limit) {
    if (w.tick % 100 !== 19) {
      step();
      continue;
    }
    const saved = w.captureSnapshot(),
      prefix = w.getStateDigest();
    const previousOrders = orders.length,
      previousMotion = motion.length;
    receipts.length = 0;
    step();
    if (!asked.length) continue;
    const q = asked[0];
    const input = digestState(receipts);
    const { outside } = paid(orders.at(-1)!, seat, q, q.selected);
    const original = finish(q);
    const stock = compareStock(original);
    const branches = q.names.map((name, index) => {
      w.restoreSnapshot(saved);
      assert.equal(w.getStateDigest(), prefix);
      orders.length = previousOrders;
      motion.length = previousMotion;
      asked.length = receipts.length = 0;
      finding = true;
      choice = index;
      step();
      assert.deepEqual(asked, [q]);
      assert.equal(input, digestState(receipts), 'A normal vote, legal menu or memory transition changed');
      const accepted = paid(orders.at(-1)!, seat, q, index);
      assert.equal(accepted.outside, outside, 'Other votes or assignments changed');
      const r = finish(q);
      if (index === q.selected) assert.deepEqual(r, original);
      return { ...r, name, work: accepted.work };
    });
    const { expected, ...details } = q;
    return {
      ...job,
      stockControl,
      stock,
      base: original,
      decision: { ...details, prefix, input, outside },
      branches,
    };
  }
  const original = finish();
  const stock = compareStock(original);
  return { ...job, stockControl, stock, base: original, branches: [] };
}
