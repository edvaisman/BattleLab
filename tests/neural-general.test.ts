import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario, validateScenario } from '@battlelab/scenario-schema';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { missionLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { createGeneralDecisionState } from '../packages/simulation-core/src/v3/armyGeneral.js';
import {
  CONTEXT,
  GROUP,
  HIDDEN,
  PLAN,
  greedy,
  parseModel,
  type Observation,
  type Sampler,
} from '../packages/simulation-core/src/v3/neural/network.js';
import raw from '../packages/simulation-core/src/v3/neural/weights.json';
import { playPair } from '../tools/neural/match.js';
import { summarize } from '../tools/neural/summary.js';

const model = parseModel(raw);
const setup = (id = 'neon_salt_plain_standard') => {
  const s = loadGame(id)!;
  s.mission!.generals = ['neural-v1', 'fair'];
  return s;
};
function to(w: BattleSimulation, tick: number) {
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(tick);
  return w.mission!.current.generalDecision!.sides[0];
}

describe('Neural v1 · reports only', () => {
  it('round-trips a versioned opt-in through JSON and share links without changing old games', async () => {
    const s = setup();
    expect(loadGame(s.id)!.mission!.generals).toEqual(['fair', 'fair']);
    expect(parseScenarioJson(serializeScenario(s)).value!.mission!.generals).toEqual(['neural-v1', 'fair']);
    const url = new URL(await missionLink('https://example.test/', s));
    expect((await readLaunch(url))!.mission!.generals).toEqual(['neural-v1', 'fair']);
    expect(validateScenario({ ...s, mission: { ...s.mission, generals: ['neural-v2', 'fair'] } }).ok).toBe(
      false,
    );
    expect(validateScenario({ ...s, mission: { ...s.mission, engine: undefined } }).ok).toBe(false);
    expect(() => parseModel({ ...raw, version: 2 })).toThrow();
    expect(() => parseModel({ ...raw, layers: { ...raw.layers, actor: [NaN] } })).toThrow();
    const corrupt = structuredClone(raw);
    corrupt.layers.plan[0] = Infinity;
    expect(() => parseModel(corrupt)).toThrow();
  });

  it('keeps unseen opponents and not-yet-delivered reports out of every input, logit and order', () => {
    const observe = (shift: boolean) => {
      const s = setup('v3_district');
      if (shift) {
        for (const f of s.formations.filter((f) => f.armyId === 1).slice(0, 2)) f.x += 12;
      }
      const inputs: Observation[] = [];
      const sample: Sampler = (_i, _t, obs, old) => {
        inputs.push(obs);
        return greedy(model, obs, old);
      };
      const w = new BattleSimulation(s, false, undefined, sample);
      if (shift)
        w.mission!.current.command!.dispatches.push({
          source: 0,
          post: 0,
          observed: 1,
          arrives: 80,
          cause: 'losses',
          strength: 1,
          losses: 3,
          eventTick: 1,
          x: 2,
          z: 5,
        });
      const review = to(w, 20);
      expect(review.vision).toBe('fair-reports');
      expect(review.neuralFallback).toBe(false);
      expect(inputs).toHaveLength(1);
      const [obs] = inputs;
      expect(obs.context).toHaveLength(CONTEXT);
      expect(obs.groups).toHaveLength(s.formations.filter((f) => !f.armyId).length);
      expect(obs.groups.every((row) => row.length === GROUP)).toBe(true);
      expect(obs.plans.every((row) => row.length === PLAN)).toBe(true);
      expect(obs.plans.length).toBeGreaterThan(1);
      expect([...obs.context, ...obs.groups.flat(), ...obs.plans.flat()].every(Number.isFinite)).toBe(true);
      return { obs, review };
    };
    expect(observe(true)).toEqual(observe(false));
  });

  it('preserves the recurrent state and next decisions on seek, restore, reset and import', () => {
    const s = setup('neon_salt_plain_standard');
    s.mission!.generals = ['neural-v1', 'neural-v1'];
    const w = new BattleSimulation(s);
    const first = to(w, 20);
    expect(first.neuralMemory).toHaveLength(HIDDEN);
    expect(w.mission!.current.generalDecision!.sides[1].neuralMemory).not.toBe(first.neuralMemory);
    to(w, 395);
    const saved = w.captureSnapshot();
    const finish = structuredClone(to(w, 745)),
      digest = w.getStateDigest();
    expect(finish.neuralMemory).not.toEqual(saved.mission!.generalDecision!.sides[0].neuralMemory);
    w.seek(395);
    w.seek(745);
    expect(w.getStateDigest()).toEqual(digest);
    const resumed = new BattleSimulation(s);
    resumed.resumeMission(saved);
    const fresh = new BattleSimulation(parseScenarioJson(serializeScenario(s)).value!);
    for (const other of [resumed, fresh, new BattleSimulation(s)]) {
      expect(to(other, 745)).toEqual(finish);
      expect(other.getStateDigest()).toEqual(digest);
    }
  });

  it('uses actual assignments, respects player locks and preserves the dispatch-off control', () => {
    const s = setup('neon_four_bells_standard');
    s.mission!.orders.push({ tick: 1, group: s.formations[0].id, order: 'hold' });
    // A controlled choice isolates the proposal→order seam from model strength.
    const choose: Sampler = (_i, _t, obs, old) => ({ ...greedy(model, obs, old), index: 1 });
    expect(() => new BattleSimulation(s, true, undefined, choose)).toThrow(/replay/);
    const a = new BattleSimulation(s, false, undefined, choose),
      b = new BattleSimulation(s, false, undefined, choose);
    b.mission!.current.generalDecision = createGeneralDecisionState(s.mission);
    b.mission!.current.generalDecision.dispatchEnabled = false;
    const accepted = to(a, 20).recipients.filter((r) => r.accepted);
    expect(accepted.length).toBeGreaterThan(1);
    expect(
      accepted.every((r) => r.groupIndex !== 0 && a.mission!.current.groups[r.groupIndex].assignedAt === 20),
    ).toBe(true);
    expect(to(b, 20).replanCount).toBe(0);
    to(a, 200);
    to(b, 200);
    expect(a.mission!.current.groups[0].lock).toBe('hold');
    expect(
      accepted.some(
        (r) =>
          a.formations[r.groupIndex].centroidX !== b.formations[r.groupIndex].centroidX ||
          a.formations[r.groupIndex].centroidZ !== b.formations[r.groupIndex].centroidZ,
      ),
    ).toBe(true);
  });

  it('benchmarks both starting sides through official results with independent fresh worlds', () => {
    const pair = playPair('neon_salt_plain_standard', 10_003_123, 'neural-v1', 'fair');
    expect(pair.games.map((g) => g.side)).toEqual([0, 1]);
    expect(pair.games.every((g) => g.candidate.reviews > 0 && g.opponent.reviews > 0 && !!g.reason)).toBe(
      true,
    );
    const result = summarize([pair]);
    expect(result.win + result.draw + result.loss).toBe(2);
    expect(result.candidate.arrived).toBeLessThanOrEqual(result.candidate.newOrders);
    expect(() => summarize([pair, pair])).toThrow(/Duplicate/);
    const tie = structuredClone(pair);
    tie.seed++;
    for (const g of tie.games) g.winner = 2;
    expect(summarize([tie])).toMatchObject({ win: 0, draw: 2, loss: 0, score: 0.5, interval95: [0.5, 0.5] });
  });
});
