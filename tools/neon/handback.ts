/** Can the player rescue the spear formation without giving up the battle?
 * Offline comparison only. Use own casualty count and public time. Never
 * generate an order in the playable game on the player's behalf. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { profileGame, type ArmyId, type Directive } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

type Fixture = {
  seed: number;
  seat: ArmyId;
  opponent: 'daring-v1' | 'disciplined-v1';
  root: string;
  digest: string;
  arm: string;
};
const rows: Fixture[] = gunzipSync(readFileSync('benchmarks/v3/neon/west-orders.jsonl.gz'))
  .toString()
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const fixtures = rows.filter((r) => r.seed >= 68930000 && r.seed < 68930006 && r.arm === 'spears');
assert.equal(fixtures.length, 12);
function run(f: Fixture) {
  const { seed, seat, opponent } = f;
  const game = profileGame('v4_supply_lines', seed)!;
  game.mission!.generals = seat === 0 ? ['balanced-v1', opponent] : [opponent, 'balanced-v1'];
  const id = 'side' + seat + '_2';
  const input = new MatchContinuityAdapter();
  input.setUiState({ controlledSide: seat });
  const w = new BattleSimulation(structuredClone(game), false);
  while (w.tick < 520) w.step();
  assert.equal(w.getStateDigest(), f.root);
  assert(input.issueOrder(w, id, 'supply-center').ok);
  const group = (sim: BattleSimulation) => sim.formations.find((g) => g.id === id)!;
  const unit = group(w);
  assert.equal(unit.initialCount, 200);
  const stop = () => {
    const snap = w.captureSnapshot();
    const prefix = w.getStateDigest();
    const fork = () => {
      const s = structuredClone(game);
      s.mission!.orders = structuredClone(w.mission!.spec.orders);
      const sim = new BattleSimulation(s, false);
      sim.resumeMission(structuredClone(snap));
      assert.equal(sim.getStateDigest(), prefix);
      return sim;
    };
    return { prefix, fork, when: w.tick, remaining: unit.aliveCount };
  };
  let loss: ReturnType<typeof stop> | undefined, clock: ReturnType<typeof stop> | undefined;
  while (w.winnerArmyId < 0 && w.tick < 3600) {
    w.step();
    if (w.winnerArmyId >= 0) break;
    if (!loss && unit.aliveCount <= 160) loss = stop();
    if (w.tick === 1200) clock = stop();
  }
  assert.equal(w.getStateDigest(), f.digest);
  function end(sim: BattleSimulation) {
    const g = group(sim),
      score = sim.mission!.current.score;
    assert(sim.winnerArmyId >= 0 && score.reason);
    return {
      points: controlPoints(score.controlTicks!),
      tick: sim.tick,
      winner: sim.winnerArmyId,
      alive: g.aliveCount,
      reason: score.reason,
      all: sim.formations.filter((u) => u.armyId === seat).reduce((n, u) => n + u.aliveCount, 0),
      digest: sim.getStateDigest(),
    };
  }
  const original = end(w);
  for (const arm of ['lossRelease', 'lossDepot', 'clockRelease'] as const) {
    const order: Directive = arm !== 'lossDepot' ? 'release' : seat === 0 ? 'supply-south' : 'supply-north';
    const at = arm === 'clockRelease' ? clock : loss;
    const sim = at?.fork() ?? w;
    const result = at ? input.issueOrder(sim, id, order) : { ok: false, error: 'No opportunity' };
    const g = group(sim),
      x = g.centroidX,
      z = g.centroidZ;
    const next = sim.tick + 1;
    let rejoined: number | null = null,
      moved: number | null = null,
      arrived: number | null = null;
    while (sim.winnerArmyId < 0 && sim.tick < 3600) {
      sim.step();
      const cur = sim.mission!.current,
        u = cur.groups[g.index];
      if (sim.tick === next && result.ok) {
        if (order === 'release') assert(!u.lock);
        else assert(u.lock === 'join' && u.since === next && u.post === 3 + seat);
      }
      if (
        rejoined === null &&
        sim.tick % 100 === 20 &&
        !u.lock &&
        cur.generalDecision!.sides[seat].chain!.commanders.some((c) => c.members.includes(g.index))
      )
        rejoined = sim.tick;
      if (moved === null && Math.hypot(g.centroidX - x, g.centroidZ - z) >= 10) moved = sim.tick;
      if (arrived === null && u.post === 3 + seat && u.field!.inside > 0) arrived = sim.tick;
    }
    const final = end(sim);
    if (!result.ok) assert.deepEqual(final, original);
    console.log(
      JSON.stringify({
        seed,
        seat,
        opponent,
        arm,
        order,
        original,
        when: at?.when ?? null,
        left: at?.remaining ?? null,
        prefix: at?.prefix ?? null,
        accepted: result.ok,
        error: result.error ?? null,
        rejoined,
        moved,
        arrived,
        orders: sim.mission!.spec.orders,
        final,
      }),
    );
  }
}
for (const f of fixtures) run(f);
