// Research probe for the unchanged BattleLab V2.1 projectile integrator.
// Run inside a BattleLab checkout with: node --import tsx PATH_TO_THIS_FILE CHECKOUT_PATH
// Uses synthetic trajectories, not calibrated weapon specifications.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

const checkout = resolve(process.argv[2] || '.');
const core = await import(pathToFileURL(resolve(checkout, 'packages/simulation-core/src/index.ts')).href);
const schema = await import(pathToFileURL(resolve(checkout, 'packages/scenario-schema/src/index.ts')).href);
const { BattleSimulation } = core;
const { getDefaultScenario } = schema;

function runCase(name, speed, dt, targetX, initialVy = 0) {
  const scenario = getDefaultScenario();
  scenario.seed = 421;
  scenario.terrain = { preset: 'open_plains', size: 'small', seed: 42, hillHeight: 0, forestDensity: 0, riverWidth: 0, fortificationStrength: 0 };
  scenario.formations = [0, 1].map(armyId => ({ id: `f${armyId}`, name: `Side ${armyId}`, armyId, unitType: 'light_infantry', count: 1, x: armyId ? targetX : -40, z: armyId ? 0 : -40, facing: 0, shape: 'loose', stance: 'hold' }));
  const sim = new BattleSimulation(scenario, false);
  // Freeze the two actors; exercise only the real projectile stage.
  sim.kinematicsA[0] = -40;
  sim.kinematicsA[1] = -40;
  sim.kinematicsA[4] = targetX;
  sim.kinematicsA[5] = 0;
  sim.kinematicsB[4] = sim.terrain.getHeight(targetX, 0);
  sim.grid.rebuild(sim.kinematicsA, sim.identityPacked, sim.agentCount);
  const y0 = sim.terrain.getHeight(targetX, 0) + 1.3;
  const hpBefore = sim.hp[1];
  // TypeScript private methods are accessible in this diagnostic harness.
  // ARROW=0 is the existing nonsplash kind; no firearm kind exists yet.
  sim.spawnProjectile(0, y0, 0, speed, initialVy, 0, 2, 10, 0, 0, 0, 0, 0, 0);
  sim.updateProjectiles(dt);
  const endpoint = { x: speed * dt, y: y0 + (initialVy - 9.81 * dt) * dt, z: 0 };
  return { name, syntheticSpeedMps: speed, dt, targetX, initialVy, endpoint, hpBefore, hpAfter: sim.hp[1], damaged: sim.hp[1] < hpBefore, projectileRemaining: sim.projCount };
}

const cases = [
  runCase('endpoint_positive_control', 200, 0.05, 10),
  runCase('cross_target_in_one_tick', 800, 0.05, 10),
  runCase('shorter_tick_same_speed_positive_control', 800, 0.0125, 10),
  runCase('fast_endpoint_positive_control', 800, 0.05, 40),
  runCase('low_rising_endpoint', 200, 0.05, 10, 1),
];
const results = {
  sourceCommit: 'e3e0a6b463c5fd8f059292938c0b971243c4cdd8',
  purpose: 'Verify projectile-stage limitations before introducing direct-fire weapons; not a battle outcome or accuracy benchmark.',
  sourceUnmodified: true,
  cases,
  observed: {
    positiveControlsDamage: cases[0].damaged && cases[2].damaged && cases[3].damaged,
    crossedTargetWithoutDamage: !cases[1].damaged,
    risingEndpointWithoutDamage: !cases[4].damaged,
  },
};
if (process.env.BATTLELAB_PROBE_RESULT) writeFileSync(process.env.BATTLELAB_PROBE_RESULT, JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
if (!Object.values(results.observed).every(Boolean)) process.exitCode = 1;
