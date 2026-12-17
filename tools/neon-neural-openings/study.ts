/**
 * PR #109 — Fair vs Neural against Matching Predeclared Opponent Openings.
 *
 * Compares unmodified Fair and frozen update-40 Neural General on both seats of
 * Market District (v3_district) against the exact same opposing Fair General under
 * three predeclared opponent reserve tapes:
 *   - none        : no player commands
 *   - spread-abcd : opponent's 4 reserves -> plazas A, B, C, D at tick 1, release at tick 121
 *   - spread-dcba : opponent's 4 reserves -> plazas D, C, B, A at tick 1, release at tick 121
 *
 * Uses normal runtime only (no learner/sampler hooks). Never touches production files or weights.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import {
  PLAZA_ORDERS,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type ArmyId,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';

const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const OPENING_TAPES = ['none', 'spread-abcd', 'spread-dcba'] as const;
export type OpeningTapeId = (typeof OPENING_TAPES)[number];
export type CandidateKind = 'fair' | 'neural-v1';

export interface TapeExecutionCheck {
  tapeId: OpeningTapeId;
  opponentSeat: ArmyId;
  reserveIds: string[];
  deliveredAt121: number;
  allReleasedDuringLock: boolean;
  allJoinLockedThrough120: boolean;
  allReleasedAt121: boolean;
  postsMatchedAtTick20: boolean;
  opponentAcceptedAfterHandBack: number;
  tapeDigest: string;
}

export interface OpeningGameResult {
  seed: number;
  seat: ArmyId;
  tapeId: OpeningTapeId;
  candidate: CandidateKind;
  tapeDigest: string;
  winner: number;
  outcome: 'win' | 'draw' | 'loss';
  points: [number, number] | null;
  ownPoints: number;
  otherPoints: number;
  margin: number;
  endTick: number;
  reason: string;
  openingPlan: string;
  acceptedCount: number;
  executionDigest: string;
  firstOpponentOrderAfterHandBack: { tick: number; groupId: string; task: string; post: number } | null;
  opponentOrdersAfterHandBack: number;
  firstAcceptedOrder: {
    tick: number;
    groupId: string;
    task: string;
    post: number;
  } | null;
  digest: string;
}

export function getOpeningsWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

/** Build a validated District scenario with the predeclared opponent tape applied
 *  to `opponentSeat = 1 - seat`, leaving `seat` (candidate) orders untouched. */
export function buildOpponentTapeScenario(
  seed: number,
  seat: ArmyId,
  tapeId: OpeningTapeId,
  candidate: CandidateKind,
): { scenario: ScenarioV1; reserveIds: string[]; tapeDigest: string } {
  const base = loadGame('v3_district');
  assert(base?.mission?.engine === 'command-v1', 'Missing v3_district');
  base.seed = seed;
  base.mission.generals = ['fair', 'fair'];
  base.mission.generals[seat] = candidate;
  assert.equal(base.mission.orders.length, 0);

  const opponentSeat = (1 - seat) as ArmyId;
  const probe = new BattleSimulation(base, false);
  const reserves = probe.formations.filter(
    (f) => f.armyId === opponentSeat && !probe.mission!.current.groups[f.index].released,
  );
  assert.equal(reserves.length, 4, `Expected 4 reserves on opponent seat ${opponentSeat}`);
  const reserveIds = reserves.map((f) => f.id);

  const scenario = structuredClone(base);
  if (tapeId === 'spread-abcd' || tapeId === 'spread-dcba') {
    const orderSeq =
      tapeId === 'spread-abcd'
        ? [PLAZA_ORDERS[0], PLAZA_ORDERS[1], PLAZA_ORDERS[2], PLAZA_ORDERS[3]]
        : [PLAZA_ORDERS[3], PLAZA_ORDERS[2], PLAZA_ORDERS[1], PLAZA_ORDERS[0]];
    for (let i = 0; i < reserves.length; i++) {
      scenario.mission!.orders.push({ tick: 1, group: reserves[i].id, order: orderSeq[i] });
    }
    for (const f of reserves) {
      scenario.mission!.orders.push({ tick: 121, group: f.id, order: 'release' });
    }
  }

  const valid = validateScenario(scenario);
  assert(valid.ok, `Invalid scenario for tape ${tapeId}: ${valid.errors.join(', ')}`);
  const tapeDigest = digestState(scenario.mission!.orders);
  return { scenario, reserveIds, tapeDigest };
}

/** Guard ensuring two candidate scenarios share the exact same opponent tape, seed,
 *  and roster ordering (rejects mutated tapes). */
export function checkMatchedOpponentTapeGuard(
  a: ScenarioV1,
  b: ScenarioV1,
): {
  matched: boolean;
  reason: string | null;
} {
  if (a.seed !== b.seed) return { matched: false, reason: 'seed mismatch' };
  if (digestState(a.mission!.orders) !== digestState(b.mission!.orders)) {
    return { matched: false, reason: 'opponent tape orders mismatch' };
  }
  if (
    digestState(a.formations.map((f) => [f.id, f.armyId, f.count])) !==
    digestState(b.formations.map((f) => [f.id, f.armyId, f.count]))
  ) {
    return { matched: false, reason: 'roster mismatch' };
  }
  // Compare the entire validated setup with only the candidate mode normalized.
  const mode = b.mission!.generals;
  if (
    !mode ||
    mode.filter((m) => m === 'neural-v1').length !== 1 ||
    mode.filter((m) => m === 'fair').length !== 1
  ) {
    return { matched: false, reason: 'opponent controller mismatch' };
  }
  const same = structuredClone(b);
  same.mission!.generals = ['fair', 'fair'];
  if (digestState(a) !== digestState(same)) return { matched: false, reason: 'scenario mismatch' };
  const seat = mode.indexOf('neural-v1');
  const permitted = new Set(a.formations.filter((f) => f.armyId !== seat).map((f) => f.id));
  if (a.mission!.orders.some((o) => !permitted.has(o.group)))
    return { matched: false, reason: 'tape touches candidate' };
  return { matched: true, reason: null };
}

/** Verify delivered orders, join locks, posts, and tick-121 hand-back through tick 121
 *  (and check opponent accepted orders through tick 320). */
export function verifyOpponentTapeExecution(
  seed: number,
  seat: ArmyId,
  tapeId: OpeningTapeId,
): TapeExecutionCheck {
  const { scenario, reserveIds, tapeDigest } = buildOpponentTapeScenario(seed, seat, tapeId, 'neural-v1');
  const opponentSeat = (1 - seat) as ArmyId;
  const w = new BattleSimulation(scenario, false);
  const state = w.mission!.current;
  const reserveIndices = reserveIds.map((id) => {
    const f = w.formations.find((form) => form.id === id);
    assert(f, `Missing reserve ${id}`);
    return f.index;
  });

  const expectedPosts = tapeId === 'spread-abcd' ? [0, 1, 2, 3] : [3, 2, 1, 0];
  let allReleasedDuringLock = true;
  let allJoinLockedThrough120 = true;
  let allReleasedAt121 = true;
  let postsMatchedAtTick20 = true;
  let deliveredAt121 = 0;
  let opponentAcceptedAfterHandBack = 0;

  while (w.tick < 320 && w.winnerArmyId === -1) {
    w.step();
    if (w.tick <= 121) {
      if (tapeId !== 'none') {
        for (let i = 0; i < reserveIndices.length; i++) {
          const g = state.groups[reserveIndices[i]];
          if (!g.released) allReleasedDuringLock = false;
          if (w.tick < 121 && g.lock !== 'join') allJoinLockedThrough120 = false;
          if (w.tick === 121 && g.lock !== null) allReleasedAt121 = false;
          if (w.tick === 20 && g.post !== expectedPosts[i]) postsMatchedAtTick20 = false;
        }
      }
      if (w.tick === 121) deliveredAt121 = state.delivered;
    } else {
      const oppRec = state.generalDecision?.sides[opponentSeat];
      if (oppRec?.lastReviewTick === w.tick) {
        opponentAcceptedAfterHandBack += oppRec.recipients.filter((r) => r.accepted).length;
      }
    }
  }

  return {
    tapeId,
    opponentSeat,
    reserveIds,
    deliveredAt121,
    allReleasedDuringLock,
    allJoinLockedThrough120,
    allReleasedAt121,
    postsMatchedAtTick20,
    opponentAcceptedAfterHandBack,
    tapeDigest,
  };
}

/** Run one full game in the normal runtime (no learner/sampler hooks). */
export function runOpeningGame(
  seed: number,
  seat: ArmyId,
  tapeId: OpeningTapeId,
  candidate: CandidateKind,
  scenarioOverride?: ScenarioV1,
): OpeningGameResult {
  const built = scenarioOverride
    ? {
        scenario: structuredClone(scenarioOverride),
        tapeDigest: digestState(scenarioOverride.mission!.orders),
      }
    : buildOpponentTapeScenario(seed, seat, tapeId, candidate);

  const w = new BattleSimulation(built.scenario, false);
  const state = w.mission!.current;
  const score = state.score;
  const limit = built.scenario.mission!.seconds * 20;

  assert.equal(built.scenario.mission!.generals?.[seat], candidate);
  assert.equal(built.scenario.mission!.generals?.[1 - seat], 'fair');
  assert.equal(built.scenario.seed, seed);
  const reserves = w.formations.filter((f) => f.armyId !== seat && !state.groups[f.index].released);
  assert.equal(reserves.length, 4);
  const execution: unknown[] = [];
  const hasTape = tapeId !== 'none';
  const posts = tapeId === 'spread-abcd' ? [0, 1, 2, 3] : [3, 2, 1, 0];
  let firstOpponentOrderAfterHandBack: OpeningGameResult['firstOpponentOrderAfterHandBack'] = null;
  let opponentOrdersAfterHandBack = 0;
  let openingPlan = 'none';
  let reviews = 0;
  let acceptedCount = 0;
  let firstAcceptedOrder: OpeningGameResult['firstAcceptedOrder'] = null;

  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (w.tick <= 121) {
      assert.equal(state.delivered, hasTape ? (w.tick < 121 ? 4 : 8) : 0);
      const snapshot = reserves.map((f, i) => {
        const g = state.groups[f.index];
        if (hasTape) {
          assert(g.released);
          assert.equal(g.lock, w.tick < 121 ? 'join' : null);
          if (w.tick < 121) assert.equal(g.post, posts[i]);
        } else assert.equal(g.lock, null);
        return [f.id, g.lock, g.released, g.post, g.field!.order.task, g.goalX, g.goalZ];
      });
      execution.push([w.tick, state.delivered, snapshot]);
    }
    const other = state.generalDecision?.sides[1 - seat];
    if (w.tick > 121 && other?.lastReviewTick === w.tick) {
      for (const { accepted, groupId, task, post } of other.recipients) {
        if (!accepted) continue;
        opponentOrdersAfterHandBack++;
        firstOpponentOrderAfterHandBack ??= { tick: w.tick, groupId, task, post };
      }
    }
    const rec = state.generalDecision?.sides[seat];
    if (rec?.lastReviewTick === w.tick) {
      assert(!rec.neuralFallback, 'Unexpected neural fallback');
      reviews++;
      if (reviews === 1) openingPlan = rec.planId;
      for (const r of rec.recipients) {
        if (!r.accepted) continue;
        acceptedCount++;
        if (!firstAcceptedOrder) {
          firstAcceptedOrder = {
            tick: w.tick,
            groupId: r.groupId,
            task: r.task,
            post: r.post,
          };
        }
      }
    }
  }

  assert(w.winnerArmyId >= 0, 'Expected official result by deadline');
  const pts = score.controlTicks ? (controlPoints(score.controlTicks) as [number, number]) : null;
  const ownPoints = pts ? pts[seat] : w.winnerArmyId === seat ? 1 : 0;
  const otherPoints = pts ? pts[1 - seat] : w.winnerArmyId === 1 - seat ? 1 : 0;
  const outcome: 'win' | 'draw' | 'loss' =
    w.winnerArmyId === seat ? 'win' : w.winnerArmyId === 1 - seat ? 'loss' : 'draw';

  return {
    seed,
    seat,
    tapeId,
    candidate,
    tapeDigest: built.tapeDigest,
    winner: w.winnerArmyId,
    outcome,
    points: pts,
    ownPoints,
    otherPoints,
    margin: ownPoints - otherPoints,
    endTick: w.tick,
    reason: score.reason ?? '',
    openingPlan,
    executionDigest: digestState(execution),
    firstOpponentOrderAfterHandBack,
    opponentOrdersAfterHandBack,
    acceptedCount,
    firstAcceptedOrder,
    digest: w.getStateDigest(),
  };
}

/** Validate JSON round-trip portability on a matched pair. */
export function verifyPortabilityRoundTrip(seed: number, seat: ArmyId, tapeId: OpeningTapeId) {
  const { scenario } = buildOpponentTapeScenario(seed, seat, tapeId, 'neural-v1');
  const json = serializeScenario(scenario);
  const parsed = parseScenarioJson(json);
  assert(parsed.ok && parsed.value, 'Failed to parse serialized scenario');
  const direct = runOpeningGame(seed, seat, tapeId, 'neural-v1', scenario);
  const portable = runOpeningGame(seed, seat, tapeId, 'neural-v1', parsed.value);
  return {
    portableDigestMatches: direct.digest === portable.digest,
    directDigest: direct.digest,
    portableDigest: portable.digest,
    points: direct.points,
    endTick: direct.endTick,
  };
}
