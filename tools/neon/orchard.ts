/** Can one request reproduce the result? A single observed disagreement
 * followed by a fixed panel of 16 new starts from both sides. Only the
 * ordinary saved game and the player's public interface can act here. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario, type ArmyId } from '@battlelab/scenario-schema';
import { fieldScenario } from '../../apps/web/src/livemap/fieldGames.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const starts = [102960200, ...Array.from({ length: 16 }, (_, i) => 68960040 + i)];
const review = 420;
const physical = (w: BattleSimulation) => digestState([w.formations, w.captureSnapshot().kinematicsA]);
function run(seed: number, seat: ArmyId, key: 'orchard' | 'grove') {
  const game = fieldScenario(key);
  game.seed = seed;
  if (seat) game.mission!.generals!.reverse();
  const parsed = parseScenarioJson(serializeScenario(game));
  assert(parsed.ok);
  const create = () => new BattleSimulation(structuredClone(parsed.value!), false);
  const start = create();
  while (start.tick < review - 1 && start.winnerArmyId < 0) start.step();
  assert.equal(start.tick, review - 1);
  const snap = start.captureSnapshot(),
    prefix = start.getStateDigest();
  const group = seat ? 'm_3' : 'v_3';
  const trace: [number, number][] = [];
  const arms =
    seed === starts[0] || key === 'orchard' ? ([null, 'ask-near', 'ask-spread'] as const) : ([null] as const);
  for (const request of arms) {
    const w = create();
    w.resumeMission(structuredClone(snap));
    assert.equal(w.getStateDigest(), prefix);
    const input = new MatchContinuityAdapter();
    input.setUiState({ controlledSide: seat });
    const result = request ? input.issueOrder(w, group, request) : undefined;
    if (result?.ok) assert.equal(result.value!.tick, review);
    w.step();
    const current = w.mission!.current;
    const unit = w.formations.find((f) => f.id === group)!;
    const team = current.generalDecision!.sides[seat];
    assert.equal(team.neuralFallback, false);
    const c = team.chain!.commanders.find((x) => x.members.includes(unit.index));
    const receipt = current.fieldOrders?.find((r) => r.tick === review && r.unit === unit.index);
    const orders = team.recipients
      .filter((x) => x.accepted)
      .map((x) => [x.groupId, current.groups[x.groupIndex].field?.order.method ?? null]);
    const decision = {
      status: result ? (result.ok ? (receipt?.status ?? 'no-reply') : 'blocked') : 'delegated',
      normal: receipt?.normal ?? null,
      tactic: c?.tactic ?? null,
      orders,
    };
    let firstMotion: number | null = null,
      farthest = 0;
    while (w.winnerArmyId < 0 && w.tick < 12000) {
      const i = w.tick - review;
      if (!request) trace.push([unit.centroidX, unit.centroidZ]);
      else if (trace[i]) {
        const d = Math.hypot(unit.centroidX - trace[i][0], unit.centroidZ - trace[i][1]);
        if (firstMotion === null && d > 0.01) firstMotion = w.tick;
        farthest = Math.max(farthest, d);
      }
      w.step();
    }
    const score = w.mission!.current.score;
    assert(w.winnerArmyId >= 0 && score.reason);
    const alive = w.formations.filter((f) => f.armyId === seat).map((f) => f.aliveCount);
    console.log(
      JSON.stringify({
        seed,
        seat,
        key,
        request,
        prefix,
        ...decision,
        firstMotion,
        farthest: Math.round(farthest * 100) / 100,
        tick: w.tick,
        winner: w.winnerArmyId,
        reason: score.reason,
        control: controlPoints(score.controlTicks!),
        alive,
        physical: physical(w),
      }),
    );
  }
}
for (const seed of starts)
  for (const seat of [0, 1] as const) {
    if (seed === starts[0] && seat === 1) continue;
    for (const key of ['orchard', 'grove'] as const) run(seed, seat, key);
  }
