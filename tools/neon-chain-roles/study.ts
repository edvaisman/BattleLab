/**
 * PR #116 — Capability Model & Paired Physical-Action Audit from `field.gear` and `profile`.
 *
 * Derives unit capabilities and legal commander job verbs solely from declared
 * `field.gear`, `profile`, live stock (`ammo`), and live stamina (`avgStamina`) —
 * never from formation labels or names. Supplies:
 *  - Role inventory across `v3_ridge`, `v3_district`, `neon_salt_plain_standard`, `v3_relay`
 *  - Reusable offline assertion `assertCompatibleCommanderJob` for future commanders
 *  - Paired trials across seeds 15800000..15800003 (both seats) for:
 *      (1) equipment change with drill fixed
 *      (2) drill change with equipment fixed
 *      (3) exhausted stock (including incompatible job rejection)
 *      (4) spent stamina
 *      (5) name-only negative control (bitwise identical)
 *
 * Diagnostic-only: never modifies production simulation, combat, or model files.
 */
import assert from 'node:assert/strict';
import type { ArmyId, ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';

export const ROLE_BOARDS = [
  'v3_ridge',
  'v3_district',
  'neon_salt_plain_standard',
  'v3_relay',
] as const;
export type RoleBoard = (typeof ROLE_BOARDS)[number];

export const ROLE_SEEDS = [15_800_000, 15_800_001, 15_800_002, 15_800_003] as const;

export type CommanderJobVerb =
  | 'hold-ground'
  | 'close-engage'
  | 'hold-shield'
  | 'tight-line'
  | 'volley-support'
  | 'mounted-skirmish'
  | 'shock-charge'
  | 'transport-push'
  | 'sprint-advance';

export interface UnitCapabilitySnapshot {
  id: string;
  side: ArmyId;
  role: string;
  drill: string;
  rider: boolean;
  panel: boolean;
  block: number;
  volley: string;
  stockPerPerson: number;
  stockRemaining: number;
  reach: number;
  close: number;
  momentum: number;
  crew: boolean;
  avgStamina: number;
  aliveCount: number;
  canBraceShield: boolean;
  canTightPhalanx: boolean;
  canVolley: boolean;
  canMountedSkirmish: boolean;
  canShockCharge: boolean;
  canSupportCrew: boolean;
  canSprintEngage: boolean;
  availableJobs: CommanderJobVerb[];
}

export class IncompatibleJobError extends Error {
  readonly unitId: string;
  readonly job: CommanderJobVerb;
  readonly reason: string;

  constructor(unitId: string, job: CommanderJobVerb, reason: string) {
    super(`Incompatible commander job "${job}" for unit "${unitId}": ${reason}`);
    this.name = 'IncompatibleJobError';
    this.unitId = unitId;
    this.job = job;
    this.reason = reason;
  }
}

/** Build a pure capability snapshot from `field.gear`, `profile`, live stock, and stamina. */
export function inspectUnitCapabilities(
  world: BattleSimulation,
  side: ArmyId,
): UnitCapabilitySnapshot[] {
  const state = world.mission!.current;
  const view = fairGeneralView(world, side);
  const out: UnitCapabilitySnapshot[] = [];

  for (const vg of view.groups) {
    if (vg.relation !== 'own') continue;
    const f = world.formations[vg.index];
    const g = state.groups[vg.index];
    const gear = g.field!.gear;
    const prof = g.profile;
    const stockRemaining = vg.stock;
    const avgStamina = Number(f.avgStamina.toFixed(4));
    const alive = f.aliveCount > 0;

    const canBraceShield = alive && !prof.rider && gear.panel && gear.block > 0;
    const canTightPhalanx = alive && !prof.rider && prof.drill === 'close' && gear.panel;
    const canVolley = alive && gear.volley !== 'none' && gear.reach > gear.close && stockRemaining > 0;
    const canMountedSkirmish = alive && Boolean(prof.rider) && gear.volley === 'mounted' && stockRemaining > 0;
    const canShockCharge = alive && Boolean(prof.rider) && gear.momentum >= 2.0 && avgStamina > 0.25;
    const canSupportCrew = alive && Boolean(gear.crew);
    const canSprintEngage = alive && avgStamina > 0.15;

    const availableJobs: CommanderJobVerb[] = [];
    if (alive) {
      availableJobs.push('hold-ground', 'close-engage');
      if (canBraceShield) availableJobs.push('hold-shield');
      if (canTightPhalanx) availableJobs.push('tight-line');
      if (canVolley) availableJobs.push('volley-support');
      if (canMountedSkirmish) availableJobs.push('mounted-skirmish');
      if (canShockCharge) availableJobs.push('shock-charge');
      if (canSupportCrew) availableJobs.push('transport-push');
      if (canSprintEngage) availableJobs.push('sprint-advance');
    }

    out.push({
      id: vg.id,
      side,
      role: prof.role,
      drill: prof.drill,
      rider: Boolean(prof.rider),
      panel: gear.panel,
      block: gear.block,
      volley: gear.volley,
      stockPerPerson: gear.stock,
      stockRemaining,
      reach: gear.reach,
      close: gear.close,
      momentum: gear.momentum,
      crew: Boolean(gear.crew),
      avgStamina,
      aliveCount: f.aliveCount,
      canBraceShield,
      canTightPhalanx,
      canVolley,
      canMountedSkirmish,
      canShockCharge,
      canSupportCrew,
      canSprintEngage,
      availableJobs,
    });
  }
  return out;
}

/** Reusable offline assertion for future commanders assigning a job to a unit. */
export function assertCompatibleCommanderJob(
  cap: UnitCapabilitySnapshot,
  job: CommanderJobVerb,
): void {
  if (cap.aliveCount <= 0) {
    throw new IncompatibleJobError(cap.id, job, 'unit has no living members');
  }
  if (cap.availableJobs.includes(job)) return;

  const reasons: Record<CommanderJobVerb, string> = {
    'hold-ground': 'unit not alive',
    'close-engage': 'unit not alive',
    'hold-shield': `requires foot unit with shield panel (rider=${cap.rider}, panel=${cap.panel}, block=${cap.block})`,
    'tight-line': `requires close-drill foot shield unit (drill=${cap.drill}, panel=${cap.panel})`,
    'volley-support': `requires ranged weapon with remaining stock (volley=${cap.volley}, stockRemaining=${cap.stockRemaining})`,
    'mounted-skirmish': `requires mounted ranged unit with stock (rider=${cap.rider}, volley=${cap.volley}, stockRemaining=${cap.stockRemaining})`,
    'shock-charge': `requires mounted high-momentum unit with stamina > 0.25 (rider=${cap.rider}, momentum=${cap.momentum}, avgStamina=${cap.avgStamina})`,
    'transport-push': `requires crewed transport capability (crew=${cap.crew})`,
    'sprint-advance': `requires avgStamina > 0.15 (avgStamina=${cap.avgStamina})`,
  };
  throw new IncompatibleJobError(cap.id, job, reasons[job]);
}

/** Inventory which roles and capabilities actually occur on each side across the 4 scenarios. */
export function inventoryBoardRoles(seed = 15_800_000) {
  const boards = [];
  for (const boardId of ROLE_BOARDS) {
    const game = loadGame(boardId)!;
    assert(game?.mission?.engine === 'command-v1');
    game.seed = seed;
    game.mission.generals = ['neural-v1', 'fair'];
    const w = new BattleSimulation(game, false);
    while (w.tick < GENERAL_INITIAL_REVIEW) w.step();

    const sides = ([0, 1] as const).map((side) => {
      const caps = inspectUnitCapabilities(w, side);
      const roleCounts: Record<string, number> = {};
      const drillCounts: Record<string, number> = {};
      const capabilityCounts: Record<string, number> = {};
      for (const c of caps) {
        roleCounts[c.role] = (roleCounts[c.role] ?? 0) + 1;
        drillCounts[c.drill] = (drillCounts[c.drill] ?? 0) + 1;
        for (const job of c.availableJobs) {
          capabilityCounts[job] = (capabilityCounts[job] ?? 0) + 1;
        }
      }
      return { side, groupCount: caps.length, roleCounts, drillCounts, capabilityCounts };
    });
    boards.push({ boardId, seed, sides });
  }
  return boards;
}

export interface FirstPhysicalDiff {
  tick: number;
  kind: 'projectile' | 'position' | 'velocity' | 'stamina' | 'casualty';
  groupId: string;
  detail: string;
}

export interface PairedTrialResult {
  trial:
    | 'equipment-change-fixed-drill'
    | 'drill-change-fixed-equipment'
    | 'exhausted-stock'
    | 'spent-stamina'
    | 'name-only-negative-control';
  boardId: string;
  seed: number;
  side: ArmyId;
  targetGroupId: string;
  baselineJobs: CommanderJobVerb[];
  variantJobs: CommanderJobVerb[];
  removedJobs: CommanderJobVerb[];
  addedJobs: CommanderJobVerb[];
  incompatibleJobRejected: { job: CommanderJobVerb; error: string } | null;
  firstPhysicalDiff: FirstPhysicalDiff | null;
  endTick: number;
  finalDigestsEqual: boolean;
}

function findFirstPhysicalDiff(
  base: BattleSimulation,
  variant: BattleSimulation,
  targetGroupId: string,
  maxTick: number,
): { diff: FirstPhysicalDiff | null; endTick: number; finalDigestsEqual: boolean } {
  const bf = base.formations.find((f) => f.id === targetGroupId)!;
  const vf = variant.formations.find((f) => f.id === targetGroupId)!;
  let diff: FirstPhysicalDiff | null = null;

  while (base.tick < maxTick && base.winnerArmyId < 0 && variant.winnerArmyId < 0) {
    base.step();
    variant.step();
    if (diff !== null) continue;

    if (base.projCount !== variant.projCount) {
      diff = {
        tick: base.tick,
        kind: 'projectile',
        groupId: targetGroupId,
        detail: `projCount ${base.projCount} vs ${variant.projCount}`,
      };
      continue;
    }
    if (bf.aliveCount !== vf.aliveCount || bf.deaths !== vf.deaths) {
      diff = {
        tick: base.tick,
        kind: 'casualty',
        groupId: targetGroupId,
        detail: `alive ${bf.aliveCount} vs ${vf.aliveCount}`,
      };
      continue;
    }
    if (Math.abs(bf.avgStamina - vf.avgStamina) > 1e-4) {
      diff = {
        tick: base.tick,
        kind: 'stamina',
        groupId: targetGroupId,
        detail: `avgStamina ${bf.avgStamina.toFixed(4)} vs ${vf.avgStamina.toFixed(4)}`,
      };
      continue;
    }
    const n = Math.min(bf.initialCount, vf.initialCount);
    for (let s = 0; s < n; s++) {
      const bi = (bf.startAgentIdx + s) * 4;
      const vi = (vf.startAgentIdx + s) * 4;
      const dx = Math.hypot(
        base.kinematicsA[bi] - variant.kinematicsA[vi],
        base.kinematicsA[bi + 1] - variant.kinematicsA[vi + 1],
      );
      if (dx > 1e-4) {
        diff = {
          tick: base.tick,
          kind: 'position',
          groupId: targetGroupId,
          detail: `member #${s} posDelta=${dx.toFixed(5)}m`,
        };
        break;
      }
      const dv = Math.hypot(
        base.kinematicsA[bi + 2] - variant.kinematicsA[vi + 2],
        base.kinematicsA[bi + 3] - variant.kinematicsA[vi + 3],
      );
      if (dv > 1e-4) {
        diff = {
          tick: base.tick,
          kind: 'velocity',
          groupId: targetGroupId,
          detail: `member #${s} velDelta=${dv.toFixed(5)}m/s`,
        };
        break;
      }
    }
  }

  return {
    diff,
    endTick: base.tick,
    finalDigestsEqual:
      digestState([
        [...base.kinematicsA],
        [...base.hp],
        [...base.ammo],
        [...base.stamina],
        base.projCount,
        base.mission?.current.score.controlTicks ?? null,
        base.winnerArmyId,
      ]) ===
      digestState([
        [...variant.kinematicsA],
        [...variant.hp],
        [...variant.ammo],
        [...variant.stamina],
        variant.projCount,
        variant.mission?.current.score.controlTicks ?? null,
        variant.winnerArmyId,
      ]),
  };
}

function makeSetup(boardId: RoleBoard, seed: number, side: ArmyId): ScenarioV1 {
  const g = loadGame(boardId)!;
  g.seed = seed;
  g.mission!.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
  return g;
}

/** Run all 5 matched paired trials for a given seed and seat. */
export function runPairedCapabilityTrials(seed: number, side: ArmyId): PairedTrialResult[] {
  const results: PairedTrialResult[] = [];
  const horizon = 420;

  // 1. Equipment change with drill fixed: Salt Plain team (`modern_light_infantry`) -> `heavy_infantry` keeping `drill: 'pairs'`
  {
    const baseSetup = makeSetup('neon_salt_plain_standard', seed, side);
    const varSetup = structuredClone(baseSetup);
    const targetF = varSetup.formations.find((f) => f.armyId === side)!;
    targetF.unitType = 'heavy_infantry';
    const wBase = new BattleSimulation(baseSetup, false);
    const wVar = new BattleSimulation(varSetup, false);
    while (wBase.tick < GENERAL_INITIAL_REVIEW) {
      wBase.step();
      wVar.step();
    }
    const cBase = inspectUnitCapabilities(wBase, side).find((c) => c.id === targetF.id)!;
    const cVar = inspectUnitCapabilities(wVar, side).find((c) => c.id === targetF.id)!;
    let rejected: PairedTrialResult['incompatibleJobRejected'] = null;
    try {
      assertCompatibleCommanderJob(cVar, 'volley-support');
    } catch (e) {
      if (e instanceof IncompatibleJobError) rejected = { job: e.job, error: e.message };
    }
    const phys = findFirstPhysicalDiff(wBase, wVar, targetF.id, horizon);
    results.push({
      trial: 'equipment-change-fixed-drill',
      boardId: 'neon_salt_plain_standard',
      seed,
      side,
      targetGroupId: targetF.id,
      baselineJobs: cBase.availableJobs,
      variantJobs: cVar.availableJobs,
      removedJobs: cBase.availableJobs.filter((j) => !cVar.availableJobs.includes(j)),
      addedJobs: cVar.availableJobs.filter((j) => !cBase.availableJobs.includes(j)),
      incompatibleJobRejected: rejected,
      firstPhysicalDiff: phys.diff,
      endTick: phys.endTick,
      finalDigestsEqual: phys.finalDigestsEqual,
    });
  }

  // 2. Drill change with equipment fixed: Salt Plain `heavy_infantry` `drill: 'close'` vs `drill: 'flexible'`
  {
    const baseSetup = makeSetup('neon_salt_plain_standard', seed, side);
    const baseTarget = baseSetup.formations.find((f) => f.armyId === side)!;
    baseTarget.unitType = 'heavy_infantry';
    baseTarget.drill = 'close';
    const varSetup = structuredClone(baseSetup);
    const varTarget = varSetup.formations.find((f) => f.id === baseTarget.id)!;
    varTarget.drill = 'flexible';

    const wBase = new BattleSimulation(baseSetup, false);
    const wVar = new BattleSimulation(varSetup, false);
    while (wBase.tick < GENERAL_INITIAL_REVIEW) {
      wBase.step();
      wVar.step();
    }
    const cBase = inspectUnitCapabilities(wBase, side).find((c) => c.id === baseTarget.id)!;
    const cVar = inspectUnitCapabilities(wVar, side).find((c) => c.id === baseTarget.id)!;
    let rejected: PairedTrialResult['incompatibleJobRejected'] = null;
    try {
      assertCompatibleCommanderJob(cVar, 'tight-line');
    } catch (e) {
      if (e instanceof IncompatibleJobError) rejected = { job: e.job, error: e.message };
    }
    const phys = findFirstPhysicalDiff(wBase, wVar, baseTarget.id, horizon);
    results.push({
      trial: 'drill-change-fixed-equipment',
      boardId: 'neon_salt_plain_standard',
      seed,
      side,
      targetGroupId: baseTarget.id,
      baselineJobs: cBase.availableJobs,
      variantJobs: cVar.availableJobs,
      removedJobs: cBase.availableJobs.filter((j) => !cVar.availableJobs.includes(j)),
      addedJobs: cVar.availableJobs.filter((j) => !cBase.availableJobs.includes(j)),
      incompatibleJobRejected: rejected,
      firstPhysicalDiff: phys.diff,
      endTick: phys.endTick,
      finalDigestsEqual: phys.finalDigestsEqual,
    });
  }

  // 3. Exhausted stock: Salt Plain finite-stock team zeroed ammo before first review
  {
    const baseSetup = makeSetup('neon_salt_plain_standard', seed, side);
    const targetF = baseSetup.formations.find((f) => f.armyId === side)!;
    const wBase = new BattleSimulation(structuredClone(baseSetup), false);
    const wVar = new BattleSimulation(structuredClone(baseSetup), false);
    const vf = wVar.formations.find((f) => f.id === targetF.id)!;
    for (let s = 0; s < vf.initialCount; s++) {
      wVar.ammo[vf.startAgentIdx + s] = 0;
    }
    while (wBase.tick < GENERAL_INITIAL_REVIEW) {
      wBase.step();
      wVar.step();
    }
    const cBase = inspectUnitCapabilities(wBase, side).find((c) => c.id === targetF.id)!;
    const cVar = inspectUnitCapabilities(wVar, side).find((c) => c.id === targetF.id)!;
    let rejected: PairedTrialResult['incompatibleJobRejected'] = null;
    try {
      assertCompatibleCommanderJob(cVar, 'volley-support');
    } catch (e) {
      if (e instanceof IncompatibleJobError) rejected = { job: e.job, error: e.message };
    }
    const phys = findFirstPhysicalDiff(wBase, wVar, targetF.id, 700);
    results.push({
      trial: 'exhausted-stock',
      boardId: 'neon_salt_plain_standard',
      seed,
      side,
      targetGroupId: targetF.id,
      baselineJobs: cBase.availableJobs,
      variantJobs: cVar.availableJobs,
      removedJobs: cBase.availableJobs.filter((j) => !cVar.availableJobs.includes(j)),
      addedJobs: cVar.availableJobs.filter((j) => !cBase.availableJobs.includes(j)),
      incompatibleJobRejected: rejected,
      firstPhysicalDiff: phys.diff,
      endTick: phys.endTick,
      finalDigestsEqual: phys.finalDigestsEqual,
    });
  }

  // 4. Spent stamina: Salt Plain unit stamina drained to 0.05 at tick 20
  {
    const baseSetup = makeSetup('neon_salt_plain_standard', seed, side);
    const targetF = baseSetup.formations.find((f) => f.armyId === side)!;
    const wBase = new BattleSimulation(structuredClone(baseSetup), false);
    const wVar = new BattleSimulation(structuredClone(baseSetup), false);
    while (wBase.tick < GENERAL_INITIAL_REVIEW) {
      wBase.step();
      wVar.step();
    }
    const vf = wVar.formations.find((f) => f.id === targetF.id)!;
    for (let s = 0; s < vf.initialCount; s++) {
      wVar.stamina[vf.startAgentIdx + s] = 0.05;
    }
    vf.avgStamina = 0.05;
    const cBase = inspectUnitCapabilities(wBase, side).find((c) => c.id === targetF.id)!;
    const cVar = inspectUnitCapabilities(wVar, side).find((c) => c.id === targetF.id)!;
    let rejected: PairedTrialResult['incompatibleJobRejected'] = null;
    try {
      assertCompatibleCommanderJob(cVar, 'sprint-advance');
    } catch (e) {
      if (e instanceof IncompatibleJobError) rejected = { job: e.job, error: e.message };
    }
    const phys = findFirstPhysicalDiff(wBase, wVar, targetF.id, horizon);
    results.push({
      trial: 'spent-stamina',
      boardId: 'neon_salt_plain_standard',
      seed,
      side,
      targetGroupId: targetF.id,
      baselineJobs: cBase.availableJobs,
      variantJobs: cVar.availableJobs,
      removedJobs: cBase.availableJobs.filter((j) => !cVar.availableJobs.includes(j)),
      addedJobs: cVar.availableJobs.filter((j) => !cBase.availableJobs.includes(j)),
      incompatibleJobRejected: rejected,
      firstPhysicalDiff: phys.diff,
      endTick: phys.endTick,
      finalDigestsEqual: phys.finalDigestsEqual,
    });
  }

  // 5. Name-only negative control: rename formation label only (capabilities & state bitwise identical)
  {
    const baseSetup = makeSetup('neon_salt_plain_standard', seed, side);
    const varSetup = structuredClone(baseSetup);
    const targetF = varSetup.formations.find((f) => f.armyId === side)!;
    targetF.name = 'Imperial Shock Lancers (Label Only)';
    const wBase = new BattleSimulation(baseSetup, false);
    const wVar = new BattleSimulation(varSetup, false);
    while (wBase.tick < GENERAL_INITIAL_REVIEW) {
      wBase.step();
      wVar.step();
    }
    const cBase = inspectUnitCapabilities(wBase, side).find((c) => c.id === targetF.id)!;
    const cVar = inspectUnitCapabilities(wVar, side).find((c) => c.id === targetF.id)!;
    assert.equal(digestState(cBase), digestState(cVar));
    const phys = findFirstPhysicalDiff(wBase, wVar, targetF.id, horizon);
    results.push({
      trial: 'name-only-negative-control',
      boardId: 'neon_salt_plain_standard',
      seed,
      side,
      targetGroupId: targetF.id,
      baselineJobs: cBase.availableJobs,
      variantJobs: cVar.availableJobs,
      removedJobs: [],
      addedJobs: [],
      incompatibleJobRejected: null,
      firstPhysicalDiff: phys.diff,
      endTick: phys.endTick,
      finalDigestsEqual: phys.finalDigestsEqual,
    });
  }

  return results;
}
