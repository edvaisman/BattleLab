/** Swap one level at a time without changing the legal menu,
 * entry conditions, information filter or opposing Balanced profile. This
 * preserves the General's memory and one independent state per commander. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { profileGame, type ArmyId, serializeScenario, parseScenarioJson } from '@battlelab/scenario-schema';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import initial from '../../benchmarks/v3/neon/supply-models.json';

const pair = 'neural-v2',
  big = 'neon-113-v2';
type Actor = typeof pair | typeof big;
function run(seed: number, side: ArmyId, general: Actor, commander: Actor, play?: 'live' | 'resume') {
  const g = profileGame('v4_supply_lines', seed)!;
  if (play) assert.notEqual(general, commander);
  const mode = play ? (general === pair ? 'mix-pair-113-v1' : 'mix-113-pair-v1') : general;
  g.mission!.generals = side ? ['balanced-v1', mode] : [mode, 'balanced-v1'];
  const hq = policyFor(general),
    field = policyFor(commander);
  assert(hq !== scripted && field !== scripted);
  const mix: Council = {
    fingerprint: 'mix-' + general + '-' + commander,
    pick(...args) {
      const [b, k] = args;
      assert(b.profile === 'balanced-v1' && b.v.vision === 'fair-reports' && b.v.supply === 'lines-v1');
      if (b.v.side !== side) return scripted.pick(...args);
      const result = (k < 0 ? hq : field).pick(...args);
      assert(result.memory && (!args[5] || args[5].length === result.memory.length));
      return result;
    },
  };
  // Preserve the original experiment. In --teams mode no injected selector
  // is permitted. Play the exported game or restore in a new simulation.
  const portable = () => new BattleSimulation(parseScenarioJson(serializeScenario(g)).value!, false);
  let w = play
    ? portable()
    : new BattleSimulation(g, false, undefined, undefined, general === commander ? undefined : mix);
  const selected = policyFor(mode);
  if (play) assert.equal(selected.fingerprint, 'staff-v1/' + hq.fingerprint + '/' + field.fingerprint);
  const pointsByPhase = [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    owned = [0, 0, 0, 0, 0],
    inside = [0, 0, 0, 0, 0];
  const focus = [0, 0, 0, 0, 0, 0],
    methods: Record<string, number> = {},
    roles: Record<string, number> = {};
  const released: number[][] = [];
  let accepted = 0,
    transfers = 0,
    changedPost = 0,
    reversals = 0;
  const lastOrder = new Map<number, { tick: number; post: number; method?: string }>();
  while (w.tick < 3600 && w.winnerArmyId < 0) {
    if (play === 'resume' && w.tick === 719) {
      const save = w.captureSnapshot();
      w = portable();
      w.resumeMission(structuredClone(save));
    }
    w.step();
    const s = w.mission!.current,
      score = s.score,
      a = score.supply!;
    for (const [i, zone] of score.zones.entries()) {
      owned[i] += Number(zone.leader === side);
      inside[i] += zone.inside[side];
    }
    for (const i of [0, 1]) pointsByPhase[a.phase][i] += a.rate[i];
    if (w.tick % 100 !== 20) continue;
    const r = s.generalDecision!.sides[side],
      c = r.chain!;
    assert(!r.neuralFallback && r.vision === 'fair-reports' && c.commanders.length === 5);
    if (play) {
      assert.equal(r.mode, mode);
      assert.equal(c.fingerprint, selected.fingerprint);
      if (c.updates) assert.equal(c.memory?.length, general === pair ? 40 : 80);
      for (const command of c.commanders)
        if (command.updates) assert.equal(command.memory?.length, commander === pair ? 24 : 80);
    }
    focus[c.focus + 1]++;
    for (const t of c.transfers) {
      transfers++;
      if (t.from === -1) released.push([w.tick, t.unit % 10, t.to]);
      else if (t.from >= 0 && t.from !== t.to) changedPost++;
    }
    for (const recipient of r.recipients)
      if (recipient.accepted) {
        accepted++;
        const j = recipient.groupIndex,
          u = s.groups[j],
          order = u.field!.order,
          method = order.method ?? 'none';
        assert(w.formations[j].armyId === side && !u.lock);
        methods[method] = (methods[method] ?? 0) + 1;
        roles[u.profile.role] = (roles[u.profile.role] ?? 0) + 1;
        const prev = lastOrder.get(j);
        if (
          prev &&
          w.tick - prev.tick <= 200 &&
          prev.post === recipient.post &&
          ((prev.method === 'push' && ['brace', 'anchor'].includes(method)) ||
            (method === 'push' && ['brace', 'anchor'].includes(prev.method!)))
        )
          reversals++;
        lastOrder.set(j, { tick: w.tick, post: recipient.post, method });
      }
  }
  const s = w.mission!.current.score;
  assert(w.winnerArmyId >= 0 && s.reason && s.controlTicks && s.supply);
  const points = controlPoints(s.controlTicks);
  for (const i of [0, 1])
    assert.equal(points[i], Math.floor(pointsByPhase.reduce((n, p) => n + p[i], 0) / 400));
  const digest = w.getStateDigest();
  const orig = initial.find((r) => r.mode === general && r.side === side && r.seed === seed);
  if (general === commander && orig) assert.equal(digest, orig.digest);
  return {
    seed,
    side,
    general,
    commander,
    ...(play && { mode, fingerprint: selected.fingerprint }),
    winner: w.winnerArmyId,
    end: s.reason,
    points,
    remaining: s.present,
    tick: w.tick,
    pointsByPhase,
    owned,
    inside,
    connected: s.supply.connectedTicks,
    accepted,
    transfers,
    changedPost,
    released,
    focus,
    methods,
    roles,
    reversals,
    digest,
  };
}
if (process.argv[2] === '--teams') {
  const shard = Number(process.argv[3] ?? 0),
    total = Number(process.argv[4] ?? 1);
  assert(
    Number.isSafeInteger(total) && total >= 1 && Number.isSafeInteger(shard) && shard >= 0 && shard < total,
  );
  let i = 0;
  for (const seed of [67110001, ...Array.from({ length: 8 }, (_, i) => 68640000 + i)])
    for (const side of [0, 1] as const)
      for (const general of [big, pair] as const) {
        const job = i++;
        if (job % total !== shard) continue;
        const commander = general === big ? pair : big;
        const row = run(seed, side, general, commander, 'live');
        const restored = seed === 67110001;
        if (restored) assert.deepEqual(run(seed, side, general, commander, 'resume'), row);
        console.log(JSON.stringify({ i: job, restored, ...row }));
      }
} else
  for (let seed = 67110001; seed <= 67110016; seed++)
    for (const side of [0, 1] as const)
      for (const general of [big, pair] as const)
        for (const commander of [big, pair] as const)
          console.log(JSON.stringify(run(seed, side, general, commander)));
