/** Reproducible acceptance-test runner for PR #46 (neon-command-mvp).
 * Exercises the existing command-v1 world without scenario-name branches or injected outcomes. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createMission,
  RULES_REVISION,
  serializeScenario,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, shotWindow, unpackFormationIdx } from '@battlelab/simulation-core';
import { checked, contactSetup } from '../../v3-panel/command-fixture.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    seed: { type: 'string', default: '1000001' },
    verify: { type: 'boolean', default: false },
  },
});

const seed = Number(values.seed);
const r2 = (v: number) => Math.round(v * 100) / 100;
const sha = (x: string) => createHash('sha256').update(x).digest('hex');

function ridgeScenario(mutate?: (s: ScenarioV1) => void): ScenarioV1 {
  const raw = createMission('ridge', { outriders: true });
  raw.mission!.engine = 'command-v1';
  raw.seed = seed;
  if (mutate) mutate(raw);
  return checked(raw);
}

function runRidgeDetailed(setup: ScenarioV1) {
  const w = new BattleSimulation(setup, false);
  const s = w.mission!.current;
  const h = s.command!;
  const m = setup.mission!;

  const initialPlan = {
    tick: 0,
    totalGroups: w.formations.length,
    side0Reserves: w.formations
      .filter((f) => f.armyId === 0 && !s.groups[f.index].released)
      .map((f) => ({ id: f.index, name: f.name, task: s.groups[f.index].field!.order.task })),
    side1Reserves: w.formations
      .filter((f) => f.armyId === 1 && !s.groups[f.index].released)
      .map((f) => ({
        id: f.index,
        name: f.name,
        task: s.groups[f.index].field!.order.task,
        goal: [r2(s.groups[f.index].goalX), r2(s.groups[f.index].goalZ)],
        staging: s.groups[f.index].field!.staging
          ? [r2(s.groups[f.index].field!.staging!.x), r2(s.groups[f.index].field!.staging!.z)]
          : null,
      })),
    hillGuard2: {
      id: 19,
      name: w.formations[19].name,
      task: s.groups[19].field!.order.task,
      drill: s.groups[19].profile.drill,
      protection: s.groups[19].field!.gear.protection,
      goal: [r2(s.groups[19].goalX), r2(s.groups[19].goalZ)],
      start: [r2(w.formations[19].centroidX), r2(w.formations[19].centroidZ)],
    },
  };

  let g19FirstGuard: number | null = null;
  let g19FirstObserve: number | null = null;
  let g19Setback: {
    observed: number;
    arrives: number;
    eventTick: number;
    cause: string;
    active: number;
    losses: number;
  } | null = null;
  let g27Revision: {
    tick: number;
    from: number;
    to: number;
    oldGoal: [number, number];
    newGoal: [number, number];
    reason: string;
    initialPos: [number, number];
  } | null = null;
  let g27FirstInside200: number | null = null;
  let g27HandoverTick: number | null = null;
  let g27FirstReshape: {
    tick: number;
    sections: number[];
    cohesion: number;
    mismatch: number;
  } | null = null;
  let g27FirstClose: number | null = null;

  const member703Trace: Array<{
    tick: number;
    status: string;
    ammo: number;
    cooldown: number;
    stamina: number;
    intent: string;
  }> = [];
  let member703Launch: {
    tick: number;
    member: number;
    group: number;
    ammoAfter: number;
    staminaAfter: number;
  } | null = null;
  let member3221Impact: {
    tick: number;
    member: number;
    group: number;
    counterpart: number;
    text: string;
  } | null = null;

  const g27OldGoal: [number, number] = [r2(s.groups[27].goalX), r2(s.groups[27].goalZ)];
  let g27InitialPosAtRelief: [number, number] | null = null;
  let g27MaxProgress = 0;

  const warden8Transitions: Array<{
    tick: number;
    intent: string;
    reason: string;
    charges: number;
    shocks: number;
    recoveries: number;
    cohesion: number;
    energy: number;
  }> = [];
  let prevWarden8 = '';

  const outrider4Transitions: Array<{
    tick: number;
    intent: string;
    reason: string;
    spent: number;
    harrying: number;
  }> = [];
  let prevOutrider4 = '';

  while (w.tick < m.seconds * 20 && w.winnerArmyId < 0) {
    w.step();

    const g19 = s.groups[19];
    const g27 = s.groups[27];
    const f27 = w.formations[27];

    if (g19FirstGuard === null && g19.intent === 'guard') g19FirstGuard = w.tick;

    for (let n = h.history.length - 1; n >= 0; n--) {
      const e = h.history[n];
      if (e.tick !== w.tick) break;
      if (e.group === 19 && e.kind === 'observe' && g19FirstObserve === null) {
        g19FirstObserve = w.tick;
      }
      if (
        e.group === 19 &&
        e.kind === 'effect' &&
        e.member === 3221 &&
        e.counterpart === 703 &&
        member3221Impact === null
      ) {
        member3221Impact = {
          tick: e.tick,
          member: e.member,
          group: e.group,
          counterpart: e.counterpart,
          text: e.text,
        };
      }
    }

    if (g19Setback === null) {
      const d = h.dispatches.find((item) => item.source === 19);
      if (d) {
        g19Setback = {
          observed: d.observed,
          arrives: d.arrives,
          eventTick: d.eventTick,
          cause: d.cause,
          active: d.strength,
          losses: d.losses,
        };
      }
    }

    if (g27Revision === null && g27.release && g27.release.tick === w.tick && g27.release.cause === 'relief') {
      g27InitialPosAtRelief = [r2(f27.centroidX), r2(f27.centroidZ)];
      g27Revision = {
        tick: w.tick,
        from: g27.release.source,
        to: 27,
        oldGoal: g27OldGoal,
        newGoal: [r2(g27.goalX), r2(g27.goalZ)],
        reason: g27.field!.order.reason,
        initialPos: g27InitialPosAtRelief,
      };
    }

    if (g27Revision) {
      if (g27FirstInside200 === null && g27.field!.inside >= 200) g27FirstInside200 = w.tick;
      if (g27HandoverTick === null && g19.field!.reliefArrived >= g27Revision.tick) {
        g27HandoverTick = g19.field!.reliefArrived;
      }
      if (g27FirstReshape === null && g27.field!.stats.reshaped > 0) {
        g27FirstReshape = {
          tick: w.tick,
          sections: g27.field!.sections.map((v) => r2(v)),
          cohesion: r2(f27.cohesion),
          mismatch: r2(f27.movement.mismatch),
        };
      }
      if (g27FirstClose === null && g27.stats.close > 0) g27FirstClose = w.tick;
      const before = Math.hypot(
        g27Revision.newGoal[0] - g27InitialPosAtRelief![0],
        g27Revision.newGoal[1] - g27InitialPosAtRelief![1],
      );
      const after = Math.hypot(g27Revision.newGoal[0] - f27.centroidX, g27Revision.newGoal[1] - f27.centroidZ);
      g27MaxProgress = Math.max(g27MaxProgress, r2(before - after));
    }

    if (w.tick >= 680 && w.tick <= 760) {
      const f4 = w.formations[4];
      const win = shotWindow(w, f4, 703);
      const status = typeof win === 'string' ? win : `available(target=${win.other})`;
      const prev = member703Trace.at(-1);
      if (!prev || prev.status !== status || prev.ammo !== w.ammo[703]) {
        member703Trace.push({
          tick: w.tick,
          status,
          ammo: w.ammo[703],
          cooldown: r2(w.attackCooldown[703]),
          stamina: Math.round(w.stamina[703] * 1000) / 1000,
          intent: s.groups[4].intent,
        });
      }
      if (member703Launch === null && w.ammo[703] === 11) {
        member703Launch = {
          tick: w.tick,
          member: 703,
          group: unpackFormationIdx(w.identityPacked[703]),
          ammoAfter: w.ammo[703],
          staminaAfter: Math.round(w.stamina[703] * 1000) / 1000,
        };
      }
    }

    const g8 = s.groups[8];
    if (g8.intent !== prevWarden8) {
      prevWarden8 = g8.intent;
      warden8Transitions.push({
        tick: w.tick,
        intent: g8.intent,
        reason: g8.reason,
        charges: g8.field!.stats.charges,
        shocks: g8.field!.stats.shocks,
        recoveries: g8.field!.stats.recoveries,
        cohesion: r2(w.formations[8].cohesion),
        energy: r2(w.formations[8].avgStamina),
      });
    }

    const g4 = s.groups[4];
    if (g4.intent !== prevOutrider4) {
      prevOutrider4 = g4.intent;
      outrider4Transitions.push({
        tick: w.tick,
        intent: g4.intent,
        reason: g4.reason,
        spent: g4.stats.spent,
        harrying: g4.field!.stats.harrying,
      });
    }
  }

  const sides = ([0, 1] as const).map((side) => {
    const own = w.formations.filter((f) => f.armyId === side);
    const sum = (fn: (i: number) => number) => r2(own.reduce((acc, f) => acc + fn(f.index), 0));
    return {
      starting: sum((i) => w.formations[i].initialCount),
      present: sum((i) => w.formations[i].aliveCount),
      lost: sum((i) => w.formations[i].deaths),
      inside: sum((i) => s.groups[i].field!.inside),
      shots: sum((i) => s.groups[i].stats.spent),
      movingShots: sum((i) => s.groups[i].field!.stats.harrying),
      charges: sum((i) => s.groups[i].field!.stats.charges),
      shocks: sum((i) => s.groups[i].field!.stats.shocks),
      recoveries: sum((i) => s.groups[i].field!.stats.recoveries),
      braced: sum((i) => s.groups[i].field!.stats.braced),
      blocks: sum((i) => s.groups[i].stats.blocks),
      guardSaved: sum((i) => s.groups[i].field!.stats.deflected),
      reshaped: sum((i) => s.groups[i].field!.stats.reshaped),
      changes: h.changes[side],
    };
  });

  const g19Final = s.groups[19];
  const f19Final = w.formations[19];
  const g27Final = s.groups[27];

  return {
    setupId: setup.id,
    sha256: sha(serializeScenario(setup)),
    seed: setup.seed,
    rules: RULES_REVISION,
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: s.score.reason,
    digest: w.getStateDigest(),
    eventCount: h.history.length,
    sides,
    initialPlan,
    chain: {
      g19FirstObserve,
      g19FirstGuard,
      member703Launch,
      member703Trace,
      member3221Impact,
      g19Setback,
      g27Revision,
      g27FirstInside200,
      g27HandoverTick,
      g27FirstReshape,
      g27FirstClose,
      g27MaxProgress,
      g27TotalClose: g27Final.stats.close,
      g19Final: {
        alive: f19Final.aliveCount,
        lost: f19Final.deaths,
        taken: r2(g19Final.field!.stats.taken),
        deflected: r2(g19Final.field!.stats.deflected),
        blocks: g19Final.stats.blocks,
        guarded: g19Final.stats.guarded,
        pace: g19Final.field!.gear.pace,
        armor: g19Final.field!.gear.armor,
        drill: g19Final.profile.drill,
        protection: g19Final.field!.gear.protection,
      },
    },
    tacticalSignatures: {
      outrider4: {
        name: w.formations[4].name,
        spent: s.groups[4].stats.spent,
        harrying: s.groups[4].field!.stats.harrying,
        close: s.groups[4].stats.close,
        transitions: outrider4Transitions,
      },
      warden8: {
        name: w.formations[8].name,
        charges: s.groups[8].field!.stats.charges,
        shocks: s.groups[8].field!.stats.shocks,
        recoveries: s.groups[8].field!.stats.recoveries,
        transitions: warden8Transitions.slice(0, 8),
      },
    },
  };
}

function runRidgeSummary(setup: ScenarioV1) {
  const w = new BattleSimulation(setup, false);
  const s = w.mission!.current;
  let g19FirstGuard: number | null = null;
  let g19SetbackTick: number | null = null;
  let g27ReliefTick: number | null = null;
  while (w.tick < setup.mission!.seconds * 20 && w.winnerArmyId < 0) {
    w.step();
    if (g19FirstGuard === null && s.groups[19].intent === 'guard') g19FirstGuard = w.tick;
    if (g19SetbackTick === null && s.groups[19].field!.reported > 0) g19SetbackTick = w.tick;
    if (g27ReliefTick === null && s.groups[27].release?.cause === 'relief') g27ReliefTick = w.tick;
  }
  const f19 = w.formations[19];
  const g19 = s.groups[19];
  return {
    sha256: sha(serializeScenario(setup)),
    tick: w.tick,
    winner: w.winnerArmyId,
    digest: w.getStateDigest(),
    side0Lost: w.formations.filter((f) => f.armyId === 0).reduce((a, f) => a + f.deaths, 0),
    side1Lost: w.formations.filter((f) => f.armyId === 1).reduce((a, f) => a + f.deaths, 0),
    g19: {
      drill: g19.profile.drill,
      protection: g19.field!.gear.protection,
      pace: g19.field!.gear.pace,
      armor: g19.field!.gear.armor,
      firstGuard: g19FirstGuard,
      setbackTick: g19SetbackTick,
      g27ReliefTick,
      lost: f19.deaths,
      taken: r2(g19.field!.stats.taken),
      deflected: r2(g19.field!.stats.deflected),
      blocks: g19.stats.blocks,
      guarded: g19.stats.guarded,
    },
  };
}

function stripField(s: ScenarioV1, groupIdx: number, key: 'protection' | 'drill') {
  const copy = structuredClone(s);
  delete copy.formations[groupIdx][key];
  return copy;
}

function runJunctionControls() {
  const light = contactSetup('patient', 'light', true, 24);
  const reinforced = contactSetup('patient', 'reinforced', true, 24);
  const patient = contactSetup('patient');
  const bold = contactSetup('bold');
  assert.deepEqual(stripField(light, 0, 'protection'), stripField(reinforced, 0, 'protection'));
  assert.deepEqual(stripField(patient, 0, 'drill'), stripField(bold, 0, 'drill'));

  const evalPair = (sc: ScenarioV1) => {
    const w = new BattleSimulation(sc, false);
    const g = w.mission!.current.groups[0];
    let guard: number | null = null;
    while (w.tick < 200 && w.winnerArmyId < 0) {
      w.step();
      if (g.intent === 'guard') guard ??= w.tick;
    }
    return {
      sha256: sha(serializeScenario(sc)),
      digest: w.getStateDigest(),
      guard,
      z: r2(w.formations[0].centroidZ),
      spent: w.mission!.current.groups[1].stats.spent,
      received: r2(g.field!.stats.taken),
      deflected: r2(g.field!.stats.deflected),
      lost: w.formations[0].deaths,
    };
  };
  return {
    equipmentOnly: { light: evalPair(light), reinforced: evalPair(reinforced) },
    doctrineOnly: { patient: evalPair(patient), bold: evalPair(bold) },
  };
}

function runFixedForty(opponent: 'mounted' | 'peer') {
  const raw = createMission('relay', { opponent, opponents: 250 });
  raw.mission!.engine = 'command-v1';
  raw.seed = seed;
  const setup = checked(raw);

  const execOnce = () => {
    const w = new BattleSimulation(setup, false);
    const s = w.mission!.current;
    while (w.tick < setup.mission!.seconds * 20 && w.winnerArmyId < 0) w.step();
    const sides = ([0, 1] as const).map((side) => {
      const own = w.formations.filter((f) => f.armyId === side);
      const sum = (fn: (i: number) => number) => r2(own.reduce((acc, f) => acc + fn(f.index), 0));
      return {
        starting: sum((i) => w.formations[i].initialCount),
        present: sum((i) => w.formations[i].aliveCount),
        lost: sum((i) => w.formations[i].deaths),
        withdrawn: sum((i) => w.formations[i].movement.withdrawn),
        inside: sum((i) => s.groups[i].field!.inside),
        budget: sum((i) => s.groups[i].tokens + s.groups[i].stats.spent),
        shots: sum((i) => s.groups[i].stats.spent),
        remaining: sum((i) => s.groups[i].tokens),
        paired: sum((i) => s.groups[i].field!.stats.paired),
        movingShots: sum((i) => s.groups[i].field!.stats.harrying),
        suppressed: sum((i) => s.groups[i].field!.stats.suppressed),
        changes: s.command!.changes[side],
      };
    });
    return {
      sha256: sha(serializeScenario(setup)),
      seed: setup.seed,
      tick: w.tick,
      winner: w.winnerArmyId,
      reason: s.score.reason,
      digest: w.getStateDigest(),
      sides,
    };
  };

  const first = execOnce();
  const second = execOnce();
  assert.equal(first.digest, second.digest, `Determinism failed for relay (${opponent})`);
  assert.equal(first.tick, second.tick);
  return { ...first, deterministicReplay: true };
}

/** Neutral mirrored balance check on level, featureless ground with identical objectives
 * (kind = 'control', no designated attacker or defender), paired seeds and swapped sides. */
function runMirroredNeutralBalance(seeds: number[]) {
  const makeMirrored = (runSeed: number, swapped: boolean): ScenarioV1 => {
    const base = createMission('junction');
    base.id = swapped ? 'neutral-mirror-swapped' : 'neutral-mirror';
    base.name = 'Neutral mirrored control';
    base.seed = runSeed;
    base.terrain = {
      preset: 'open_plains',
      size: 'large',
      seed: 10000,
      hillHeight: 0,
      forestDensity: 0,
      riverWidth: 0,
      fortificationStrength: 0,
    };
    base.mission = {
      ...base.mission!,
      engine: 'command-v1',
      kind: 'control',
      x: 0,
      z: 0,
      radius: 42,
      seconds: 180,
      sustain: 15,
      orders: [],
    };
    const sideSpec = (armyId: 0 | 1, zSign: number, prefix: string): FormationPlacement[] => [
      {
        id: `${prefix}_line_w`,
        name: `${prefix} Line W`,
        armyId,
        unitType: 'sword_cohort',
        count: 60,
        shape: 'line',
        stance: 'advance',
        duty: 'line',
        drill: 'flexible',
        x: -24 * zSign,
        z: 56 * zSign,
        facing: zSign > 0 ? Math.PI : 0,
      },
      {
        id: `${prefix}_line_e`,
        name: `${prefix} Line E`,
        armyId,
        unitType: 'sword_cohort',
        count: 60,
        shape: 'line',
        stance: 'advance',
        duty: 'line',
        drill: 'flexible',
        x: 24 * zSign,
        z: 56 * zSign,
        facing: zSign > 0 ? Math.PI : 0,
      },
      {
        id: `${prefix}_archers`,
        name: `${prefix} Archers`,
        armyId,
        unitType: 'archers',
        count: 40,
        shape: 'line',
        stance: 'advance',
        duty: 'line',
        drill: 'flexible',
        x: 0,
        z: 74 * zSign,
        facing: zSign > 0 ? Math.PI : 0,
      },
      {
        id: `${prefix}_reserve`,
        name: `${prefix} Reserve`,
        armyId,
        unitType: 'sword_cohort',
        count: 40,
        shape: 'line',
        stance: 'advance',
        duty: 'reserve',
        drill: 'flexible',
        x: 0,
        z: 92 * zSign,
        facing: zSign > 0 ? Math.PI : 0,
      },
    ];
    const z0 = swapped ? -1 : 1;
    base.formations = [...sideSpec(0, z0, 's0'), ...sideSpec(1, -z0, 's1')];
    return checked(base);
  };

  const runs = [];
  let side0Wins = 0;
  let side1Wins = 0;
  let draws = 0;
  let southWins = 0;
  let northWins = 0;

  for (const s of seeds) {
    for (const swapped of [false, true]) {
      const sc = makeMirrored(s, swapped);
      const w = new BattleSimulation(sc, false);
      while (w.tick < sc.mission!.seconds * 20 && w.winnerArmyId < 0) w.step();
      const winner = w.winnerArmyId;
      if (winner === 0) side0Wins++;
      else if (winner === 1) side1Wins++;
      else draws++;
      if (winner === 0 || winner === 1) {
        const winnerIsSouth = (!swapped && winner === 0) || (swapped && winner === 1);
        if (winnerIsSouth) southWins++;
        else northWins++;
      }
      runs.push({
        seed: s,
        swapped,
        tick: w.tick,
        winner,
        reason: w.mission!.current.score.reason,
        side0Lost: w.formations.filter((f) => f.armyId === 0).reduce((a, f) => a + f.deaths, 0),
        side1Lost: w.formations.filter((f) => f.armyId === 1).reduce((a, f) => a + f.deaths, 0),
        digest: w.getStateDigest(),
      });
    }
  }
  return {
    seeds,
    totalRuns: runs.length,
    side0Wins,
    side1Wins,
    draws,
    southWins,
    northWins,
    runs,
  };
}

// Execute full acceptance suite
const baseSetup = ridgeScenario();
const ridgeRun1 = runRidgeDetailed(baseSetup);
const ridgeRun2 = runRidgeDetailed(baseSetup);
assert.equal(ridgeRun1.digest, ridgeRun2.digest, 'Ridge replay digest must match across repeated runs');
assert.equal(ridgeRun1.tick, ridgeRun2.tick);
assert.equal(ridgeRun1.eventCount, ridgeRun2.eventCount);

// Equipment-only & doctrine-only changes directly on mixed Ridge (Hill guard 2 = group 19)
const ridgeReinforcedSetup = ridgeScenario((s) => {
  s.formations[19].protection = 'reinforced';
});
const ridgeLightSetup = ridgeScenario((s) => {
  s.formations[19].protection = 'light';
});
const ridgeBoldSetup = ridgeScenario((s) => {
  s.formations[19].drill = 'bold';
});

assert.deepEqual(stripField(baseSetup, 19, 'protection'), stripField(ridgeReinforcedSetup, 19, 'protection'));
assert.deepEqual(stripField(baseSetup, 19, 'protection'), stripField(ridgeLightSetup, 19, 'protection'));
assert.deepEqual(stripField(baseSetup, 19, 'drill'), stripField(ridgeBoldSetup, 19, 'drill'));

const ridgeVariations = {
  baseline: {
    sha256: ridgeRun1.sha256,
    tick: ridgeRun1.tick,
    winner: ridgeRun1.winner,
    digest: ridgeRun1.digest,
    side0Lost: ridgeRun1.sides[0].lost,
    side1Lost: ridgeRun1.sides[1].lost,
    g19: {
      ...ridgeRun1.chain.g19Final,
      firstGuard: ridgeRun1.chain.g19FirstGuard,
      setbackTick: ridgeRun1.chain.g19Setback?.observed ?? null,
      g27ReliefTick: ridgeRun1.chain.g27Revision?.tick ?? null,
    },
  },
  equipmentOnlyReinforced: runRidgeSummary(ridgeReinforcedSetup),
  equipmentOnlyLight: runRidgeSummary(ridgeLightSetup),
  doctrineOnlyBold: runRidgeSummary(ridgeBoldSetup),
};

const junctionControls = runJunctionControls();
const fixedFortyChallenge = runFixedForty('mounted');
const fixedFortyPeer = runFixedForty('peer');
const mirroredBalance = runMirroredNeutralBalance([1000001, 1000002, 1000003]);

if (values.verify) {
  assert(ridgeRun1.chain.g19FirstObserve !== null, 'Layer 1: observation missing');
  assert(ridgeRun1.chain.g19Setback !== null, 'Layer 1: setback dispatch missing');
  assert(
    ridgeRun1.chain.g19Setback.arrives > ridgeRun1.chain.g19Setback.observed,
    'Layer 1: dispatch must be delayed',
  );
  assert(ridgeRun1.initialPlan.side1Reserves.length === 2, 'Layer 2: reserves must be held');
  assert(ridgeRun1.chain.g19FirstGuard !== null, 'Layer 3: group tactic switch missing');
  assert(ridgeRun1.chain.g27FirstReshape !== null, 'Layer 4: line reshape missing');
  assert(ridgeRun1.chain.member703Launch !== null, 'Layer 5: member launch missing');
  assert(
    ridgeRun1.chain.member703Trace.some((t) => t.status === 'cooldown') &&
      ridgeRun1.chain.member703Trace.some((t) => t.status === 'range'),
    'Layer 5: blocking constraints missing',
  );
  assert(ridgeRun1.chain.member3221Impact !== null, 'Layer 6: shared-rules impact missing');
  assert(
    ridgeRun1.chain.g27Revision !== null &&
      ridgeRun1.chain.g27HandoverTick !== null &&
      ridgeRun1.chain.g27FirstClose !== null,
    'Layer 7: replanning execution and measurable effect missing',
  );
  assert(ridgeRun1.sides[0].movingShots > 0, 'Mounted harassment missing');
  assert(
    ridgeRun1.sides[0].shocks > 0 && ridgeRun1.sides[0].recoveries > 0,
    'Committed movement + recovery missing',
  );
  assert(ridgeRun1.sides[1].guardSaved > 0, 'Shield response missing');
  assert(
    ridgeVariations.equipmentOnlyReinforced.g19.taken < ridgeVariations.equipmentOnlyLight.g19.taken,
    'Ridge equipment-only change must reduce damage taken',
  );
  assert(
    ridgeVariations.doctrineOnlyBold.g19.firstGuard === null ||
      ridgeVariations.doctrineOnlyBold.g19.firstGuard > ridgeVariations.baseline.g19.firstGuard!,
    'Ridge doctrine-only bold change must delay or suppress guard',
  );
}

const report = {
  engine: 'command-v1',
  rules: RULES_REVISION,
  seed,
  deterministicReplay: true,
  ridge: ridgeRun1,
  ridgeVariations,
  junctionControls,
  fixedFortyChallenge,
  fixedFortyPeer,
  mirroredBalance,
};

if (values.out) {
  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
