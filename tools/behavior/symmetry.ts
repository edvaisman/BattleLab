import { getPresetById } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { cap, seedSet } from './release.js';
import { paired, tally } from './statistics.js';

export const symmetricSeries = 'fortress/v1/symmetry';
export const symmetryDesign = () =>
  seedSet(64, symmetricSeries).flatMap((seed) => [0, 1].map((first) => ({ seed, first })));

export function flat(sim: BattleSimulation) {
  const terrain = sim.terrain;
  if (terrain.enclosure || terrain.hasRiver || terrain.trees.length || terrain.fortifications.length)
    throw Error('Expected open terrain without trees');
  terrain.heights.fill(10);
  terrain.surfaces.fill(SurfaceType.GRASS);
  terrain.rocks.length = 0;
}
export function place(sim: BattleSimulation, i: number, x: number, z: number) {
  const k = i * 4;
  sim.kinematicsA[k] = sim.prevPose[k] = sim.steeringMeta[k] = x;
  sim.kinematicsA[k + 1] = sim.prevPose[k + 1] = sim.steeringMeta[k + 1] = z;
  sim.kinematicsB[k] = 10;
}

// Identical, antipodal starting slots. The first group's seeded condition
// values are copied to the second, so reordering changes no side's resources.
export function symmetric(seed: number, first: number) {
  if (first !== 0 && first !== 1) throw Error('Invalid side');
  const s = getPresetById('hilltop_siege')!;
  s.seed = seed;
  s.terrain = {
    ...s.terrain,
    preset: 'open_plains',
    forestDensity: 0,
    hillHeight: 0,
    fortificationStrength: 0,
    size: 'small',
  };
  s.formations = ([0, 1] as const).map((side) => ({
    id: 'test' + side,
    armyId: side,
    name: 'Mirror ' + side,
    count: 120,
    unitType: 'light_infantry',
    x: 0,
    z: side === 0 ? 40 : -40,
    stance: 'advance',
    shape: 'line',
    facing: side === 0 ? Math.PI : 0,
  }));
  if (first === 1) s.formations.reverse();
  const sim = new BattleSimulation(s, false);
  flat(sim);
  if (sim.formations[0].armyId !== first) throw Error('Changed order');
  for (const f of sim.formations) {
    const sign = f.armyId === 0 ? -1 : 1;
    if (f.anchorX !== 0 || f.anchorZ !== -40 * sign) throw Error('Unexpected deployment');
    for (let j = 0; j < 120; j++) {
      const i = f.startAgentIdx + j;
      place(sim, i, f.slotLocalX[j] * sign, f.anchorZ + f.slotLocalZ[j] * sign);
      for (const buffer of [sim.hp, sim.maxHp, sim.stamina, sim.attackCooldown]) buffer[i] = buffer[j];
    }
  }
  sim.grid.rebuild(sim.kinematicsA, sim.identityPacked, sim.agentCount);
  return sim;
}
export function runSymmetric({ seed, first }: { seed: number; first: number }) {
  const sim = symmetric(seed, first);
  while (sim.tick < cap && sim.winnerArmyId === -1) {
    sim.step(undefined, false);
    if (sim.recentEvents.length) sim.consumeEvents();
  }
  return {
    seed,
    first,
    winner: sim.winnerArmyId,
    ticks: sim.tick,
    digest: sim.getStateDigest(),
    sides: sim.getArmySummaries().map((s) => [s.fighting, s.routing, s.withdrawn, s.casualties]),
  };
}
export type OrderResult = ReturnType<typeof runSymmetric>;

export function orderReport(rows: OrderResult[]) {
  const list = symmetryDesign();
  if (
    list.length !== rows.length ||
    list.some(
      ({ seed, first }, i) =>
        rows[i].seed !== seed ||
        rows[i].first !== first ||
        !/^[a-f0-9]{16}$/.test(rows[i].digest) ||
        rows[i].sides.some((t) => t.reduce((s, n) => s + n) !== 120),
    )
  )
    throw Error('Wrong order design');
  const a = rows.filter((r) => r.first === 0),
    b = rows.filter((r) => r.first === 1);
  return {
    zeroFirst: tally(a),
    oneFirst: tally(b),
    oneFirstVsZeroFirst: paired(b, a),
    firstWins: rows.filter((r) => r.first === r.winner).length,
    sameSide: a.filter((r, i) => r.winner === b[i].winner).length,
    pairs: a.length,
  };
}
