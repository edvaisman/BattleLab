// Independent research harness. The pinned upstream source is never edited.
// All scenarios use the real World.update / AI / movement / combat / projectiles.
// Optional experimental overrides change only unit-definition properties in memory.
import { createHash } from 'node:crypto';
import { World, isActive } from '../source/src/sim/world.js';
import { Projectiles } from '../source/src/sim/projectiles.js';
import { buildStage } from '../source/src/sim/stage.js';
import { Nav } from '../source/src/sim/nav.js';
import { Engineering } from '../source/src/sim/engineering.js';
import { Command } from '../source/src/sim/command.js';
import { Objective } from '../source/src/sim/objective.js';
import { Builder } from '../source/src/scenario/scenario-builder.js';
import { buildScenario, SIZES } from '../source/src/scenario/scenario.js';
import { setStage } from '../source/src/terrain.js';
import { setSeed } from '../source/src/util.js';
import { TYPES, K_CAV } from '../source/src/sim/defs.js';
import { applyEraTables, composeEra, ERAS } from '../source/src/eras/index.js';

export const PIN = 'b03eb764c77991b7cc7e63038979d9191e849647';
export const DT = 1 / 60;
applyEraTables();

const finiteFields = ['x', 'y', 'z', 'vx', 'vz', 'heading', 'hp', 'morale', 'stamina'];
const actorFields = [...finiteFields, 'state', 'fleeing', 'riderless', 'mode', 'modeT', 'lockT', 'stamina', 'attackCd', 'retarget', 'shootDelay', 'slot', 'attackers', 'dspd', 'dh', 'px', 'pz', 'pathI', 'pathT'];
const animationFields = ['action', 'actionT', 'actionDur', 'actionKind', 'aimYaw', 'aimPitch', 'phase', 'combat', 'brace', 'speed'];
const regFields = ['order', 'charging', 'facing', 'tFacing', 'ax', 'az', 'tx', 'tz', 'cx', 'cz', 'avx', 'avz', 'alive', 'morale', 'stamina', 'fleeFrac', 'pathS', 'pathVer', 'repathT', 'threatD', 'brace', 'compactT', 'colT'];
const select = (o, fields) => o ? Object.fromEntries(fields.map(k => [k, o[k] ?? null])) : null;
const mean = v => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
const round = n => n === null ? null : Math.round(n * 10000) / 10000;

export function fingerprint(w) {
  // Checkpoint hashes cover explicit simulation fields and every projectile buffer.
  // They are not a save/load serializer or a cross-platform determinism guarantee.
  const data = {
    step: w.stepN, time: w.time, phase: w.phase, kills: w.kills,
    agents: w.agents.map(a => ({ id: a.id, type: a.type, team: a.team,
      ...select(a, actorFields), target: a.target?.id ?? null,
      animation: select(a.st, animationFields),
      crew: a.crew?.map(c => ({ hp: c.hp, alive: c.alive, cd: c.cd,
        weapon: c.weapon, target: c.target?.id ?? null,
        animation: select(c.st, animationFields) })) ?? null,
    })),
    regs: w.regs.map(r => ({ id: r.id, ...select(r, regFields), target: r.targetReg?.id ?? null,
      members: r.agents.map(a => a.id), path: r.path, pathL: r.pathL,
    })),
    projectileHead: w.proj?.head,
  };
  const h = createHash('sha256').update(JSON.stringify(data));
  if (w.proj) for (const key of ['p', 'v', 'age', 'flag', 'type', 'team', 'dmg']) {
    const a = w.proj[key];
    h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  }
  return h.digest('hex');
}

function instrument(w) {
  const shots = [], melee = [], events = [];
  const originalFire = w.fireMissile;
  const originalMelee = w.resolveMelee;
  w.fireMissile = function(ox, oy, oz, target, high, team, type, dmgMul) {
    // crewEvent supplies the mount's exact x/z; foot shots also have a close origin.
    let shooter = null, best = Infinity;
    for (const a of this.agents) if (a.team === team && isActive(a)) {
      const d = Math.hypot(a.x - ox, a.z - oz);
      if (d < best) { best = d; shooter = a; }
    }
    const head = this.proj.head;
    const result = originalFire.call(this, ox, oy, oz, target, high, team, type, dmgMul);
    if (this.proj.head !== head) {
      const dx = ox - target.x, dz = oz - target.z, d = Math.hypot(dx, dz) || 1;
      shots.push({ time: this.elapsed(), team, projectile: type ?? 0,
        shooter: shooter?.id ?? null, unitType: shooter?.type ?? null,
        originMatchDistance: best, x: ox, z: oz,
        target: target.id, targetX: target.x, targetZ: target.z, range: d,
        speed: shooter ? Math.hypot(shooter.vx, shooter.vz) : null,
        radialVelocity: shooter ? (shooter.vx * dx + shooter.vz * dz) / d : null,
        nearEnemy: shooter?.nearEnemy ?? null, mode: shooter?.mode ?? null,
        heading: shooter?.heading ?? null,
      });
    }
    return result;
  };
  w.resolveMelee = function(a, ...args) {
    melee.push({ time: this.elapsed(), attacker: a.id, unitType: a.type, team: a.team });
    return originalMelee.call(this, a, ...args);
  };
  w.on((kind, a) => {
    if (['charge', 'rout', 'rally', 'flee', 'rally1', 'death', 'end'].includes(kind))
      events.push({ time: w.elapsed(), kind, id: a?.id ?? null, type: a?.type ?? null });
  });
  return { shots, melee, events };
}

export function definitions(types) {
  return Object.fromEntries(types.map(t => [t, {
    kind: TYPES[t].kind, rider: TYPES[t].rider, weapon: TYPES[t].weapon,
    hcav: TYPES[t].hcav ?? null, skirm: TYPES[t].skirm ?? null,
    range: TYPES[t].range ?? null, chargeDist: TYPES[t].chargeDist ?? null,
    feigned: TYPES[t].feigned ?? null,
  }]));
}

function summarize(w, observed, tracked, samples, transitions, hashes, nonfinite, nonfiniteRegimentFields, initial) {
  const shotCounts = {}, movingShotCounts = {}, retreatingShotCounts = {}, meleeCalls = {};
  for (const shot of observed.shots) {
    const key = `${shot.team}:${shot.unitType}`;
    shotCounts[key] = (shotCounts[key] || 0) + 1;
    if (shot.speed > 1) movingShotCounts[key] = (movingShotCounts[key] || 0) + 1;
    if (shot.radialVelocity > 1) retreatingShotCounts[key] = (retreatingShotCounts[key] || 0) + 1;
  }
  for (const event of observed.melee) {
    const key = `${event.team}:${event.unitType}`;
    meleeCalls[key] = (meleeCalls[key] || 0) + 1;
  }
  const modes = [...new Set(transitions.map(t => t.to))].sort();
  return {
    initialAgents: initial.count, finalAgents: w.agents.length,
    initialTeamCounts: initial.teamCounts,
    finalActiveTeamCounts: [0, 1].map(team => w.agents.filter(a => a.team === team && isActive(a)).length),
    initialTracked: tracked.length, survivingTracked: tracked.filter(isActive).length,
    shotCounts, movingShotCounts, retreatingShotCounts, meleeCalls,
    modesObserved: modes,
    aggregateTravelMetres: round(tracked.reduce((sum, a) => sum + initial.travel.get(a.id), 0)),
    nearestEnemyDistanceMeanAcrossOneSecondSamples: round(mean(samples.map(s => s.meanNearestEnemyDistance).filter(x => x !== null))),
    maximumFiniteCoordinateMagnitude: initial.maxCoordinate,
    nonfiniteCount: nonfinite.length,
    nonfiniteRegimentFieldCount: nonfiniteRegimentFields.length,
    finalStateHash: hashes.at(-1).sha256,
    checkpointCount: hashes.length,
    originAttributionWarnings: observed.shots.filter(s => s.originMatchDistance > 1).length,
    shotRangeMean: round(mean(observed.shots.map(s => s.range))),
    shotSpeedMean: round(mean(observed.shots.map(s => s.speed).filter(s => s !== null))),
  };
}

export function runBattle(config) {
  const {
    layout = 'arena', type = 'hcav', seed = 7, seconds = 60,
    overrides = {}, subjectCols = 4, subjectRows = 2,
    enemyType = 'sword', enemyCols = 8, enemyRows = 4,
    subjectZ = -40, enemyZ = 10,
    era0 = 'rome', era1 = 'rome', size = 'S', orders = [],
  } = config;
  const originals = new Map();
  for (const [name, patch] of Object.entries(overrides)) {
    originals.set(name, TYPES[name]); TYPES[name] = { ...TYPES[name], ...patch };
  }
  try {
    const stage = buildStage('field', layout === 'arena' ? 1 : SIZES[size]);
    setStage(stage);
    const w = new World(stage, new Nav(stage));
    w.proj = new Projectiles(); w.seed = seed;
    composeEra(w, ERAS[era0], ERAS[era1]);
    let tracked, subject, enemy;
    if (layout === 'arena') {
      // Regiment commands are fixed by the fixture; all soldier decisions remain upstream.
      // No army-level commander is attached, so it cannot rewrite the comparison order.
      setSeed(seed);
      const b = new Builder(w, 1, stage.S); w.builder = b;
      subject = b.reg(0, type, subjectCols, subjectRows, 0, subjectZ, 'Research subject', { facing: 0, q: 0.6 });
      enemy = b.reg(1, enemyType, enemyCols, enemyRows, 0, enemyZ, 'Opposing foot line', { facing: Math.PI, q: 0.6 });
      tracked = [...subject.agents];
      subject.manual = true; enemy.manual = true;
      new Command(w).setup();
    } else {
      w.engineering = new Engineering(w); w.command = new Command(w);
      buildScenario(w, 'field', size, seed); w.command.setup();
      w.objective = new Objective(w, 'annihilate', w.builder);
      tracked = w.agents.filter(a => a.kind === K_CAV && !a.T.commander);
    }
    for (let i = 0; i < 60; i++) w.update(DT);
    w.start();
    if (subject) { w.orderCharge(subject, enemy); w.orderHold(enemy); }
    const observed = instrument(w);
    const initial = { count: w.agents.length,
      teamCounts: [0, 1].map(team => w.agents.filter(a => a.team === team && isActive(a)).length),
      travel: new Map(tracked.map(a => [a.id, 0])), maxCoordinate: 0 };
    const previous = new Map(tracked.map(a => [a.id, { x: a.x, z: a.z, mode: a.mode }]));
    const transitions = tracked.map(a => ({ time: 0, id: a.id, type: a.type, from: null, to: a.mode }));
    const samples = [], hashes = [], nonfinite = [], nonfiniteRegimentFields = [];
    const badRegimentFields = new Set();
    const snapshots = [];
    const record = t => {
      const live = tracked.filter(isActive), dist = [], speed = [], modes = {};
      for (const a of live) {
        const foes = w.agents.filter(b => w.isEnemy(a, b));
        if (foes.length) dist.push(Math.min(...foes.map(b => Math.hypot(a.x - b.x, a.z - b.z))));
        speed.push(Math.hypot(a.vx, a.vz)); modes[a.mode] = (modes[a.mode] || 0) + 1;
      }
      samples.push({ time: t, alive: live.length, meanSpeed: round(mean(speed)),
        meanNearestEnemyDistance: round(mean(dist)), minNearestEnemyDistance: round(dist.length ? Math.min(...dist) : null),
        modes, projectilesSoFar: observed.shots.length });
      snapshots.push({ time: t, actors: tracked.map(a => ({ id: a.id, type: a.type,
        x: round(a.x), z: round(a.z), heading: round(a.heading), hp: round(a.hp),
        state: a.state, fleeing: a.fleeing, riderless: a.riderless, mode: a.mode,
        speed: round(Math.hypot(a.vx, a.vz)), riderHp: round(a.crew?.[0]?.hp ?? null),
        action: a.crew?.[0]?.st.action ?? null,
      })), opponents: layout === 'arena' ? enemy.agents.filter(isActive).map(a => ({
        id: a.id, x: round(a.x), z: round(a.z), hp: round(a.hp),
      })) : undefined });
      hashes.push({ time: t, sha256: fingerprint(w) });
    };
    record(0);
    const begun = performance.now();
    let orderIndex = 0;
    for (let i = 1; i <= Math.round(seconds / DT); i++) {
      const t = i * DT;
      while (orderIndex < orders.length && orders[orderIndex].time <= t) {
        const o = orders[orderIndex++];
        if (o.kind === 'hold') w.orderHold(subject);
        else if (o.kind === 'move') w.orderMove(subject, o.x, o.z, o.facing);
        else if (o.kind === 'charge') w.orderCharge(subject, enemy);
        else throw new Error(`Unknown fixture order: ${o.kind}`);
      }
      w.update(DT);
      for (const a of tracked) {
        const prev = previous.get(a.id);
        initial.travel.set(a.id, initial.travel.get(a.id) + Math.hypot(a.x - prev.x, a.z - prev.z));
        if (a.mode !== prev.mode) transitions.push({ time: t, id: a.id, type: a.type, from: prev.mode, to: a.mode });
        prev.x = a.x; prev.z = a.z; prev.mode = a.mode;
      }
      for (const a of w.agents) {
        for (const field of finiteFields) if (!Number.isFinite(a[field])) {
          if (nonfinite.length < 50) nonfinite.push({ time: t, id: a.id, field, value: String(a[field]) });
        }
        initial.maxCoordinate = Math.max(initial.maxCoordinate, Math.abs(a.x), Math.abs(a.z));
      }
      for (const r of w.regs) for (const field of ['ax', 'az', 'cx', 'cz', 'tx', 'tz', 'facing', 'avx', 'avz', 'alive']) {
        if (Number.isFinite(r[field])) continue;
        const key = `${r.id}:${field}`;
        if (!badRegimentFields.has(key)) {
          badRegimentFields.add(key);
          nonfiniteRegimentFields.push({ time: t, id: r.id, type: r.type, order: r.order, field, value: String(r[field]) });
        }
      }
      if (i % 60 === 0 || i === Math.round(seconds / DT)) record(t);
      if (nonfinite.length) break;
    }
    const measuredWallSeconds = (performance.now() - begun) / 1000;
    return {
      pin: PIN, config, definitions: definitions([...new Set(w.regs.map(r => r.type))]),
      fixtureNotes: layout === 'arena' ? [
        'Eight mounted subjects versus a 32-man foot line by default; 50 m initial anchor separation.',
        'Uses full upstream World.update, movement, contact, animation events, projectile creation and damage.',
        'Army-level Command.update is omitted to hold the requested comparison order fixed; its setup initializes threat lists.',
        'One-second state hashes are selected simulation state plus all projectile arrays, not a complete save format.',
      ] : ['Normal era deployment and full army-level AI, engineering and objective systems are active.'],
      summary: summarize(w, observed, tracked, samples, transitions, hashes, nonfinite, nonfiniteRegimentFields, initial),
      measuredWallSeconds, samples, transitions, shots: observed.shots,
      melee: observed.melee, events: observed.events, hashes, snapshots, nonfinite, nonfiniteRegimentFields,
    };
  } finally {
    for (const [name, value] of originals) TYPES[name] = value;
  }
}

