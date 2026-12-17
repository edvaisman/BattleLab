/** Inspect a refusal independently of its outcome. Only the diagnostic copy
 * can reconsider an exposed group in recovery. The real order is untouched. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { planCommand, scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Board } from '../../packages/simulation-core/src/v3/chain/types.js';
import { name, readTrace, schedule } from './league.js';
import { RecoveryLog } from './strain.js';
import { play } from './trace.js';

const [root, ...ids] = process.argv.slice(2);
assert(root);
for (const game of schedule('listing')) {
  if (
    ids.length
      ? !ids.includes(name(game))
      : !(game.seed === 18100000 && game.mission!.generals![0] === 'daring-v1') &&
        game.id !== 'v3_mixed_crossing'
  )
    continue;
  const path = readTrace(root, game);
  let world: BattleSimulation;
  const recovery = new RecoveryLog();
  const exposed: unknown[] = [];
  const waits = path.formations
    .filter((u) => u.idle >= 200)
    .map((u) => ({
      i: u.i,
      id: u.id,
      from: u.idleEnd - u.idle + 1,
      to: u.idleEnd,
      start: [0, 0],
      end: [0, 0],
      queued: 0,
      firstClear: 0,
      lastInFront: -1,
      nextMotion: 0,
      firstAction: u.firstAction,
      stuck: 0,
      episodes: [] as unknown[],
    }));
  function inspect(b: Board) {
    const { tick, side } = b.v;
    const state = world.mission!.current,
      prior = state.generalDecision!.sides[side].chain;
    const proposal = (input: Board, i: number) => {
      const { plan, chain } = planCommand(input, prior, scripted);
      const affected = plan.assignments.filter((a) => a.groupIndex === i || a.partner === i);
      return {
        goal: [chain.directive, chain.focus],
        affected,
        slot: chain.commanders.find((c) => c.members.includes(i))?.tactic,
      };
    };
    for (const u of b.units) {
      const i = u.index,
        g = state.groups[i];
      if (
        !u.shield ||
        g.intent !== 'recover' ||
        tick - g.since < 180 ||
        g.pressureUntil < tick ||
        !u.available ||
        u.heldBack
      )
        continue;
      const original = proposal(b, i);
      const copy = structuredClone(b);
      copy.units.find((c) => c.index === i)!.committed = false;
      const reconsider = proposal(copy, i);
      exposed.push({
        tick,
        side,
        i,
        id: u.id,
        since: g.since,
        people: u.people,
        stress: u.stress,
        energy: u.energy,
        protected: u.protected,
        committed: u.committed,
        messages: b.v.dispatches.filter((d) => d.source === i),
        original,
        reconsider,
      });
    }
  }
  const result = play(game, {
    before(w) {
      world = w;
    },
    onView: inspect,
    after(w) {
      recovery.step(w);
      for (const row of waits) {
        if (w.tick < row.from) continue;
        const u = w.formations[row.i],
          g = w.mission!.current.groups[row.i],
          j = g.preceding;
        const x = u.centroidX,
          z = u.centroidZ;
        if (w.tick === row.from) row.start = [x, z];
        if (w.tick <= row.to) {
          if (j >= 0) row.queued++;
          if (g.stuck) row.stuck++;
          row.end = [x, z];
        } else {
          if (!row.firstClear && j < 0) row.firstClear = w.tick;
          if (!row.nextMotion && Math.hypot(x - row.end[0], z - row.end[1]) >= 1) row.nextMotion = w.tick;
        }
        if (j !== row.lastInFront && (!row.firstClear || row.firstClear === w.tick)) {
          row.episodes.push({
            tick: w.tick,
            front: j < 0 ? null : w.formations[j].id,
            status: g.field!.movementReview?.status,
            phase: u.movement.phase,
          });
          row.lastInFront = j;
        }
      }
    },
  });
  assert.equal(result.summary.digest, path.summary.digest);
  const note = {
    field: game.mission!.commandRules,
    game: name(game),
    digest: result.summary.digest,
    waits,
    exposed,
    spans: recovery.complete(),
  };
  writeFileSync(join(root, name(game) + '.pressure.json'), JSON.stringify(note, null, 2) + '\n');
  console.log(note.game, note.digest, waits.length, exposed.length);
}
