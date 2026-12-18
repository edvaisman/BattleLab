/** Compare the two serialized fields on the old saved exposure, then on two
 * complete Crossing battles. The saved-state comparison is an offline
 * intervention. User checkpoints always resume with their original rules. */
import { strict as assert } from 'node:assert';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, FIRST_FIELD, PROFILE_RULES, profileGame } from '@battlelab/scenario-schema';
import { SurfaceType } from '@battlelab/terrain';

const crossing = 'v3_mixed_crossing';
type Field = typeof FIRST_FIELD | typeof FIELD_RULES;
const fields: Field[] = [FIRST_FIELD, FIELD_RULES];

function runWorld(seed: number, rules: Field | typeof PROFILE_RULES) {
  const scenario = profileGame(crossing, seed)!;
  scenario.mission!.commandRules = rules;
  return new BattleSimulation(scenario, false);
}

function take(w: BattleSimulation, i: number) {
  const f = w.formations[i];
  const g = w.mission!.current.groups[i];
  const leg = g.field?.leg;
  return {
    tick: w.tick,
    alive: f.aliveCount,
    x: f.centroidX,
    z: f.centroidZ,
    surface: w.terrain.getSurfaceAt(f.centroidX, f.centroidZ),
    routing: f.isRouting,
    order: g.intent,
    action: g.reason,
    impact: g.field?.lastImpact,
    target: leg ? [leg.x, leg.z] : null,
    targetSurface: leg ? w.terrain.getSurfaceAt(leg.x, leg.z) : null,
  };
}

function fromExposure(seed: number, tick: number) {
  const base = runWorld(seed, PROFILE_RULES);
  while (base.tick < tick) base.step();
  const i = base.formations.findIndex((f) => f.id === 'side1_2');
  assert(i >= 0);
  const start = take(base, i);
  const cp = base.captureSnapshot();
  const common = digestState(cp);
  const runs = fields.map((rules) => {
    const w = runWorld(seed, rules);
    w.resumeMission(structuredClone(cp));
    assert.equal(digestState(w.captureSnapshot()), common);
    let unsafe = 0;
    let first: ReturnType<typeof take> | undefined;
    const outcomes = [];
    while (w.winnerArmyId < 0 && w.tick < tick + 960) {
      w.step();
      const g = w.mission!.current.groups[i];
      const leg = g.field!.leg;
      if (leg?.standUntil && leg.standUntil > w.tick && (leg.intent === 'guard' || leg.intent === 'join')) {
        first ??= take(w, i);
        const at = w.terrain.getSurfaceAt(leg.x, leg.z);
        if (at === SurfaceType.SHALLOW_WATER || at === SurfaceType.DEEP_WATER) unsafe++;
      }
      if ([240, 480, 960].includes(w.tick - tick)) {
        const row = take(w, i);
        outcomes.push({ seconds: (w.tick - tick) / 20, losses: start.alive - row.alive, ...row });
      }
    }
    assert.equal(outcomes.length, 3);
    return { rules, first, unsafe, outcomes };
  });
  return { seed, formation: base.formations[i].id, common, start, runs };
}

function complete(seed: number, rules: Field) {
  const w = runWorld(seed, rules);
  while (w.winnerArmyId < 0 && w.tick < w.scenario.mission!.seconds * 20) w.step();
  assert(w.winnerArmyId >= 0);
  const sides = [0, 1].map((side) =>
    w.formations.filter((f) => f.armyId === side).reduce((n, f) => n + f.aliveCount, 0),
  );
  return {
    seed,
    rules,
    winner: w.winnerArmyId,
    tick: w.tick,
    sides,
    alive: sides[0] + sides[1],
    routedOrLost: w.formations.filter((f) => !f.aliveCount || f.isRouting).length,
    digest: w.getStateDigest(),
  };
}

const exposure = [fromExposure(18110001, 1581), fromExposure(18110000, 1611)];
console.error(
  'from same positions',
  JSON.stringify(
    exposure.map(({ seed, runs }) => [
      seed,
      runs.map((r) => [
        r.first?.tick,
        r.first?.surface,
        r.first?.targetSurface,
        r.unsafe,
        r.outcomes.map((v) => v.losses),
      ]),
    ]),
  ),
);
const matches = [18110000, 18110001].flatMap((seed) => fields.map((field) => complete(seed, field)));
console.log(JSON.stringify({ exposure, matches }, null, 2));
