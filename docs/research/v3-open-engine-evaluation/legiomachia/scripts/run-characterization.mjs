// Characterization of suspected defects and numerical limits, not acceptance tests.
// Uses upstream functions and genuine Agent objects; experiments are explicitly marked.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { World, isActive } from '../source/src/sim/world.js';
import { Projectiles } from '../source/src/sim/projectiles.js';
import { buildStage } from '../source/src/sim/stage.js';
import { Nav } from '../source/src/sim/nav.js';
import { Command } from '../source/src/sim/command.js';
import { updateRegiment } from '../source/src/sim/ai/regiment.js';
import { Builder } from '../source/src/scenario/scenario-builder.js';
import { setStage } from '../source/src/terrain.js';
import { setSeed } from '../source/src/util.js';
import { P_BULLET } from '../source/src/sim/defs.js';
import { applyEraTables, composeEra, ERAS } from '../source/src/eras/index.js';
import { SH_NONE } from '../source/src/anim/human.js';
import { PIN, DT } from './behavior-harness.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(resolve(root, 'results', 'characterization'), { recursive: true });
applyEraTables();

function fixture(type = 'gr_phalanx', enemy = 'sword', count = 1) {
  const stage = buildStage('field', 1);
  setStage(stage);
  const w = new World(stage, new Nav(stage));
  w.proj = new Projectiles(); composeEra(w, ERAS.rome, ERAS.rome); setSeed(7);
  const b = new Builder(w, 1, stage.S);
  const subject = b.reg(0, type, count, 1, 0, -40, 'Subject', { facing: 0 });
  const opposing = b.reg(1, enemy, 4, 1, 0, 10, 'Opposing', { facing: Math.PI });
  const command = new Command(w); command.setup();
  return { w, subject, opposing, command };
}

const phalanx = [];
for (const experimentalHeadingAlias of [false, true]) for (const [direction, dx, dz] of [['front', 0, -1], ['side', -1, 0], ['rear', 0, 1]]) {
  const { w, subject } = fixture();
  const a = subject.agents[0]; a.heading = 0; a.hp = a.maxHp = 1000;
  const upstreamFaceDefined = a.face !== undefined;
  if (experimentalHeadingAlias) Object.defineProperty(a, 'face', { get() { return this.heading; } });
  w.damageInf(a, 100, dx, dz, 0, null, 0);
  phalanx.push({ direction, experimentalHeadingAlias, upstreamFaceDefined,
    heading: a.heading, inputDamage: 100, actualDamage: 1000 - a.hp });
}
assert.deepEqual(phalanx.filter(x => !x.experimentalHeadingAlias).map(x => x.actualDamage), [100, 100, 100]);
assert.deepEqual(phalanx.filter(x => x.experimentalHeadingAlias).map(x => x.actualDamage), [60, 115, 135]);

const feignedRetreat = [];
for (const enemy of ['sword', 'archer']) for (const experimentalAliveAlias of [false, true]) for (const experimentalExtent of [false, true]) {
  const { w, subject, opposing, command } = fixture('mg_harcher', enemy, 4);
  const upstreamExtentDefined = w.stage.extent !== undefined;
  if (experimentalExtent) w.stage.extent = 500;
  w.orderCharge(subject, opposing);
  const actuallyActive = opposing.agents.filter(isActive).length;
  const upstreamAlivePropertyCount = opposing.agents.filter(a => a.alive).length;
  if (experimentalAliveAlias) for (const a of opposing.agents)
    Object.defineProperty(a, 'alive', { get() { return isActive(this); } });
  const before = { order: subject.order, tx: subject.tx, tz: subject.tz, ax: subject.ax, az: subject.az };
  command.kiteRegiments();
  const afterKite = { order: subject.order, tx: subject.tx, tz: subject.tz,
    txText: String(subject.tx), tzText: String(subject.tz),
    finiteGoal: Number.isFinite(subject.tx) && Number.isFinite(subject.tz), hold: subject.hold ?? null };
  updateRegiment(w, subject, DT);
  const afterRegimentUpdate = { order: subject.order, ax: subject.ax, az: subject.az,
    deltaZ: subject.az - before.az, pathTarget: subject.pathTarget };
  feignedRetreat.push({ enemy, experimentalAliveAlias, experimentalExtent, upstreamExtentDefined,
    actuallyActive, upstreamAlivePropertyCount, before, afterKite, afterRegimentUpdate });
}
assert(feignedRetreat.every(x => x.upstreamAlivePropertyCount === 0 && x.actuallyActive === 4));
assert(feignedRetreat.every(x => !x.upstreamExtentDefined));
assert(!feignedRetreat.find(x => x.enemy === 'archer' && !x.experimentalAliveAlias && !x.experimentalExtent).afterKite.finiteGoal);
assert.equal(feignedRetreat.find(x => x.enemy === 'archer' && x.experimentalAliveAlias && !x.experimentalExtent).afterKite.tz, -40);
assert(feignedRetreat.find(x => x.enemy === 'sword' && x.experimentalAliveAlias && x.experimentalExtent).afterKite.tz < -40);
assert(feignedRetreat.find(x => x.enemy === 'sword' && x.experimentalAliveAlias && x.experimentalExtent).afterRegimentUpdate.deltaZ > 0);

function projectileFixture(seed = 7) {
  const { w, opposing } = fixture('sword', 'archer');
  // Isolate collision resolution from AI, terrain height and random shield blocks.
  const target = opposing.agents[0];
  target.x = 0; target.z = 0; target.y = 0; target.shield = SH_NONE;
  target.hp = target.maxHp = 10000; target.vx = target.vz = 0;
  w.agents = [target]; target.idx = 0;
  w.stage.floorAt = () => 0;
  w.stage.hasWater = false;
  w.buildGrid(); setSeed(seed);
  return { w, target };
}

const closeRangeBullets = [];
for (const distance of [5, 15]) for (const seed of [1, 7, 19, 41, 63, 81, 101, 137]) {
  const { w, target } = projectileFixture(seed);
  w.fireMissile(-distance, 1.1, 0, target, false, 0, P_BULLET);
  const actualInitialSpeed = Math.hypot(w.proj.v[0], w.proj.v[1], w.proj.v[2]);
  for (let i = 0; i < 60; i++) { w.time += DT; w.proj.step(DT, w); }
  closeRangeBullets.push({ distance, seed, actualInitialSpeed, hpLost: 10000 - target.hp });
}

const fastProjectileSampling = [];
for (const speed of [85, 300, 900]) {
  const segment = speed * DT;
  const phases = [];
  // Every segment starts before and ends after the entire 0.72 m target width.
  for (let i = 0; i < 64; i++) {
    const fraction = (i + 0.5) / 64;
    const startX = -0.37 - fraction * (segment - 0.74);
    const { w, target } = projectileFixture(7);
    w.proj.spawn(startX, 1.1, 0, speed, 0, 0, 0, P_BULLET, 1);
    // Explicit experimental fixture: bypass the 0.12 s initial collision delay
    // so this probe isolates point sampling rather than the launch-age filter.
    w.proj.age[0] = 0.2;
    w.proj.step(DT, w);
    phases.push({ startX, endX: startX + segment, hit: target.hp < 10000 });
  }
  fastProjectileSampling.push({ speed, dt: DT, experimentalAgeSeconds: 0.2,
    continuousCenterlineIntersections: phases.length,
    sampledHits: phases.filter(p => p.hit).length, phases });
}
assert(closeRangeBullets.filter(x => x.distance === 5).every(x => x.hpLost === 0));
assert(closeRangeBullets.filter(x => x.distance === 15).some(x => x.hpLost > 0));
assert.equal(fastProjectileSampling[0].sampledHits, 64);
assert(fastProjectileSampling[1].sampledHits < 64 && fastProjectileSampling[2].sampledHits < 64);

const report = { pin: PIN, phalanx, feignedRetreat, closeRangeBullets, fastProjectileSampling,
  limitations: [
    'Characterization checks deliberately confirm current behavior/defects; a PASS is not a quality certification.',
    'Phalanx and alive aliases are local object getters in test fixtures, never an upstream source modification.',
    'Phalanx test isolates the special damageInf multiplier; stock resolveMelee has other directional modifiers.',
    'Projectile tests use a fixed unshielded target on a flat plane, no aim or motion AI.',
    'Fast 300/900 m/s projectiles are synthetic API inputs; upstream fireMissile clamps actual launch speed to roughly 85 before small jitter.',
    'These probes show numerical capability/limits, not historical or modern weapon accuracy.',
  ],
};
writeFileSync(resolve(root, 'results', 'characterization', 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ phalanx, feignedRetreat, closeRangeBullets,
  fastProjectileSampling: fastProjectileSampling.map(({ phases, ...r }) => r) }, null, 2));
console.log('PASS: characterized phalanx field mismatch, regiment retreat mismatch, and projectile limits.');

