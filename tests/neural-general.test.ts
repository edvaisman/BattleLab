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
import { intervention, playPair } from '../tools/neural/match.js';
import {
  checkContinuationPair,
  checkDirectPair,
  checkFixedPair,
  directOpening,
} from '../tools/neural/direct.js';
import { pairedDifference, summarize } from '../tools/neural/summary.js';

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
    expect(validateScenario({ ...s, mission: { ...s.mission, generals: ['neural-v999', 'fair'] } }).ok).toBe(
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
    const observed = observe(false);
    expect(observe(true)).toEqual(observed);
    const memory = Array(HIDDEN).fill(0);
    const result = greedy(model, observed.obs, memory);
    const reverse = greedy(
      model,
      {
        ...observed.obs,
        groups: [...observed.obs.groups].reverse(),
        plans: [...observed.obs.plans].reverse(),
      },
      memory,
    );
    expect(reverse.memory).toEqual(result.memory);
    expect(reverse.logits.reverse()).toEqual(result.logits);
    expect(new Set(result.logits).size).toBeGreaterThan(1);
  });

  it('preserves the recurrent state and next decisions on seek, restore, reset and import', () => {
    const s = setup('neon_salt_plain_standard');
    s.mission!.generals = ['neural-v1', 'neural-v1'];
    const w = new BattleSimulation(s);
    const first = to(w, 20);
    expect(first.neuralMemory).toHaveLength(HIDDEN);
    expect(w.mission!.current.generalDecision!.sides[1].neuralMemory).not.toBe(first.neuralMemory);
    const truncated = w.captureSnapshot();
    delete truncated.mission!.generalDecision!.sides[0].neuralMemory;
    expect(() => new BattleSimulation(s).resumeMission(truncated)).toThrow(/Incompatible neural/);
    to(w, 395);
    const saved = w.captureSnapshot();
    const finish = structuredClone(to(w, 745)),
      digest = w.getStateDigest();
    expect(finish.neuralMemory).not.toEqual(saved.mission!.generalDecision!.sides[0].neuralMemory);
    w.seek(395);
    w.seek(745);
    expect(w.getStateDigest()).toEqual(digest);
    const stale = structuredClone(saved);
    stale.mission!.generalDecision!.sides[0].neuralFingerprint = 'old-checkpoint';
    expect(() => new BattleSimulation(s).resumeMission(stale)).toThrow(/Incompatible neural/);
    const damaged = structuredClone(saved);
    damaged.mission!.generalDecision!.sides[0].neuralMemory = [NaN];
    expect(() => new BattleSimulation(s).resumeMission(damaged)).toThrow(/Incompatible neural/);
    const missing = structuredClone(saved);
    delete missing.mission!.generalDecision;
    expect(() => new BattleSimulation(s).resumeMission(missing)).toThrow(/Incompatible neural/);
    const resumed = new BattleSimulation(s);
    resumed.resumeMission(saved);
    const fresh = new BattleSimulation(parseScenarioJson(serializeScenario(s)).value!);
    for (const other of [resumed, fresh, new BattleSimulation(s)]) {
      expect(to(other, 745)).toEqual(finish);
      expect(other.getStateDigest()).toEqual(digest);
    }
  });

  it('changes its input only once the observation is delivered', () => {
    const atReview = (received?: number) => {
      const inputs: Observation[] = [];
      const w = new BattleSimulation(setup(), false, undefined, (_i, _t, obs, previous) => {
        inputs.push(obs);
        return greedy(model, obs, previous);
      });
      if (received) {
        w.mission!.current.pendingReports[0] = {
          source: 0,
          post: 0,
          army: 0,
          tick: 0,
          received,
          x: 4,
          z: 8,
          front: { x: 4, z: 8, span: 15, facing: 0, engaged: false },
        };
      }
      const review = to(w, 20);
      expect(inputs).toHaveLength(1);
      return { input: inputs[0], memory: review.neuralMemory };
    };
    const none = atReview(),
      pending = atReview(21),
      delivered = atReview(20);
    expect(pending).toEqual(none);
    expect(delivered.input.context).not.toEqual(none.input.context);
    expect(delivered.memory).not.toEqual(none.memory);
  });

  it('keeps offline controls separate from the deployed path and from player links', () => {
    expect(intervention(0, 'neural-v1', 'fair')).toBeUndefined();
    expect(intervention(1, 'fair', 'fair')).toBeUndefined();
    const s = setup('v3_district');
    for (const id of ['release-only', 'zero-memory', 'fair-after-release', 'release-then-fair']) {
      expect(validateScenario({ ...s, mission: { ...s.mission, generals: [id, 'fair'] } }).ok).toBe(false);
    }
    const release = intervention(0, 'release-only', 'fair')!;
    const w = new BattleSimulation(s, false, undefined, release);
    const d = to(w, 20);
    expect(d.planId).toBe('reinforce');
    expect(d.recipients.some((r) => r.accepted)).toBe(true);
    expect(to(w, 120).planId).toBe('keep');
    const obs: Observation = {
      context: Array(CONTEXT).fill(0),
      groups: [Array(GROUP).fill(1)],
      plans: [Array(PLAN).fill(0), Array(PLAN).fill(1)],
    };
    const reset = intervention(1, 'zero-memory', model)!;
    const h = Array(HIDDEN).fill(0.5);
    const ids = ['keep', 'ward'];
    expect(reset(1, 120, obs, h, ids)).toEqual(greedy(model, obs, Array(HIDDEN).fill(0)));
    expect(reset(0, 120, obs, h, ids)).toEqual(greedy(model, obs, h));
    expect(reset(1, 120, obs, h, ids).memory).not.toEqual(reset(0, 120, obs, h, ids).memory);
  });

  it('executes a different opening from Fair with the frozen actor on either seat', () => {
    const source = loadGame('v3_district')!;
    source.seed = 15_000_000;
    const fair = new BattleSimulation(source, false);
    to(fair, 20);
    for (const seat of [0, 1] as const) {
      const game = structuredClone(source);
      game.mission!.generals![seat] = 'neural-v1';
      const w = new BattleSimulation(game, false);
      expect(w.trainingSampler).toBeUndefined();
      to(w, 20);
      const baseline = fair.mission!.current.generalDecision!.sides[seat];
      const chosen = w.mission!.current.generalDecision!.sides[seat];
      expect(baseline.planId).toBe('keep');
      expect(chosen.planId).toBe('reinforce');
      expect(chosen.neuralFallback).toBe(false);
      expect(chosen.neuralProposal?.count).toBeGreaterThan(1);
      expect(chosen.chosenScore).toBeGreaterThan(chosen.runnerUpScore);
      const sent = chosen.recipients.filter((r) => r.accepted);
      expect(sent).toHaveLength(4);
      for (const r of sent) {
        expect(fair.mission!.current.groups[r.groupIndex].released).toBe(false);
        expect(w.mission!.current.groups[r.groupIndex]).toMatchObject({ released: true, assignedAt: 20 });
      }
      const rival = 1 - seat;
      expect(w.mission!.current.generalDecision!.sides[rival]).toEqual(
        fair.mission!.current.generalDecision!.sides[rival],
      );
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

  it('compares later choices after a common opening and detects a changed order history', () => {
    const board = 'neon_long_orchard_wooded';
    const pair = playPair(board, 15_600_001, 'neural-v1', 'release-only');
    checkDirectPair(pair);
    pair.games[0].opponentOrders = 'different';
    expect(() => checkDirectPair(pair)).toThrow(/different orders/);
    expect(() => directOpening('neon_four_bells_standard', 15_600_001)).toThrow(/reserve release/);
  }, 30_000);

  it('hands the same opening to active Fair and detects a mismatched state', () => {
    const seed = 15_750_003;
    const pair = playPair('neon_long_orchard_wooded', seed, 'neural-v1', 'fair-after-release');
    checkContinuationPair(pair);
    for (const game of pair.games) {
      expect(game.opponent.policyChoices).toBe(1);
      expect(game.opponent.reviews).toBeGreaterThan(1);
    }
    pair.games[1].commonOpening = 'stale';
    expect(() => checkContinuationPair(pair)).toThrow(/Common opening/);
    expect(() => playPair('neon_salt_plain_standard', seed, 'neural-v1', 'fair-after-release')).toThrow(
      /release reserves/,
    );
    expect(() => intervention(1, 'fair', 'fair-after-release')).toThrow(/matched opening/);
  }, 30_000);

  it('matches the fixed release to Neural while leaving the Fair opponent intact', () => {
    const pair = playPair('neon_long_orchard_wooded', 15_780_000, 'release-then-fair', 'fair');
    checkFixedPair(pair);
    for (const game of pair.games) {
      expect(game.candidate.policyChoices).toBe(1);
      expect(game.candidate.reviews).toBeGreaterThan(1);
      expect(game.opponent.policyChoices).toBe(0);
    }
    pair.games[0].fixedOpening = pair.games[1].fixedOpening;
    expect(() => checkFixedPair(pair)).toThrow(/Fixed opening does not reproduce/);
    expect(() => intervention(0, 'release-then-fair', 'full-board')).toThrow(/against Fair/);
  }, 30_000);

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
    const broken = structuredClone(pair);
    broken.games[1].opponent.arrived = broken.games[1].opponent.newOrders + 1;
    expect(() => summarize([broken])).toThrow(/Invalid assignment counts/);
    const tie = structuredClone(pair);
    tie.seed++;
    for (const g of tie.games) g.winner = 2;
    expect(summarize([tie])).toMatchObject({ win: 0, draw: 2, loss: 0, score: 0.5, interval95: [0.5, 0.5] });
    expect(() => pairedDifference([tie], [pair])).toThrow(/same game and seed/);
    const sweep = structuredClone(tie);
    for (const g of sweep.games) g.winner = g.side;
    expect(pairedDifference([sweep], [tie])).toEqual({
      delta: 0.5,
      interval95: [0.5, 0.5],
      ordersDiffer: 0,
      winnerDiffers: 2,
    });
  });
});
