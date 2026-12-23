/** Frozen before the repeat panel. Carry the same replayable instruction,
 * team assignment, side-relative formation and review to unseen starts.
 * Count the cases where no change was possible too. No call is retried. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, profileGame, type ArmyId } from '@battlelab/scenario-schema';
import { fieldGames, type FieldGameId } from '../../apps/web/src/livemap/fieldGames.js';

const state = (w: BattleSimulation) => w.mission!.current;
function play(key: FieldGameId, seed: number, seat: ArmyId, trace = false) {
  const r = fieldGames[key];
  const group = r.group.replace('side0_', 'side' + seat + '_');
  const game = profileGame(r.id, seed)!;
  game.mission!.commandRules = FIELD_RULES;
  game.mission!.generals = seat ? [r.teams[1], r.teams[0]] : [...r.teams];
  const a = new BattleSimulation(structuredClone(game), false),
    b = new BattleSimulation(structuredClone(game), false);
  const unit = a.formations.findIndex((f) => f.id === group);
  assert(unit >= 0 && a.formations[unit].armyId === seat);
  while (a.winnerArmyId < 0 && a.tick < r.review - 1) a.step();
  assert(a.winnerArmyId < 0);
  const root = a.captureSnapshot();
  b.resumeMission(structuredClone(root));
  assert.equal(a.getStateDigest(), b.getStateDigest());
  const eligible = b.mission!.queue(b, unit, r.request);
  const squad = {
    key,
    seed,
    seat,
    group,
    review: r.review,
    order: r.request,
    prefix: digestState(root),
    eligible,
  };
  const outcomes = [a, b].map((w) => {
    const h = () => state(w).generalDecision!.sides[seat];
    const s = state(w).score;
    const reviews: unknown[] = [];
    const changes: unknown[] = [];
    let roles = '',
      claims = '';
    let choice = '';
    while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
      w.step();
      if (w.tick === r.review) {
        assert(h().vision === 'fair-reports' && !h().neuralFallback);
        choice = h().chain!.commanders.find((c) => c.members.includes(unit))?.tactic ?? 'unavailable';
      }
      if (!trace) continue;
      const z = s.zones.map((q) => q.leader);
      const mark = [s.supply?.phase, ...z].join('/');
      if (mark !== claims || w.winnerArmyId >= 0) {
        claims = mark;
        changes.push({
          t: w.tick,
          held: z,
          rate: s.supply?.rate.slice(),
          points: controlPoints(s.controlTicks!),
          present: s.present.slice(),
          guard: w.formations[unit].aliveCount,
        });
      }
      if (w.tick % 100 !== 20) continue;
      const c = h().chain!;
      const assignment = h()
        .recipients.filter((q) => q.accepted)
        .map((q) => {
          const g = state(w).groups[q.groupIndex];
          return [q.groupId, q.post, g.field!.order.method, Math.round(g.goalX), Math.round(g.goalZ)];
        });
      const details = [c.directive, c.focus, c.commanders.map((k) => k.tactic)];
      const now = JSON.stringify(details);
      if (roles !== now || assignment.length) {
        roles = now;
        const report = c.report;
        if (report) assert(report.observed <= report.arrives && report.arrives <= w.tick);
        reviews.push({
          t: w.tick,
          details,
          assignment,
          report: report && [report.source, report.cause, report.observed, report.arrives, report.post],
        });
      }
    }
    assert(w.winnerArmyId >= 0 && s.reason);
    return {
      choice,
      digest: w.getStateDigest(),
      points: controlPoints(s.controlTicks!),
      reason: s.reason,
      winner: w.winnerArmyId,
      tick: w.tick,
      remaining: s.present.slice(),
      ...(trace && { changes, reviews }),
    };
  });
  const receipt = state(b).fieldOrders?.[0];
  assert.equal(eligible, !!receipt);
  const changed = outcomes[0].choice !== outcomes[1].choice;
  if (changed) assert(receipt?.status === 'accepted');
  if (!changed) {
    const physical = (w: BattleSimulation) => {
      const snap = w.captureSnapshot();
      // Remove only the dated command, its delivery count and human-readable event history.
      const mission = snap.mission!;
      mission.entries = [];
      mission.delivered = 0;
      delete mission.fieldOrders;
      return digestState([w.formations, w.maxHp, snap]);
    };
    assert.equal(physical(a), physical(b));
  }
  return { ...squad, receipt, changed, outcomes };
}
const keys: FieldGameId[] = ['edge', 'link', 'wing'];
if (process.argv[2] === 'trace')
  for (const key of keys) console.log(JSON.stringify(play(key, fieldGames[key].seed, 0, true)));
else {
  const offset = Number(process.argv[2] ?? 0),
    stride = Number(process.argv[3] ?? 1);
  assert(Number.isSafeInteger(offset) && offset >= 0 && Number.isSafeInteger(stride) && stride > offset);
  for (let i = offset; i < 48; i += stride) {
    const key = keys[Math.floor(i / 2) % 3],
      seed = 68900000 + Math.floor(i / 2);
    console.log(JSON.stringify({ i, ...play(key, seed, (i % 2) as ArmyId) }));
  }
}
