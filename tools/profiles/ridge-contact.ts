/** Reproduce Gemini's Ridge diagnosis on the playable fields. Reading both
 * armies is strictly for measurement. These counts never feed a decision. */
import assert from 'node:assert/strict';
import { FIELD_RULES } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { name, schedule } from './league.js';

const game = '18100000_daring-v1_disciplined-v1';
const authored = schedule('league').find((s) => name(s) === game);
assert(authored);
function sample(w: BattleSimulation) {
  const spears = w.formations.find((f) => f.id === 'side0_9')!;
  const archers = w.formations.find((f) => f.id === 'side1_5')!;
  const distance = Math.hypot(spears.centroidX - archers.centroidX, spears.centroidZ - archers.centroidZ);
  return {
    tick: w.tick,
    alive: [0, 1].map((id) => w.formations.reduce((n, f) => n + (f.armyId === id ? f.aliveCount : 0), 0)),
    controlTicks: [...w.mission!.current.score.controlTicks!],
    reserveSpearKills: spears.kills,
    opposingArchers: archers.aliveCount,
    distance: Math.round(distance * 10) / 10,
  };
}
const times = [1500, 1800, 2400, 3900, 4800, 5200, 5409];
const trials = (['profiles-v4', FIELD_RULES] as const).map((field) => {
  const cfg = structuredClone(authored);
  cfg.mission!.commandRules = field;
  const w = new BattleSimulation(cfg, false);
  const samples = [];
  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    w.step();
    if (times.includes(w.tick)) samples.push(sample(w));
  }
  assert(w.winnerArmyId >= 0);
  assert.deepEqual(
    samples.map((s) => s.tick),
    times,
  );
  return { field, samples, winner: w.winnerArmyId, final: sample(w), digest: w.getStateDigest() };
});
console.log(JSON.stringify({ game, trials }, null, 2));
