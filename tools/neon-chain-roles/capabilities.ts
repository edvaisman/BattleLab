/** Independent description of current friendly capabilities for offline checks. */
import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';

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
export function inspectUnitCapabilities(world: BattleSimulation, side: ArmyId): UnitCapabilitySnapshot[] {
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
    const avgStamina = f.avgStamina;
    const alive = f.aliveCount > 0;

    const canBraceShield = alive && !g.riding && gear.panel && gear.block > 0;
    const canTightPhalanx = alive && !g.riding && prof.drill === 'close' && gear.panel;
    const canVolley = alive && gear.volley !== 'none' && gear.reach > gear.close && stockRemaining > 0;
    const canMountedSkirmish = alive && Boolean(g.riding) && gear.volley === 'mounted' && stockRemaining > 0;
    const canShockCharge = alive && Boolean(g.riding) && gear.momentum >= 2.0 && avgStamina > 0.25;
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
      rider: Boolean(g.riding),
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
export function assertCompatibleCommanderJob(cap: UnitCapabilitySnapshot, job: CommanderJobVerb): void {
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
