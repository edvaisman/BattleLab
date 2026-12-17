/** A matched diagnostic. No changes to the ordinary controller or formation. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { profileGame } from '@battlelab/scenario-schema';

const setup = profileGame('v3_contested_ridge', 18100000)!;
setup.mission!.commandRules = 'profiles-v4';
const base = new BattleSimulation(structuredClone(setup), false);
const i = base.formations.findIndex((f) => f.id === 'side0_2');
assert(i >= 0);
while (base.tick < 1211) base.step();
const saved = base.captureSnapshot();
const unit = base.formations[i];
const start = base.mission!.current.groups[i];
assert(start.intent === 'recover' && start.since === 1092);
const run = (field: 'profiles-v4' | 'profiles-v5') => {
  const game = structuredClone(setup);
  game.mission!.commandRules = field;
  const world = new BattleSimulation(game, false);
  world.resumeMission(structuredClone(saved));
  if (field === setup.mission!.commandRules) assert.equal(world.getStateDigest(), base.getStateDigest());
  const f = world.formations[i],
    g = world.mission!.current.groups[i];
  assert.deepEqual(g, start);
  const changes: unknown[] = [];
  while (world.tick < 1451) {
    const intent = g.intent;
    world.step();
    if (g.intent !== intent) changes.push([world.tick, g.intent, g.reason]);
  }
  return {
    field,
    changes,
    unit: f.id,
    losses: unit.aliveCount - f.aliveCount,
    kills: f.kills - unit.kills,
    blocks: g.stats.blocks - start.stats.blocks,
    taken: g.field!.stats.taken - start.field!.stats.taken,
    dealt: g.field!.stats.damage - start.field!.stats.damage,
    distance: Math.hypot(unit.centroidX - f.centroidX, unit.centroidZ - f.centroidZ),
    digest: world.getStateDigest(),
  };
};
console.log(JSON.stringify({ start: base.tick, before: run('profiles-v4'), response: run('profiles-v5') }));
