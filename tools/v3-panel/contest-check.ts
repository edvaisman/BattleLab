/** Paired observation of real menu games. Controls remove general dispatch
 * only. A destination, walking or winning alone never counts as delivery. */
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { validateScenario, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, lead, zoneQuorum } from '@battlelab/simulation-core';
import { createGeneralDecisionState } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { loadGame, sideCount } from '../../apps/web/src/battleSetup.js';
import { readLaunch } from '../../apps/web/src/missionLinks.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seeds: { type: 'string', default: '1' },
    offset: { type: 'string', default: '0' },
    reference: { type: 'boolean' },
    streak: { type: 'boolean' },
    reorder: { type: 'boolean' },
    trace: { type: 'boolean' },
  },
});
const seeds = Number(values.seeds);
const offset = Number(values.offset);
assert.ok(Number.isSafeInteger(seeds) && seeds > 0, 'Specify a positive seed count');
assert.ok(Number.isSafeInteger(offset) && offset >= 0, 'Specify a non-negative seed offset');
assert.ok(
  !values.reference || !values.streak,
  'Choose either the original board or a matched continuous clock',
);
assert.ok(!values.reference || !values.reorder, 'The original schedule is order-sensitive by design');

type Order = {
  tick: number;
  id: string;
  side: ArmyId;
  post: number;
  continued: boolean;
  arrived: boolean;
  scoring: boolean;
  pivotal: boolean;
  presenceTicks: number;
  scoredTicks: number;
  pivotalTicks: number;
};
async function play(id: string, offset: number, mode: 'fair' | 'full-board' | 'off', reorder: boolean) {
  const menu = loadGame(id);
  assert.ok(menu?.mission?.scoring === 'cumulative', 'Expected a points game, got ' + id);
  const original =
    values.reference || values.streak
      ? await readLaunch(
          new URL(
            'https://example.test/?mission=' +
              id.replace(/^v3_/, '') +
              '&engine=command&generals=fair.fair&layout=spaced',
          ),
        )
      : undefined;
  const game = values.reference ? original : menu;
  assert.ok(game?.mission);
  if (values.streak) {
    game.mission.scoring = 'continuous';
    game.mission.sustain = original!.mission!.sustain;
  }
  game.seed += offset;
  const general = mode === 'off' ? 'fair' : mode;
  game.mission.generals = [general, general];
  if (reorder) game.formations.sort((a, b) => b.armyId - a.armyId);
  const setup = validateScenario(game).value!;
  const w = new BattleSimulation(setup, false);
  const state = w.mission!.current,
    score = state.score;
  if (mode === 'off') {
    state.generalDecision = createGeneralDecisionState(setup.mission);
    state.generalDecision.dispatchEnabled = false;
  }

  const jobs: Order[] = [];
  const pending = new Map<number, Order>();
  let sharedTicks = 0,
    lastShared = -1,
    changes = 0,
    lastLead = 0;
  const earnedAfterMinute = [0, 0];
  const first = [-1, -1],
    firstPoint = [-1, -1];
  const best = [0, 0];
  const points = score.controlTicks;
  while (w.winnerArmyId === -1 && w.tick < game.mission.seconds * 20) {
    w.step();
    const t = w.tick;
    for (const side of [0, 1] as const) {
      if (score.inside[side] && first[side] < 0) first[side] = t;
      if (points) {
        if (points[side] >= 20 && firstPoint[side] < 0) firstPoint[side] = t;
        if (t > 1200) earnedAfterMinute[side] += score.claims[side];
        best[side] = Math.max(best[side], Math.floor(points[side] / 20) - Math.floor(points[1 - side] / 20));
      }
      const mem = state.generalDecision?.sides[side];
      if (mem?.lastReviewTick !== t) continue;
      for (const r of mem.recipients) {
        if (!r.accepted || (r.task !== 'secure' && r.task !== 'relieve')) continue;
        const g = state.groups[r.groupIndex];
        const job: Order = {
          tick: t,
          id: r.groupId,
          side,
          post: r.post,
          continued: g.field!.inside > 0,
          arrived: false,
          scoring: false,
          pivotal: false,
          presenceTicks: 0,
          scoredTicks: 0,
          pivotalTicks: 0,
        };
        pending.set(r.groupIndex, job);
        jobs.push(job);
      }
    }
    if (score.zones.some((z) => z.inside[0] > 0 && z.inside[1] > 0)) {
      sharedTicks++;
      lastShared = t;
    }
    if (points) {
      const ahead = Math.sign(Math.floor(points[0] / 20) - Math.floor(points[1] / 20));
      if (ahead && lastLead && ahead !== lastLead) changes++;
      if (ahead) lastLead = ahead;
    }

    for (const [i, job] of pending) {
      const g = state.groups[i],
        f = w.formations[i],
        side = job.side;
      if (
        f.isRouting ||
        !f.aliveCount ||
        g.post !== job.post ||
        g.assignedAt !== job.tick ||
        g.lock ||
        (g.rally && g.rally.phase !== 'none')
      ) {
        pending.delete(i);
        continue;
      }
      if (t === job.tick) continue;
      // Require a sustained contribution from at least a fifth of the group
      // or the whole local quorum if smaller. Count only active occupants.
      const n = g.field!.inside,
        zone = score.zones[job.post],
        need = !points && game.mission.kind === 'plazas' ? 1 : zoneQuorum(score);
      const present = n >= Math.min(need, Math.ceil(f.initialCount / 5));
      const scoring = present && zone.leader === side;
      const rest = zone.inside[side] - n;
      // An occupancy test on the same tick, not a causal estimate of wins.
      const pivotal = scoring && (rest < need || lead(rest, zone.inside[1 - side]) !== 0);
      job.presenceTicks = present ? job.presenceTicks + 1 : 0;
      job.scoredTicks = scoring ? job.scoredTicks + 1 : 0;
      job.pivotalTicks = pivotal ? job.pivotalTicks + 1 : 0;
      job.arrived ||= job.presenceTicks >= 20;
      job.scoring ||= job.scoredTicks >= 20;
      job.pivotal ||= job.pivotalTicks >= 20;
    }
  }
  assert.ok(w.winnerArmyId !== -1 && score.reason, 'No result at deadline');
  if (score.reason === 'control-target')
    assert.ok(w.tick * score.zones.length >= game.mission.sustain * 20, 'Impossible early result');
  const fresh = jobs.filter((j) => !j.continued);
  const result = {
    id,
    seed: game.seed,
    mode,
    people: [sideCount(game, 0), sideCount(game, 1)],
    first,
    sharedTicks,
    lastShared,
    clock: values.reference ? 'reference' : values.streak ? 'matched-streak' : 'points',
    ...(points && { firstPoint, peakLead: best, changes, earnedAfterMinute, points: controlPoints(points) }),
    tick: w.tick,
    result: score.reason,
    winner: w.winnerArmyId,
    newOrders: fresh.length,
    alreadyInside: jobs.length - fresh.length,
    arrived: fresh.filter((j) => j.arrived).length,
    scoring: fresh.filter((j) => j.scoring).length,
    pivotal: fresh.filter((j) => j.pivotal).length,
    ...(values.trace && { jobs }),
  };
  return { result, digest: w.getStateDigest() };
}
for (const id of positionals.length ? positionals : ['v3_district']) {
  for (let seed = offset; seed < offset + seeds; seed++) {
    for (const mode of ['fair', 'full-board', 'off'] as const) {
      const { result, digest } = await play(id, seed, mode, false);
      if (values.reorder) {
        const other = await play(id, seed, mode, true);
        // The digest includes the saved member indices. Compare observable
        // outcomes and the order histories by stable name instead.
        assert.deepEqual(
          other.result,
          result,
          'Team order changed the result of ' + id + ' ' + mode + ' seed ' + result.seed,
        );
      }
      console.log(JSON.stringify({ ...result, checkedOrder: !!values.reorder, digest }));
    }
  }
}
