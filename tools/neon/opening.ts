/** Exchange the first legal General decision between two immutable teams.
 * Neither memories nor field policies are transplanted. All later reviews
 * are free, including commander responses on the opening tick itself. */
import assert from 'node:assert/strict';
import { profileGame, type ArmyId } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  controlPoints,
  inZone,
  LifecycleState,
  unpackLifecycle,
} from '@battlelab/simulation-core';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { isRecoveringOrReforming } from '../../packages/simulation-core/src/v3/rally.js';
import { supplyPost } from '../../packages/simulation-core/src/v3/supply.js';

const teams = ['neon-113-v2', 'neural-v2'] as const;
function setup(seed: number, seat: ArmyId, team: ArmyId, exchange: boolean) {
  const g = profileGame('v4_supply_lines', seed)!;
  const name = teams[team];
  g.mission!.generals = seat ? ['balanced-v1', name] : [name, 'balanced-v1'];
  const own = policyFor(name),
    donor = policyFor(teams[1 - team]);
  assert(own !== scripted && donor !== scripted);
  let reviews = 0,
    attempts = 0,
    before = -1,
    after = -1;
  const mixed: Council = {
    fingerprint: 'opening-neutral-' + name,
    pick(...args) {
      const [b, slot, , , options, prior] = args;
      assert(b.profile === 'balanced-v1' && b.v.vision === 'fair-reports' && b.v.supply === 'lines-v1');
      if (b.v.side !== seat) return scripted.pick(...args);
      const normal = own.pick(...args);
      if (b.v.tick !== 20 || slot !== -1) return normal;
      assert(!prior && !attempts++);
      const alternative = donor.pick(...args);
      before = normal.index;
      after = exchange ? alternative.index : before;
      assert(options[before] && options[after]);
      return { ...normal, index: after };
    },
  };
  const w = new BattleSimulation(g, false, undefined, undefined, mixed);
  const state = () => w.mission!.current;
  const center = [0, 0],
    depot = [0, 0],
    maxCenter = [0, 0],
    maxDepot = [0, 0];
  const enteredCenter = [-1, -1],
    enteredDepot = [-1, -1];
  const owned = [0, 0, 0, 0, 0];
  const assigned = new Map<string, number>();
  let accepted = 0;
  function step() {
    w.step();
    const s = state();
    if (w.tick % 100 === 20) {
      const r = s.generalDecision!.sides[seat];
      assert(!r.neuralFallback && !s.generalDecision!.sides[1 - seat].neuralFallback);
      assert(r.chain?.fingerprint === mixed.fingerprint);
      reviews++;
      for (const receipt of r.recipients)
        if (receipt.accepted) {
          accepted++;
          const u = s.groups[receipt.groupIndex];
          assert(!u.lock && w.formations[receipt.groupIndex].armyId === seat);
          const id = w.formations[receipt.groupIndex].id;
          if (!assigned.has(id)) assigned.set(id, u.post);
        }
    }
    const zones = s.score.zones;
    for (const [i, z] of zones.entries()) owned[i] += Number(z.leader === seat);
    // Score occupancy is per person, including positions crossed while
    // heading elsewhere. A formation's 'field.inside' counts only its post.
    for (let k = 0; k < 2; k++) {
      const f = w.formations[seat * 10 + 8 + k],
        g = s.groups[f.index];
      assert(f.armyId === seat && f.id === 'side' + seat + '_' + (9 + k));
      if (isRecoveringOrReforming(g)) continue;
      let c = 0,
        d = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(w.identityPacked[i]) >= LifecycleState.ROUTING || w.mission!.carried[i]) continue;
        const x = w.kinematicsA[i * 4],
          z = w.kinematicsA[i * 4 + 1],
          p = supplyPost(x, z);
        if ((p !== 1 && p !== 4 - seat) || !inZone(zones[p], x, z)) continue;
        if (p === 1) c++;
        else d++;
      }
      assert(c <= zones[1].inside[seat] && d <= zones[4 - seat].inside[seat]);
      if (c && enteredCenter[k] < 0) enteredCenter[k] = w.tick;
      if (d && enteredDepot[k] < 0) enteredDepot[k] = w.tick;
      center[k] += c;
      depot[k] += d;
      maxCenter[k] = Math.max(c, maxCenter[k]);
      maxDepot[k] = Math.max(d, maxDepot[k]);
    }
  }
  function record() {
    const score = state().score;
    assert.equal(attempts, 1);
    assert(w.winnerArmyId >= 0 && score.reason && score.supply && score.controlTicks);
    return {
      seat,
      team: name,
      seed,
      before,
      after,
      assigned: Object.fromEntries(assigned),
      points: controlPoints(score.controlTicks),
      winner: w.winnerArmyId,
      tick: w.tick,
      reason: score.reason,
      remaining: score.present,
      connected: score.supply.connectedTicks,
      owned,
      accepted,
      reviews,
      center,
      depot,
      maxCenter,
      maxDepot,
      enteredCenter,
      enteredDepot,
      digest: w.getStateDigest(),
    };
  }
  return { w, state, step, record };
}
function experiment(seed: number, seat: ArmyId, team: ArmyId) {
  const a = setup(seed, seat, team, false),
    b = setup(seed, seat, team, true);
  const first: { motion?: [number, string]; claim?: [number, number, number, number]; score?: number } = {};
  let prefix = '',
    plan: unknown;
  while (a.w.winnerArmyId < 0 || b.w.winnerArmyId < 0) {
    const both = a.w.winnerArmyId < 0 && b.w.winnerArmyId < 0;
    for (const world of [a, b])
      if (world.w.winnerArmyId < 0) {
        assert(world.w.tick < 3600);
        world.step();
      }
    if (!both) continue;
    const t = a.w.tick;
    assert.equal(t, b.w.tick);
    if (t === 19) {
      prefix = a.w.getStateDigest();
      assert.equal(prefix, b.w.getStateDigest());
    }
    if (t === 20) {
      const read = (v: typeof a) => v.state().generalDecision!.sides;
      assert.deepEqual(read(a)[1 - seat], read(b)[1 - seat]);
      const orders = [a, b].map((x) => read(x)[seat].chain!);
      assert(orders[0].memory && orders[0].memory.length);
      assert.deepEqual(orders[0].memory, orders[1].memory);
      plan = orders.map((x) => [x.directive, x.focus, x.transfers.map((m) => [m.unit, m.from, m.to])]);
    }
    if (!first.motion)
      for (const f of a.w.formations) {
        const other = b.w.formations[f.index];
        if (Math.hypot(f.centroidX - other.centroidX, f.centroidZ - other.centroidZ) > 0.01) {
          first.motion = [t, f.id];
          break;
        }
      }
    const s = a.state().score,
      r = b.state().score;
    if (!first.claim)
      for (const [i, z] of s.zones.entries())
        if (z.leader !== r.zones[i].leader) {
          first.claim = [t, i, z.leader, r.zones[i].leader];
          break;
        }
    if (!first.score && s.controlTicks!.some((n, i) => n !== r.controlTicks![i])) first.score = t;
  }
  const ordinary = a.record(),
    exchanged = b.record();
  assert.equal(ordinary.before, exchanged.before);
  assert(prefix && plan);
  if (ordinary.after === exchanged.after) assert.deepEqual(ordinary, exchanged);
  return { prefix, plan, first, ordinary, exchanged };
}
const start = Number(process.argv[2] ?? 67110001),
  stop = Number(process.argv[3] ?? 67110017);
assert(Number.isSafeInteger(start) && Number.isSafeInteger(stop) && start > 0 && stop > start);
for (let seed = start; seed < stop; seed++)
  for (const seat of [0, 1] as const)
    for (const team of [0, 1] as const) console.log(JSON.stringify(experiment(seed, seat, team)));
