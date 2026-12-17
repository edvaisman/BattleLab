/** Offline demonstrations. Collect the legal inputs and the scripted
 * decision before independently perturbing a subset of executed actions. */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { BattleSimulation, SeededRng } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import type { Observation } from '../../packages/simulation-core/src/v3/neural/network.js';

type Demo = { obs: Observation; tick: number; target: number; action: number; name: string };
function play(id: string, seed: number, noise: number) {
  const g = loadGame(id)!;
  g.seed = seed;
  g.mission!.generals = ['command-rules', 'command-rules'];
  const seats = [0, 1].map(() => new Map<number, { rng: SeededRng; rows: Demo[] }>());
  const teacher: Council = {
    fingerprint: 'teacher',
    pick(b, k, duty, units, options, h) {
      const normal = scripted.pick(b, k, duty, units, options, h);
      const { side, tick } = b.v;
      let stream = seats[side].get(k);
      if (!stream) {
        stream = { rng: new SeededRng('teacher/' + seed + '/' + side + '/' + k), rows: [] };
        seats[side].set(k, stream);
      }
      const target = normal.index,
        obs = observe(b, k, duty, units, options);
      // No random sample is labelled as the teacher's preference.
      const action = stream.rng.next() < noise ? stream.rng.int(0, options.length) : target;
      stream.rows.push({ tick, obs, target, action, name: options[target].id });
      return { ...normal, index: action };
    },
  };
  const w = new BattleSimulation(g, false, undefined, undefined, teacher);
  while (w.winnerArmyId < 0 && w.tick < g.mission!.seconds * 20) w.step();
  assert(w.winnerArmyId >= 0 && w.mission!.current.score.reason);
  const general: Demo[][] = [],
    commander: Demo[][] = [];
  for (const streams of seats)
    for (const [slot, { rows }] of streams) (slot < 0 ? general : commander).push(rows);
  return { id, seed, noise, general, commander, tick: w.tick, winner: w.winnerArmyId };
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, seed, noise } = JSON.parse(line);
  assert(Number.isSafeInteger(seed) && seed >= 6000000 && seed < 7000000 && noise >= 0 && noise <= 1);
  console.log(JSON.stringify(play(id, seed, noise)));
}
