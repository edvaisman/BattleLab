/** Replay the same three choices and count both possible responders in
 * every arm. Read the final tick only to choose a shared reporting horizon.
 * No policy or order input gets the other games' results. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { profileGame, type RecordedDirective, type ProfileMode } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

type Game = {
  seed: number;
  seat: 0 | 1;
  opponent: ProfileMode;
  root: string;
  tick: number;
  digest: string;
  arm: string;
  army: number;
  relief: number;
  main: number;
  tape: RecordedDirective[];
  events: { at: number }[];
};
const read = (key: string): Game[] =>
  gunzipSync(readFileSync('benchmarks/v3/neon/' + key + '.jsonl.gz'))
    .toString()
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
const games = read('standing-runs').slice(56);
const mounted = read('mounted-help');
assert.equal(mounted.length, 16);
for (const r of mounted) {
  const { seed, seat } = r;
  const runs = [...games.filter((g) => g.seed === seed && g.seat === seat && g.arm !== 'early'), r];
  assert.deepEqual(
    runs.map((g) => g.arm),
    ['delegate', 'standing', 'cavalry'],
  );
  const common = Math.min(...runs.map((g) => g.tick));
  const signal = r.events[1].at;
  const game = profileGame('v4_supply_lines', seed)!;
  game.mission!.generals = seat === 0 ? ['balanced-v1', r.opponent] : [r.opponent, 'balanced-v1'];
  const initial = new BattleSimulation(structuredClone(game), false);
  while (initial.tick < 520) initial.step();
  const snap = initial.captureSnapshot();
  const root = initial.getStateDigest();
  for (const run of runs) {
    const w = new BattleSimulation(structuredClone(game), false);
    w.resumeMission(structuredClone(snap));
    assert.equal(w.getStateDigest(), root);
    assert.equal(run.root, root);
    const adapter = new MatchContinuityAdapter();
    adapter.setUiState({ controlledSide: seat });
    if (run.arm !== 'delegate') {
      const id = 'side' + seat + (run.arm === 'standing' ? '_9' : '_10');
      assert.ok(adapter.issueOrder(w, id, 'reinforce-center').ok);
    }
    assert.deepEqual(w.mission!.spec.orders, run.tape);
    const own = w.formations.filter((f) => f.armyId === seat);
    const group = (n: number) => own.find((f) => f.id === 'side' + seat + '_' + n)!;
    function count() {
      return {
        tick: w.tick,
        spears: group(9).aliveCount,
        riders: group(10).aliveCount,
        center: group(2).aliveCount,
        army: own.reduce((sum, f) => sum + f.aliveCount, 0),
      };
    }
    function play(to: number) {
      while (w.tick < to && w.winnerArmyId < 0) w.step();
      assert.equal(w.tick, to);
      return count();
    }
    const call = play(signal),
      matched = play(common),
      finish = play(run.tick);
    assert.equal(finish.army, run.army);
    assert.equal(finish.center, run.main);
    assert.equal(run.arm === 'cavalry' ? finish.riders : finish.spears, run.relief);
    assert.equal(w.getStateDigest(), run.digest);
    console.log(
      JSON.stringify({ seed, seat, arm: run.arm, root, call, matched, finish, digest: run.digest }),
    );
  }
}
