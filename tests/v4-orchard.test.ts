import { describe, expect, it } from 'vitest';
import {
  FIELD_RULES,
  SELF_PLAY,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type FieldRequest,
} from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { selfPlay, loadSelfPlay, policyFor } from '../packages/simulation-core/src/v3/chain/controller.js';
import { initial } from '../packages/simulation-core/src/v3/chain/network.js';
import packed from '../packages/simulation-core/src/v3/chain/models/round1-int8.json';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';
import { fieldGames, fieldScenario, readFieldGame } from '../apps/web/src/livemap/fieldGames.js';
import { fieldStep, orchardStatus } from '../apps/web/src/livemap/fieldStep.js';
import { Exercise } from '../apps/web/src/desk/engine.js';
import { first, fromLink, url, type Setup } from '../apps/web/src/desk/rules.js';
import { setGenerals } from '../apps/web/src/profileSetup.js';

type Start = 'orchard' | 'grove' | 'thicket';
const create = (key: Start, order?: FieldRequest) => {
  const game = fieldScenario(key);
  if (order) game.mission!.orders = [{ tick: 420, group: 'v_3', order }];
  const portable = parseScenarioJson(serializeScenario(game));
  expect(portable.ok).toBe(true);
  return new BattleSimulation(portable.value!, false);
};
function advance(w: BattleSimulation, through: number) {
  while (w.tick < through && w.winnerArmyId < 0) w.step();
  return w;
}
const board = (w: BattleSimulation) => w.mission!.current;
const alive = (w: BattleSimulation) =>
  w.formations.filter((f) => f.armyId === 0).reduce((n, f) => n + f.aliveCount, 0);
const physical = (w: BattleSimulation) => digestState([w.formations, w.captureSnapshot().kinematicsA]);
const run = (w: BattleSimulation) => {
  advance(w, 12000);
  expect(board(w).score.reason).toBe('alone');
  return [w.winnerArmyId, alive(w), w.tick, ...controlPoints(board(w).score.controlTicks!)];
};
const win = [0, 14, 1921, 63, 12],
  loss = [1, 4, 2521, 49, 55];
describe('Self-play and the Long Orchard', () => {
  it('adds an explicit version, rejects changed weights, and leaves existing teams alone', () => {
    expect(selfPlay?.policy.fingerprint).toBe('0c741c84f1aaa105');
    expect(policyFor(SELF_PLAY)).toBe(selfPlay?.policy);
    expect(policyFor('neural-v2').fingerprint).not.toBe(selfPlay!.policy.fingerprint);
    expect(loadSelfPlay(null)).toBeUndefined();
    for (const key of ['scale', 'offset', 'byte', 'pad', 'shape', 'size']) {
      const copy = structuredClone(packed);
      if (key === 'scale') copy.tensors.commander.plan.scale *= 1.1;
      if (key === 'offset') copy.tensors.commander.group.offset = 0;
      if (key === 'byte')
        copy.weightsB64 = (copy.weightsB64[0] === 'A' ? 'B' : 'A') + copy.weightsB64.slice(1);
      if (key === 'pad') copy.weightsB64 = copy.weightsB64.slice(0, -1) + 'A';
      if (key === 'shape') copy.meta.generalHidden++;
      if (key === 'size') copy.totalBytes = 2 ** 40;
      expect(loadSelfPlay(copy), key).toBeUndefined();
    }
    const game = fieldScenario('grove');
    expect(game.mission!.generals).toEqual(['neural-v2', 'neural-v2']);
    setGenerals(game.mission!, SELF_PLAY, 'neural-v2');
    expect(game.mission!.commandRules).toBe(FIELD_RULES);
    expect(validateScenario(game).ok).toBe(true);
    game.mission!.commandRules = 'profiles-v7';
    expect(validateScenario(game).ok).toBe(false);
    expect(fieldScenario('edge').mission!.generals).toEqual(['neural-v2', 'disciplined-v1']);
  });
  it('recovers private 40/24 memory on ordinary saves and rejects stale or malformed state', () => {
    const w = advance(create('orchard'), 419),
      snap = w.captureSnapshot();
    const c = snap.mission!.generalDecision!.sides[0].chain!;
    expect(c.fingerprint).toBe(selfPlay!.policy.fingerprint);
    expect(c.memory).toHaveLength(40);
    expect(c.commanders[1].memory).toHaveLength(24);
    expect(c.commanders[1].memory).not.toBe(c.commanders[0].memory);
    for (const kind of ['round', 'version', 'width', 'range']) {
      const bad = structuredClone(snap),
        x = bad.mission!.generalDecision!.sides[0].chain!;
      if (kind === 'round') x.commanders[1].memory![0] = 1e-9;
      if (kind === 'version') x.fingerprint = policyFor('neural-v2').fingerprint;
      if (kind === 'width') x.memory!.pop();
      if (kind === 'range') x.commanders[1].memory![0] = 2;
      expect(() => create('orchard').resumeMission(bad), kind).toThrow();
    }
    const live = create('orchard');
    live.resumeMission(structuredClone(snap));
    expect(live.getStateDigest()).toBe(w.getStateDigest());
    const adapter = new MatchContinuityAdapter();
    adapter.setUiState({ controlledSide: 1 });
    expect(adapter.issueOrder(live, 'v_3', 'ask-spread').ok).toBe(false);
    adapter.setUiState({ controlledSide: 0 });
    expect(adapter.issueOrder(live, 'v_3', 'ask-spread').ok).toBe(true);
    expect(live.mission!.spec.orders).toEqual([{ tick: 420, group: 'v_3', order: 'ask-spread' }]);
    const replay = advance(create('orchard', 'ask-spread'), 419);
    expect(physical(replay)).toBe(physical(w));
    live.step();
    replay.step();
    w.step();
    expect(replay.getStateDigest()).toBe(live.getStateDigest());
    expect(fieldStep(live, 'orchard').first).toMatchObject({
      tick: 420,
      slot: 1,
      normal: 'near',
      status: 'accepted',
    });
    expect(orchardStatus(live, 'orchard')).toMatch(/Visitor 3.*\nOrder · Sweep.*Now · Rotate pairs/);
    expect(orchardStatus(w, 'orchard')).toMatch(/Order · Hold near edge.*Now · Rotate pairs/);
    expect(board(live).groups[2].lock).toBeNull();
    const [us, them] = board(live).generalDecision!.sides;
    const before = board(w).generalDecision!.sides;
    expect(them).toEqual(before[1]);
    expect(us.chain!.memory).toEqual(before[0].chain!.memory);
    expect(us.chain!.commanders.map((c) => c.memory)).toEqual(
      before[0].chain!.commanders.map((c) => c.memory),
    );
    expect(us.recipients.filter((r) => r.accepted).map((r) => r.groupId)).toEqual(['v_3']);
    expect(board(live).groups[2].field!.order.method).toBe('sweep');
    expect(board(w).groups[2].field!.order.method).toBe('anchor');
    const after = create('orchard', 'ask-spread');
    after.resumeMission(structuredClone(live.captureSnapshot()));
    const distance = () =>
      Math.hypot(
        w.formations[2].centroidX - live.formations[2].centroidX,
        w.formations[2].centroidZ - live.formations[2].centroidZ,
      );
    advance(live, 520);
    expect(orchardStatus(live, 'orchard')).toMatch(/8 of 10 left\nOrder · Sweep.*Now · Recover/);
    advance(w, 689);
    advance(live, 689);
    expect(distance()).toBeLessThanOrEqual(0.01);
    w.step();
    live.step();
    expect(distance()).toBeGreaterThan(0.01);
    expect(run(w)).toEqual(loss);
    expect(run(live)).toEqual(win);
    for (const copy of [replay, after]) {
      expect(run(copy)).toEqual(win);
      expect(copy.getStateDigest()).toBe(live.getStateDigest());
    }
  });
  it('traces the disagreement to field memory using identical legal inputs', () => {
    const seen: number[][] = [];
    const w = new BattleSimulation(fieldScenario('orchard'), false, undefined, undefined, {
      fingerprint: 'inspection-only',
      pick(...args) {
        const [b, slot, duty, units, plans] = args;
        const actor = policyFor(b.v.side === 0 ? SELF_PLAY : 'neural-v2');
        const reply = actor.pick(...args);
        if (b.v.side === 0 && b.v.tick === 420 && slot === 1) {
          expect(b.v.vision).toBe('fair-reports');
          expect(duty).toBe('protect');
          expect(units.map((g) => g.id)).toEqual(['v_3', 'v_4']);
          expect(plans.map((p) => p.id)).toEqual(['near', 'spread']);
          const empty = actor.pick(b, slot, duty, units, plans, initial(slot));
          seen.push([reply.index, empty.index]);
        }
        return reply;
      },
    });
    advance(w, 420);
    expect(seen).toEqual([[0, 1]]);
    expect(physical(w)).toBe(physical(advance(create('orchard'), 420)));
  });
  it('reverses the first outcome with the other team and loses with the same advice on a fresh start', () => {
    for (const [key, normal, asked] of [
      ['grove', win, loss],
      ['thicket', [0, 10, 1991, 78, 4], [1, 3, 1735, 9, 59]],
    ] as const) {
      expect(readFieldGame(key)).toBe(key);
      const w = create(key);
      const ask = create(key, fieldGames[key].request);
      expect(physical(advance(w, 419))).toBe(physical(advance(ask, 419)));
      expect(run(w)).toEqual(normal);
      expect(run(ask)).toEqual(asked);
      expect(fieldStep(ask, key).first?.status).toBe('accepted');
    }
  });
  it('distinguishes an accepted order from the first changed movement and loss', () => {
    for (const [key, leg, motion, loss] of [
      ['orchard', 683, 683, 906],
      ['thicket', 453, 453, 509],
    ] as const) {
      const a = create(key),
        b = create(key, 'ask-spread');
      let changedLeg = 0,
        changedMotion = 0,
        changedLoss = 0;
      while (a.tick < loss) {
        a.step();
        b.step();
        if (
          !changedLeg &&
          JSON.stringify(board(a).groups[2].field!.leg) !== JSON.stringify(board(b).groups[2].field!.leg)
        )
          changedLeg = a.tick;
        if (
          !changedMotion &&
          a.kinematicsA.some((v, j) => j % 4 < 2 && Math.abs(v - b.kinematicsA[j]) > 0.01)
        )
          changedMotion = a.tick;
        if (!changedLoss && a.formations.some((f, i) => f.aliveCount !== b.formations[i].aliveCount))
          changedLoss = a.tick;
      }
      expect([changedLeg, changedMotion, changedLoss]).toEqual([leg, motion, loss]);
      if (key === 'thicket') expect([a.formations[2].aliveCount, b.formations[2].aliveCount]).toEqual([9, 8]);
    }
  });
  it('supports the desk link and undo without exporting model state', () => {
    const setup: Setup = { ...first, team: SELF_PLAY, rival: 'neural-v2', side: 0, start: 20 };
    expect(fromLink(new URL(url(setup), 'https://example.org').search)).toEqual(setup);
    const exercise = new Exercise(setup);
    const start = exercise.state(),
      next = exercise.issue(start.version, 100);
    const resumed = exercise.undo(next.version);
    expect(exercise.issue(resumed.version, 100).live).toEqual(next.live);
    expect(JSON.stringify(next)).not.toMatch(/"memory"|"logits"|"snapshot"|"rng"|"enemyUnits"/);
  });
});
