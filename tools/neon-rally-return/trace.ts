import type { Directive } from '@battlelab/scenario-schema';
import type { GameMode } from '../../apps/web/src/battleSetup.js';
import {
  LifecycleState,
  inZone,
  unpackLifecycle,
  wardIndex,
  type BattleSimulation,
  type Company,
  type FormationRuntimeState,
} from '@battlelab/simulation-core';
import { SurfaceType, blockAt } from '@battlelab/terrain';
import type {
  BreakCause,
  MemberAccounting,
  MissionRuleSummary,
  PermanentExitCause,
  TracePoint,
} from './types.js';

export const MAX_TRACE_POINTS = 24;
export const SUSTAINED_TICKS = 20;
export const MIN_CONTRIBUTION_WINDOW_TICKS = 240;
export const STALL_WINDOW_TICKS = 60;
export const BORDER_MARGIN_M = 10;
export const LOOP_REBREAK_WINDOW_TICKS = 240;
export const DEFAULT_MAX_TICKS = 12000;

export function summarizeMissionRule(sim: BattleSimulation): MissionRuleSummary {
  const m = sim.mission!.spec;
  const scoring = m.scoring ?? (m.kind === 'deathmatch' ? 'elimination' : 'objective');
  const durationSeconds = m.kind === 'deathmatch' ? 0 : m.seconds;
  let summary: string;
  switch (m.kind) {
    case 'occupation':
      summary = `Hold 3 of 4 wards for ${m.sustain}s (rev ${m.revision})`;
      break;
    case 'control':
      summary =
        scoring === 'cumulative'
          ? `Cumulative control points to ${m.sustain} pts (rev ${m.revision})`
          : `Continuous zone lead for ${m.sustain}s (rev ${m.revision})`;
      break;
    case 'plazas':
      summary =
        scoring === 'cumulative'
          ? `Cumulative four-square points to ${m.sustain} pts (rev ${m.revision})`
          : `Hold majority of squares for ${m.sustain}s (rev ${m.revision})`;
      break;
    case 'hold':
      summary = `Attacker sustain ${m.sustain}s lead before ${m.seconds}s deadline (rev ${m.revision})`;
      break;
    case 'deathmatch':
      summary = `Last side standing, no time limit (rev ${m.revision})`;
      break;
    case 'withdraw':
      summary = `Withdraw 60% of side 0 roster off-board (rev ${m.revision})`;
      break;
    case 'passage':
      summary = `Bring 50% of side 0 roster into destination zone (rev ${m.revision})`;
      break;
    case 'reinforce':
      summary = `Bring reserve majority into objective zone (rev ${m.revision})`;
      break;
    case 'escort':
      summary = `Escort active crew into objective zone (rev ${m.revision})`;
      break;
    default:
      summary = `${m.kind} (${scoring}, rev ${m.revision})`;
  }
  return {
    kind: m.kind,
    scoring,
    revision: m.revision ?? 0,
    sustain: m.sustain,
    durationSeconds,
    zonesCount: sim.mission!.current.score.zones.length,
    summary,
  };
}

export function inspectFormationMembers(
  sim: BattleSimulation,
  f: FormationRuntimeState,
  priorDeadOrWithdrawn: Set<number>,
): { accounting: MemberAccounting; liveIds: number[]; activeIds: number[]; routingIds: number[] } {
  let alive = 0;
  let routing = 0;
  let dying = 0;
  let dead = 0;
  let withdrawn = 0;
  const liveIds: number[] = [];
  const activeIds: number[] = [];
  const routingIds: number[] = [];
  const resurrectedIds: number[] = [];

  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    const life = unpackLifecycle(sim.identityPacked[i]);
    if (life === LifecycleState.ALIVE) {
      alive++;
      activeIds.push(i);
      liveIds.push(i);
      if (priorDeadOrWithdrawn.has(i)) resurrectedIds.push(i);
    } else if (life === LifecycleState.ROUTING) {
      routing++;
      routingIds.push(i);
      liveIds.push(i);
      if (priorDeadOrWithdrawn.has(i)) resurrectedIds.push(i);
    } else if (life === LifecycleState.DYING) {
      dying++;
      priorDeadOrWithdrawn.add(i);
    } else if (life === LifecycleState.DEAD) {
      dead++;
      priorDeadOrWithdrawn.add(i);
    } else if (life === LifecycleState.WITHDRAWN) {
      withdrawn++;
      priorDeadOrWithdrawn.add(i);
    }
  }

  const accountedTotal = alive + routing + dying + dead + withdrawn;
  return {
    accounting: {
      initialCount: f.initialCount,
      alive,
      routing,
      dying,
      dead,
      withdrawn,
      accountedTotal,
      conservationOk: accountedTotal === f.initialCount && resurrectedIds.length === 0,
      resurrectedIds,
    },
    liveIds,
    activeIds,
    routingIds,
  };
}

export function validateDestination(
  sim: BattleSimulation,
  f: FormationRuntimeState,
  x: number,
  z: number,
): { valid: boolean; issue: string | null } {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return { valid: false, issue: 'non-finite goal coordinates' };
  }
  const t = sim.terrain;
  if (Math.abs(x) > t.halfW || Math.abs(z) > t.halfD) {
    return {
      valid: false,
      issue: `goal (${x.toFixed(1)}, ${z.toFixed(1)}) outside board bounds ±${t.halfW}×±${t.halfD}`,
    };
  }
  if (t.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER) {
    return {
      valid: false,
      issue: `goal (${x.toFixed(1)}, ${z.toFixed(1)}) lies in deep water`,
    };
  }
  const pad = Math.min(2, Math.max(0.5, Math.min(f.width, f.depth) * 0.1));
  if (t.blocks.length && blockAt(t.blocks, x, z, pad)) {
    return {
      valid: false,
      issue: `goal (${x.toFixed(1)}, ${z.toFixed(1)}) lies inside an impassable block`,
    };
  }
  if (t.findFortificationHit(x, 0, z, 0.8)) {
    return {
      valid: false,
      issue: `goal (${x.toFixed(1)}, ${z.toFixed(1)}) hits an unbreached wall`,
    };
  }
  return { valid: true, issue: null };
}

export function distanceToBorder(sim: BattleSimulation, x: number, z: number): number {
  return Math.min(sim.terrain.halfW - Math.abs(x), sim.terrain.halfD - Math.abs(z));
}

export function countFormationInObjective(
  sim: BattleSimulation,
  f: FormationRuntimeState,
  g: Company,
): number {
  const s = sim.mission!.current;
  const zones = s.score.zones;
  if (!zones.length || f.isRouting) return 0;
  const isOccupation = sim.mission!.spec.kind === 'occupation';
  const a = sim.kinematicsA;
  let inside = 0;
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    if (unpackLifecycle(sim.identityPacked[i]) !== LifecycleState.ALIVE) continue;
    const x = a[i * 4];
    const z = a[i * 4 + 1];
    if (isOccupation) {
      const zi = wardIndex(x, z);
      const zone = zones[zi];
      if (zone && inZone(zone, x, z)) inside++;
    } else {
      for (const zone of zones) {
        if (inZone(zone, x, z)) {
          inside++;
          break;
        }
      }
    }
  }
  return inside > 0 ? inside : g.field?.inside ?? 0;
}

export function classifyPermanentExit(
  cause: BreakCause | null,
  reason: string,
  aliveCount: number,
): PermanentExitCause {
  if (aliveCount <= 0) return 'no_survivors';
  const r = reason.toLowerCase();
  if (r.includes('too few members') || r.includes('minimum rally strength')) return 'below_min_strength';
  if (r.includes('rally limit')) return 'rally_limit_reached';
  if (r.includes('retreat limit')) return 'retreat_timeout';
  if (r.includes('recovery window expired')) return 'recovery_expired';
  if (r.includes('interrupted') && r.includes('times')) return 'interrupted_max';
  if (cause === 'player') return 'player_leave';
  if (cause === 'scheduled') return 'scheduled_exit';
  if (cause === 'exhausted') return 'exhausted_role';
  return 'other';
}

export function appendBoundedTrace(
  trace: TracePoint[],
  point: TracePoint,
  pinnedTicks: Set<number>,
): void {
  if (trace.length && trace[trace.length - 1].tick === point.tick) {
    trace[trace.length - 1] = point;
    return;
  }
  trace.push(point);
  while (trace.length > MAX_TRACE_POINTS) {
    // Drop the oldest non-pinned interior point while preserving start, end, and lifecycle transitions.
    let dropIdx = -1;
    for (let i = 1; i < trace.length - 1; i++) {
      if (!pinnedTicks.has(trace[i].tick)) {
        dropIdx = i;
        break;
      }
    }
    if (dropIdx < 0) dropIdx = 1;
    trace.splice(dropIdx, 1);
  }
}

export function formatSmallestRerun(params: {
  boardId: string;
  mode: GameMode;
  seed: number;
  maxTicks?: number;
  playerGroup?: string | null;
  playerOrder?: Directive | null;
  playerTick?: number | null;
  checkpointTick?: number | null;
}): string {
  const parts = [
    'node --import tsx tools/neon-rally-return/cli.ts',
    `--board ${params.boardId}`,
    `--mode ${params.mode}`,
    `--seed ${params.seed}`,
  ];
  if (params.maxTicks !== undefined) parts.push(`--max-ticks ${params.maxTicks}`);
  if (params.playerGroup && params.playerOrder && params.playerTick !== null && params.playerTick !== undefined) {
    parts.push(`--player-group ${params.playerGroup}`);
    parts.push(`--player-order ${params.playerOrder}`);
    parts.push(`--player-tick ${params.playerTick}`);
  }
  if (params.checkpointTick !== null && params.checkpointTick !== undefined) {
    parts.push(`--checkpoint-tick ${params.checkpointTick}`);
  }
  return parts.join(' ');
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
