/** Offline end-to-end check of the actual, timed V3 menu entries. Launch the
 * ordinary validated setup, recover from its portable link plus a checkpoint,
 * and observe until the real outcome. No direct order or score writes. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { serializeScenario, validateScenario } from '@battlelab/scenario-schema';
import { catalog, loadGame } from '../../apps/web/src/battleSetup.js';
import { missionLink, pairedLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import { GENERAL_REVIEW_INTERVAL } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  isBoundedRecoverable,
  isRecoveringOrReforming,
} from '../../packages/simulation-core/src/v3/rally.js';

const base = 'https://example.test/';
const failures: string[] = [];
let played = 0,
  restored = 0,
  paired = 0;
for (const { id, section } of catalog) {
  if (section === 'Classic') continue;
  try {
    const game = validateScenario(loadGame(id)).value!;
    const m = game.mission!;
    const link = await missionLink(base, game);
    const round = validateScenario(await readLaunch(new URL(link))).value!;
    assert.equal(serializeScenario(round), serializeScenario(game), 'setup changed on reload');
    const pair = pairedLink(base, game);
    if (pair) {
      const other = (await readLaunch(new URL(pair.href)))!;
      assert.deepEqual(other.mission!.generals, m.generals);
      const back = pairedLink(base, other);
      assert.ok(back, 'missing return comparison');
      const returned = validateScenario(await readLaunch(new URL(back.href))).value!;
      assert.equal(serializeScenario(returned), serializeScenario(game), 'comparison changed the setup');
      paired++;
    }
    const w = new BattleSimulation(game, false);
    const state = w.mission!.current;
    assert.ok(state.rallyCounts && state.groups.every((g) => g.rally && g.field));
    let restoredWorld: BattleSimulation | undefined;
    let checkpointTick = -1,
      recovery = false,
      maximumRecoveryAge = 0;
    const orders = [0, 0];
    const limit = m.seconds * 20;
    while (w.winnerArmyId === -1 && w.tick < limit) {
      w.step();
      if (w.tick % 20 === 0) {
        for (const [i, g] of state.groups.entries()) {
          if (isRecoveringOrReforming(g)) {
            recovery = true;
            assert.ok(isBoundedRecoverable(g, w.tick), 'unbounded recovery at tick ' + w.tick);
            maximumRecoveryAge = Math.max(maximumRecoveryAge, w.tick - g.rally!.brokenAt);
          }
          const f = w.formations[i];
          assert.ok(
            Number.isFinite(f.centroidX + f.centroidZ + g.goalX + g.goalZ),
            'non-finite coordinates for ' + f.id,
          );
          assert.ok(f.aliveCount <= f.initialCount && f.aliveCount >= 0);
        }
        for (const [side, mem] of state.generalDecision?.sides.entries() ?? []) {
          if (mem.lastReviewTick !== w.tick) continue;
          assert.ok(Number.isFinite(mem.lastWorkUnits + mem.chosenScore + mem.runnerUpScore));
          for (const rec of mem.recipients) {
            if (!rec.accepted) continue;
            assert.equal(state.groups[rec.groupIndex].assignedAt, w.tick, 'order missing for ' + rec.groupId);
            orders[side]++;
          }
        }
      }

      // Prefer a recovery checkpoint. Otherwise use an early tick and cross
      // the next general review so a missing delayed report can't pass silently.
      if (restoredWorld) {
        restoredWorld.step();
        if (w.tick >= checkpointTick + GENERAL_REVIEW_INTERVAL + 1 || w.winnerArmyId !== -1) {
          assert.equal(w.getStateDigest(), restoredWorld.getStateDigest(), 'diverged after continue');
          assert.deepEqual(state.generalDecision, restoredWorld.mission!.current.generalDecision);
          restored++;
          restoredWorld = undefined;
        }
      } else if (
        checkpointTick < 0 &&
        (recovery || w.tick >= Math.min(1350, limit / 5) || w.winnerArmyId !== -1)
      ) {
        checkpointTick = w.tick;
        restoredWorld = new BattleSimulation(round, false);
        restoredWorld.restoreSnapshot(w.captureSnapshot());
        assert.equal(w.getStateDigest(), restoredWorld.getStateDigest(), 'checkpoint mismatch');
        if (w.winnerArmyId !== -1) restored++;
      }
    }
    assert.notEqual(w.winnerArmyId, -1, 'no result by deadline');
    const reviews = state.generalDecision!.sides;
    for (const side of reviews) {
      assert.equal(side.vision, 'fair-reports');
      assert.ok(side.reviewCount > 0);
      assert.equal(side.reviewCount, side.replanCount + side.stayedCount);
    }
    const { broke, returned } = state.rallyCounts;
    assert.ok(returned.every((n, i) => n <= broke[i]));
    console.log(
      JSON.stringify({
        id,
        seed: game.seed,
        people: w.agentCount,
        tick: w.tick,
        result: state.score.reason,
        winner: w.winnerArmyId,
        orders,
        checkpointTick,
        maximumRecoveryAge,
        broke,
        returned,
        digest: w.getStateDigest(),
      }),
    );
    played++;
  } catch (e) {
    failures.push(id);
    console.error(id, e instanceof Error ? e.message.slice(0, 450) : String(e));
  }
}
console.log(JSON.stringify({ played, paired, restored, failures }));
assert.deepEqual(failures, []);
assert.equal(played, restored);
