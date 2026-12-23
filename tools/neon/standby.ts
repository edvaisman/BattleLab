/** Verify an actual one-order replay against an earlier two-stage human procedure,
 * then play a new schedule without consulting the archive or dropping failed calls. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const foes = ['daring-v1', 'disciplined-v1', 'maneuvering-v1', 'economical-v1'] as const;
const revisit = process.argv.includes('--verify');
const cavalry = process.argv.includes('--cavalry');
assert(!(cavalry && revisit), 'Choose one schedule');
const archive = revisit
  ? gunzipSync(readFileSync('benchmarks/v3/neon/reinforcement-runs.jsonl.gz'))
      .toString()
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((r) => r.arm === 'onLoss')
  : [];
if (revisit) assert.equal(archive.length, 28);
const at = 520;
function physical(w: BattleSimulation) {
  const snapshot = w.captureSnapshot();
  // The two tapes have different times of delivery. Neither the actors, their
  // private memory, the weapons, the map, nor the random generator may differ.
  delete snapshot.mission!.reinforcements;
  snapshot.mission!.delivered = 0;
  return digestState({ snapshot, formations: w.formations, maxHp: w.maxHp });
}
for (let i = 0; i < (revisit ? 14 : 8); i++)
  for (const seat of [0, 1] as const) {
    const seed = revisit ? (i < 6 ? 68930000 + i : 68940000 + i - 6) : 68970000 + i;
    const opponent =
      foes[revisit ? (i < 6 ? Math.floor(i / 3) : Math.floor((i - 6) / 2)) : Math.floor(i / 2)];
    const old = archive.find((x) => x.seat === seat && x.seed === seed);
    const game = profileGame('v4_supply_lines', seed)!;
    game.mission!.generals = seat === 0 ? ['balanced-v1', opponent] : [opponent, 'balanced-v1'];
    const start = () => new BattleSimulation(structuredClone(game), false);
    const initial = start();
    while (initial.tick < at) initial.step();
    const root = initial.getStateDigest(),
      snap = initial.captureSnapshot();
    if (revisit) {
      assert.equal(old.opponent, opponent);
      assert.equal(root, old.root);
    }
    // Reuse the 16 previous assignments, changing the recipient only.
    const arms = cavalry
      ? (['standing'] as const)
      : revisit
        ? (['manual', 'standing'] as const)
        : (['delegate', 'early', 'standing'] as const);
    let before: string | undefined, after: string | undefined;
    for (const arm of arms) {
      const w = start();
      w.resumeMission(structuredClone(snap));
      assert.equal(w.getStateDigest(), root);
      const group = 'side' + seat + (cavalry ? '_10' : '_9'),
        relief = w.formations.find((f) => f.id === group)!,
        main = w.formations.find((f) => f.id === 'side' + seat + '_2')!;
      const input = new MatchContinuityAdapter();
      input.setUiState({ controlledSide: seat });
      const initialPost = w.mission!.current.groups[relief.index].post;
      function issue(condition: boolean) {
        const outcome = input.issueOrder(w, group, condition ? 'reinforce-center' : 'supply-center');
        assert.ok(outcome.ok, outcome.error);
        assert.equal(outcome.value!.tick, w.tick + 1);
      }
      if (arm === 'standing' || arm === 'early') issue(arm === 'standing');
      const control = [0, 0, 0, 0, 0];
      const events = [];
      let prefix: string | undefined;
      let from: number | undefined;
      let elapsed = 0;
      while (w.tick < game.mission!.seconds * 20 && w.winnerArmyId < 0) {
        const previous = w.mission!.current.groups[relief.index].post;
        w.step();
        const s = w.mission!.current;
        s.score.zones.forEach((z, k) => {
          if (z.leader === seat) control[k]++;
        });
        const r = s.reinforcements?.at(-1);
        if (r && r.at === w.tick) {
          events.push(structuredClone(r));
          if (r.status === 'sent') from = previous;
        }
        if (s.groups[relief.index].lock) elapsed++;
        if (revisit && w.tick === old.atLoss) {
          prefix = physical(w);
          if (arm === 'manual') {
            before = prefix;
            issue(false);
          } else {
            assert.equal(elapsed, 0);
            assert.equal(r?.status, 'called');
            assert.equal(r?.signal?.unit, main.index);
            assert.equal(before, prefix);
          }
        }
      }
      const s = w.mission!.current,
        score = s.score;
      assert.ok(w.winnerArmyId >= 0 && score.reason);
      const result = {
        tick: w.tick,
        winner: w.winnerArmyId,
        reason: score.reason,
        points: controlPoints(score.controlTicks!),
        main: main.aliveCount,
        relief: relief.aliveCount,
        army: w.formations.filter((f) => f.armyId === seat).reduce((n, f) => n + f.aliveCount, 0),
        control,
      };
      const digest = w.getStateDigest(),
        final = physical(w);
      if (revisit) {
        for (const [key, value] of Object.entries(result)) assert.deepEqual(value, old[key], key);
        if (arm === 'manual') {
          assert.equal(digest, old.digest);
          after = final;
        } else {
          assert.equal(after, final);
          assert.deepEqual(
            events.map((e) => [e.status, e.at]),
            [
              ['waiting', 521],
              ['called', old.atLoss],
              ['sent', old.atLoss + 1],
              ['arrived', old.firstHalf],
            ],
          );
        }
      }
      console.log(
        JSON.stringify({
          seed,
          seat,
          opponent,
          arm: cavalry ? 'cavalry' : arm,
          root,
          initialPost,
          from,
          tape: w.mission!.spec.orders,
          events,
          elapsed,
          prefix,
          final,
          ...result,
          digest,
        }),
      );
    }
  }
