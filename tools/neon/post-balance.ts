/** Explain these two decisions by counting control at every post in both
 * branches. End the comparison at the earlier finish to avoid extra time.
 * Distinguish a change to our income from a change to their income. */
import assert from 'node:assert/strict';
import { SUPPLY_PHASES, supplyPhase } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { fieldScenario } from '../../apps/web/src/livemap/fieldGames.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const modes = ['delegate', 'early', 'standing'] as const;
for (const key of ['signal', 'cost'] as const) {
  const start = () => new BattleSimulation(fieldScenario(key), false);
  const initial = start();
  while (initial.tick < 520) initial.step();
  const common = initial.captureSnapshot(),
    root = initial.getStateDigest();
  const summaries = modes.map((arm) => {
    const w = start();
    w.resumeMission(structuredClone(common));
    assert.equal(w.getStateDigest(), root);
    const api = new MatchContinuityAdapter();
    api.setUiState({ controlledSide: 0 });
    if (arm !== 'delegate')
      assert(api.issueOrder(w, 'side0_9', arm === 'early' ? 'supply-center' : 'reinforce-center').ok);
    const ticks = [],
      events = [];
    while (w.tick < 3600 && w.winnerArmyId < 0) {
      w.step();
      const latest = w.mission!.current.reinforcements?.[0];
      if (latest && latest.at === w.tick) events.push(structuredClone(latest));
      const s = w.mission!.current,
        score = s.score,
        supply = score.supply!;
      const owner = score.zones.map((z) => z.leader);
      const weights = SUPPLY_PHASES[supplyPhase(w.tick)].weights;
      const income = [0, 1].map((side) => {
        const connected = owner[3 + side] === side && owner.slice(0, 3).includes(side);
        return owner.map((v, i) => (v === side ? weights[i] * (connected ? 3 : 2) : 0));
      });
      assert.deepEqual(
        income.map((r) => r.reduce((a, b) => a + b)),
        supply.rate,
      );
      const total = score.controlTicks!.map((v, i) => 20 * v + supply.remainder[i]);
      const group = w.formations[8],
        duty = s.groups[8];
      ticks.push({
        owner,
        income,
        total,
        unit: [group.centroidX, group.centroidZ],
        post: duty.post,
        inside: duty.field!.inside,
      });
    }
    assert(w.winnerArmyId >= 0);
    return {
      arm,
      ticks,
      finish: {
        tick: w.tick,
        winner: w.winnerArmyId,
        points: controlPoints(w.mission!.current.score.controlTicks!),
        tape: w.mission!.spec.orders,
        events,
      },
    };
  });
  const [delegate, , standing] = summaries;
  const events = standing.finish.events;
  assert.deepEqual(
    events.map((e) => e.status),
    ['waiting', 'called', 'sent', 'arrived'],
  );
  const call = events[1].at;
  assert.deepEqual(standing.ticks.slice(0, call - 520), delegate.ticks.slice(0, call - 520));
  const differences = summaries.slice(1).map(({ arm, ticks }) => {
    const through = Math.min(ticks.length, delegate.ticks.length);
    const first = (test: (a: (typeof ticks)[number], b: (typeof ticks)[number]) => boolean) => {
      const i = ticks.findIndex((r, i) => i < through && test(r, delegate.ticks[i]));
      return i < 0 ? null : 521 + i;
    };
    const firstMotion = first((a, b) => Math.hypot(a.unit[0] - b.unit[0], a.unit[1] - b.unit[1]) > 0.01);
    const firstPost = [0, 1, 2, 3, 4].map((i) => first((a, b) => a.owner[i] !== b.owner[i]));
    const margin = [0, 0, 0, 0, 0];
    const phaseNet = SUPPLY_PHASES.map(() => [0, 0, 0, 0, 0]);
    const team = [0, 1].map((side) => {
      const held = [0, 0, 0, 0, 0],
        earned = [0, 0, 0, 0, 0];
      for (let t = 0; t < through; t++) {
        const a = ticks[t],
          b = delegate.ticks[t];
        const phase = supplyPhase(t + 521);
        for (let i = 0; i < 5; i++) {
          held[i] += Number(a.owner[i] === side) - Number(b.owner[i] === side);
          const change = a.income[side][i] - b.income[side][i];
          earned[i] += change;
          margin[i] += side ? -change : change;
          phaseNet[phase][i] += side ? -change : change;
        }
      }
      assert.equal(
        earned.reduce((a, b) => a + b),
        ticks[through - 1].total[side] - delegate.ticks[through - 1].total[side],
      );
      return { heldSeconds: held.map((v) => v / 20), points: earned.map((v) => v / 400) };
    });
    return {
      arm,
      through: through + 520,
      firstMotion,
      firstPost,
      team,
      margin: margin.map((v) => v / 400),
      byPhase: phaseNet.map((row) => row.map((v) => v / 400)),
      net: margin.reduce((a, b) => a + b) / 400,
    };
  });
  console.log(
    JSON.stringify({
      key,
      seed: initial.scenario.seed,
      root,
      results: summaries.map(({ arm, finish }) => ({ arm, ...finish })),
      differences,
    }),
  );
}
