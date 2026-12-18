import { usesFieldTactics, RALLY_FIELD, RALLY_RULES_REVISION, type Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import {
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import { SurfaceType, blockAt } from '@battlelab/terrain';
import { assign } from './assignment.js';
import { note } from './fieldState.js';
import { distance2 } from './numeric.js';
import { wardNames } from './objective.js';
import { assembled, type Proposal } from './policy.js';
import { request } from './schedule.js';
import { record, type Company, type MissionState } from './state.js';

export const RALLY_REVISION = RALLY_RULES_REVISION;
export const MAX_RALLIES = 2;
export const MIN_RALLY_FRACTION = 0.12;
export const MIN_RETREAT_TICKS = 100; // 5.0 s
export const RETREAT_TIMEOUT_TICKS = 500; // 25.0 s
export const RECOVER_CALM_TICKS = 140; // 7.0 s uninterrupted calm
export const MAX_RECOVERY_WINDOW_TICKS = 840; // 42.0 s hard cap from break
export const REFORM_SETTLE_TICKS = 100; // 5.0 s rank dress window
export const REFORM_MIN_TICKS = 40; // 2.0 s minimum reform time
export const REJOIN_COOLDOWN_TICKS = 160; // 8.0 s anti-oscillation grace
export const SAFE_ENEMY_GAP = 24;
export const INTERRUPT_ENEMY_GAP = 16;
export const MAX_INTERRUPTS = 2;

export type RallyPhase = 'none' | 'retreating' | 'recovering' | 'reforming' | 'withdrawn';
export type BreakCause = 'losses' | 'pressure' | 'morale' | 'exhausted' | 'player' | 'scheduled';

export interface RallyState {
  phase: RallyPhase;
  cause: BreakCause | null;
  reason: string;
  brokenAt: number;
  recoverAt: number;
  reformedAt: number;
  rejoinedAt: number;
  withdrawnAt: number;
  calmTicks: number;
  interrupts: number;
  rallies: number;
  breaks: number;
  rejoins: number;
  lastBreakCount: number;
  targetX: number;
  targetZ: number;
  cooldownUntil: number;
}

export interface RallyCounts {
  broke: [number, number];
  recovering: [number, number];
  reforming: [number, number];
  returned: [number, number];
  withdrawn: [number, number];
}

export function rallyEnabled(m?: Pick<Mission, 'revision'>): boolean {
  return (m?.revision ?? 0) >= RALLY_REVISION;
}

export function minRallyPeople(initialCount: number): number {
  return Math.max(2, Math.ceil(initialCount * MIN_RALLY_FRACTION));
}

export function createRallyState(): RallyState {
  return {
    phase: 'none',
    cause: null,
    reason: '',
    brokenAt: -1,
    recoverAt: -1,
    reformedAt: -1,
    rejoinedAt: -1,
    withdrawnAt: -1,
    calmTicks: 0,
    interrupts: 0,
    rallies: 0,
    breaks: 0,
    rejoins: 0,
    lastBreakCount: 0,
    targetX: 0,
    targetZ: 0,
    cooldownUntil: 0,
  };
}

export function initialRallyCounts(): RallyCounts {
  return {
    broke: [0, 0],
    recovering: [0, 0],
    reforming: [0, 0],
    returned: [0, 0],
    withdrawn: [0, 0],
  };
}

export function isRecoveringOrReforming(g: Company): boolean {
  const p = g.rally?.phase;
  return p === 'retreating' || p === 'recovering' || p === 'reforming';
}

export function isBoundedRecoverable(g: Company, tick: number): boolean {
  const r = g.rally;
  if (!r) return false;
  if (r.phase !== 'retreating' && r.phase !== 'recovering' && r.phase !== 'reforming') return false;
  return r.brokenAt >= 0 && tick - r.brokenAt <= MAX_RECOVERY_WINDOW_TICKS + REFORM_SETTLE_TICKS;
}

export function rallyPhaseLabel(phase: RallyPhase): string {
  switch (phase) {
    case 'retreating':
      return 'Falling back to rally';
    case 'recovering':
      return 'Recovering at rally ground';
    case 'reforming':
      return 'Re-forming ranks';
    case 'withdrawn':
      return 'Permanently withdrawn';
    default:
      return 'Active';
  }
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

function isWalkableRallySpot(w: BattleSimulation, f: Group, x: number, z: number, margin: number): boolean {
  const t = w.terrain;
  if (Math.abs(x) > t.halfW - margin || Math.abs(z) > t.halfD - margin) return false;
  if (t.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER) return false;
  const pad = Math.min(6, Math.max(3, Math.min(f.width, f.depth) * 0.25));
  if (t.blocks.length && blockAt(t.blocks, x, z, pad)) return false;
  if (t.findFortificationHit(x, 0, z, pad)) return false;
  return true;
}

/** Pick a reachable, walkable on-board rally point behind the group toward its
 * home side, avoiding buildings, deep water, walls, and the board edge. */
export function findRallyPoint(
  w: BattleSimulation,
  f: Group,
  g: Company,
  deeper = false,
): { x: number; z: number } {
  const t = w.terrain;
  const margin = Math.min(t.halfW * 0.35, Math.max(18, Math.max(f.width, f.depth) * 0.55 + 10));
  const dir = Math.sign(g.homeZ - f.centroidZ) || Math.sign(g.homeZ) || (f.armyId === 0 ? 1 : -1);
  const pullback = deeper ? 62 : 42;

  let baseX = f.centroidX * 0.4 + g.homeX * 0.6;
  let baseZ = f.centroidZ + dir * pullback;

  if (t.enclosure && t.insideFort(g.homeX, g.homeZ)) {
    const minX = -t.enclosure.halfSpan + Math.min(margin, 20);
    const maxX = t.enclosure.halfSpan - Math.min(margin, 20);
    const minZ = t.enclosure.rearZ + Math.max(16, f.depth * 0.5 + 8);
    const maxZ = t.fortLineZ - Math.max(16, f.depth * 0.5 + 8);
    baseX = clamp(baseX, minX, maxX);
    baseZ = clamp(Math.min(baseZ, g.homeZ), Math.min(minZ, maxZ), Math.max(minZ, maxZ));
  } else {
    // Stay on the home side of any river if home is across it or we are already on the home bank.
    if (t.hasRiver) {
      const homeBank = Math.sign(g.homeZ - t.getRiverCenterZ(g.homeX)) || dir;
      const rz = t.getRiverCenterZ(baseX);
      if ((baseZ - rz) * homeBank < t.riverHalfWidth + 14) {
        baseZ = rz + homeBank * (t.riverHalfWidth + Math.max(16, f.depth * 0.5 + 8));
      }
    }
    baseX = clamp(baseX, -t.halfW + margin, t.halfW - margin);
    baseZ = clamp(baseZ, -t.halfD + margin, t.halfD - margin);
  }

  const offsets: ReadonlyArray<[number, number]> = [
    [0, 0],
    [14, 0],
    [-14, 0],
    [0, dir * 14],
    [18, dir * 12],
    [-18, dir * 12],
    [28, 0],
    [-28, 0],
    [0, -dir * 12],
    [g.homeX - baseX, g.homeZ - baseZ],
  ];

  let fallback: { x: number; z: number } | null = null;
  for (const [dx, dz] of offsets) {
    const cx = clamp(baseX + dx, -t.halfW + margin, t.halfW - margin);
    const cz = clamp(baseZ + dz, -t.halfD + margin, t.halfD - margin);
    if (!isWalkableRallySpot(w, f, cx, cz, margin)) continue;
    if (!fallback) fallback = { x: cx, z: cz };
    if (t.barrierTime(f.centroidX, f.centroidZ, cx, cz, 2) === Infinity) {
      return { x: cx, z: cz };
    }
  }
  return (
    fallback ?? {
      x: clamp(g.homeX, -t.halfW + margin, t.halfW - margin),
      z: clamp(g.homeZ, -t.halfD + margin, t.halfD - margin),
    }
  );
}

function nearestActiveEnemyDistance(w: BattleSimulation, f: Group, active?: readonly boolean[]): number {
  let best = Infinity;
  for (const other of w.formations) {
    if (other.armyId === f.armyId) continue;
    if (active ? !active[other.index] : !other.aliveCount || other.isRouting) continue;
    const d = distance2(other.centroidX - f.centroidX, other.centroidZ - f.centroidZ);
    if (d < best) best = d;
  }
  return best;
}

function classifyBreakCause(p: Proposal, source: 'player' | 'policy'): BreakCause {
  if (source === 'player') return 'player';
  // Explanatory copy may change or be localized. Only the typed decision
  // distinguishes an exit from an involuntary break.
  return p.breakCause ?? 'losses';
}

function makePermanentWithdrawal(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  g: Company,
  cause: BreakCause,
  detail: string,
): void {
  const r = g.rally ?? (g.rally = createRallyState());
  const wasWithdrawn = r.phase === 'withdrawn';
  r.phase = 'withdrawn';
  r.cause = cause;
  r.reason = detail;
  if (r.withdrawnAt < 0) r.withdrawnAt = w.tick;
  g.intent = 'leave';
  g.reason = detail;
  g.contact = null;
  f.targetFormationIdx = -1;
  f.isRouting = true;
  f.moraleBand = 'routing';
  f.movement.trace = [];
  f.movement.traceTick = -1;
  f.movement.gateSide = 0;
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    if (unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE) {
      w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.ROUTING);
    }
  }
  if (!wasWithdrawn) {
    if (s.rallyCounts) s.rallyCounts.withdrawn[f.armyId]++;
    record(s, w.tick, f.index, 'rally', 'Permanently withdrew · ' + detail);
    if (s.command) note(s, w.tick, f.index, 'setback', 'Permanently withdrew · ' + detail);
  }
}

/** Enter either a recoverable retreat to an on-board rally point or an
 * immediate permanent withdrawal (for player/scheduled/exhausted/shattered). */
export function beginBreakOrWithdraw(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  g: Company,
  p: Proposal,
  source: 'player' | 'policy',
): void {
  const r = g.rally ?? (g.rally = createRallyState());
  const cause = classifyBreakCause(p, source);

  // Clear passage reservation so retreating groups never block a gate/bridge queue.
  if (g.field?.passage) g.field.passage = null;
  if (g.field) {
    g.field.leg = null;
    g.field.maneuver = null;
    g.field.station = null;
  }

  const minPeople = minRallyPeople(f.initialCount);
  if (cause === 'player' || cause === 'scheduled' || cause === 'exhausted') {
    makePermanentWithdrawal(w, s, f, g, cause, p.reason);
    return;
  }
  if (f.aliveCount < minPeople) {
    makePermanentWithdrawal(
      w,
      s,
      f,
      g,
      'losses',
      'Too few members remain to rally (' + f.aliveCount + ' of ' + f.initialCount + ')',
    );
    return;
  }
  if (r.rallies >= MAX_RALLIES) {
    makePermanentWithdrawal(w, s, f, g, cause, 'Rally limit reached after ' + r.rallies + ' prior rallies');
    return;
  }

  const spot = findRallyPoint(w, f, g, false);
  r.phase = 'retreating';
  g.intent = 'leave';
  f.movement.trace = [];
  f.movement.traceTick = -1;
  f.movement.gateSide = 0;
  r.cause = cause;
  r.reason = p.reason;
  r.brokenAt = w.tick;
  r.recoverAt = -1;
  r.reformedAt = -1;
  r.calmTicks = 0;
  r.interrupts = 0;
  r.breaks++;
  r.lastBreakCount = f.aliveCount;
  r.targetX = spot.x;
  r.targetZ = spot.z;

  if (s.rallyCounts) s.rallyCounts.broke[f.armyId]++;
  const causeText =
    cause === 'pressure' || cause === 'morale' ? 'Broke under pressure' : 'Broke after heavy losses';
  g.reason = causeText + ' · falling back to rally';
  record(s, w.tick, f.index, 'rally', causeText + ' · ' + f.aliveCount + ' falling back to rally');
  if (s.command) note(s, w.tick, f.index, 'setback', causeText + ' · falling back to rally');
}

/** Give a newly rejoined group a legal, useful role under current commander orders. */
function reassignRejoinedGroup(w: BattleSimulation, s: MissionState, m: Mission, f: Group, g: Company): void {
  g.retry = null;
  g.stuck = false;
  g.waits = 0;
  g.released = true;

  if (g.field) {
    g.field.nextReport = w.tick;
    g.field.handedOver = false;
    g.field.leg = null;
    g.field.maneuver = null;
    g.field.station = null;

    if (m.kind === 'occupation') {
      // Pick the highest-priority ward for this side: enemy-held > contested > uncovered > nearest.
      let bestPost = g.post;
      let bestScore = -Infinity;
      for (const [post, zone] of s.score.zones.entries()) {
        const wg = zone.ward?.groups;
        const enemyOnly = wg ? wg[1 - f.armyId] > 0 && wg[f.armyId] === 0 : false;
        const contested = wg ? wg[0] > 0 && wg[1] > 0 : false;
        const empty = wg ? wg[0] === 0 && wg[1] === 0 : false;
        const dist = distance2(f.centroidX - zone.x, f.centroidZ - zone.z);
        const val = (enemyOnly ? 300 : contested ? 240 : empty ? 180 : 80) - dist * 0.4;
        if (val > bestScore) {
          bestScore = val;
          bestPost = post;
        }
      }
      const zone = s.score.zones[bestPost];
      g.post = bestPost;
      assign(w, s, f, {
        task: 'secure',
        partner: -1,
        x: zone.x,
        z: zone.z,
        tick: w.tick,
        reason: 'Rejoined play · move to ' + wardNames[bestPost],
      });
      note(s, w.tick, f.index, 'revision', 'Rejoined play · assigned to ' + wardNames[bestPost]);
    } else {
      const zone = s.score.zones[g.post] ?? s.score.zones[0];
      const task = g.profile.rider
        ? 'wing'
        : g.profile.stock && g.tokens > 0 && g.profile.role !== 'team'
          ? 'support'
          : 'secure';
      const tx = zone ? zone.x + g.lane * zone.radius * 0.45 : g.goalX;
      const tz = zone ? zone.z + (f.armyId === 0 ? 1 : -1) * zone.radius * 0.2 : g.goalZ;
      assign(w, s, f, {
        task,
        partner: -1,
        x: tx,
        z: tz,
        tick: w.tick,
        reason: 'Rejoined play after rally',
      });
      note(s, w.tick, f.index, 'revision', 'Rejoined play · ' + task + ' assignment');
    }
  } else {
    g.intent = 'join';
    g.since = w.tick;
    g.until = w.tick + 30;
    g.reason = 'Rejoined play after rally';
    request(s.queue, f.index, w.tick);
  }
}

/** Step the shared rally-and-rejoin state machine once per tick for all groups.
 * Preserves member identity, stock, losses, and stamina — zero resurrection. */
export function stepRally(w: BattleSimulation, m: Mission, s: MissionState): void {
  if (!rallyEnabled(m) || w.winnerArmyId >= 0) return;

  // Reforming can turn a routing enemy into an active threat within this loop.
  // On the new field a change takes effect for both armies on the next tick.
  // No positions, targets or hidden information are added to command views.
  const active =
    (m.commandRules === RALLY_FIELD || usesFieldTactics(m.commandRules)) &&
    s.groups.some((g) => g.rally?.phase === 'retreating' || g.rally?.phase === 'recovering')
      ? w.formations.map((other) => other.aliveCount > 0 && !other.isRouting)
      : undefined;
  for (const f of w.formations) {
    const g = s.groups[f.index];
    const r = g.rally;
    if (!r || r.phase === 'none' || r.phase === 'withdrawn') continue;

    if (!f.aliveCount) {
      r.phase = 'withdrawn';
      if (r.withdrawnAt < 0) r.withdrawnAt = w.tick;
      continue;
    }

    const minPeople = minRallyPeople(f.initialCount);
    if (f.aliveCount < minPeople) {
      makePermanentWithdrawal(
        w,
        s,
        f,
        g,
        'losses',
        'Dropped below minimum rally strength (' + f.aliveCount + ' remaining)',
      );
      continue;
    }

    const elapsed = w.tick - r.brokenAt;
    const pressured = g.pressureUntil > w.tick;
    const enemyGap = nearestActiveEnemyDistance(w, f, active);

    if (r.phase === 'retreating') {
      if (elapsed >= RETREAT_TIMEOUT_TICKS) {
        makePermanentWithdrawal(
          w,
          s,
          f,
          g,
          r.cause ?? 'pressure',
          'Unable to break contact before retreat limit',
        );
        continue;
      }
      const distToTarget = distance2(f.centroidX - r.targetX, f.centroidZ - r.targetZ);
      const arrived = distToTarget <= Math.max(14, f.depth * 0.8);
      const safeLull = !pressured && enemyGap >= SAFE_ENEMY_GAP;
      if (elapsed >= MIN_RETREAT_TICKS && safeLull && (arrived || elapsed >= MIN_RETREAT_TICKS + 80)) {
        r.phase = 'recovering';
        r.recoverAt = w.tick;
        r.calmTicks = 0;
        r.targetX = f.centroidX;
        r.targetZ = f.centroidZ;
        g.reason = 'Recovering cohesion and energy at rally ground';
        record(s, w.tick, f.index, 'rally', 'Reached rally ground · ' + f.aliveCount + ' recovering');
      }
      continue;
    }

    if (r.phase === 'recovering') {
      if (elapsed >= MAX_RECOVERY_WINDOW_TICKS) {
        makePermanentWithdrawal(w, s, f, g, r.cause ?? 'pressure', 'Recovery window expired');
        continue;
      }
      if (pressured || enemyGap < INTERRUPT_ENEMY_GAP) {
        r.interrupts++;
        r.calmTicks = 0;
        if (r.interrupts >= MAX_INTERRUPTS) {
          makePermanentWithdrawal(
            w,
            s,
            f,
            g,
            'pressure',
            'Recovery interrupted ' + r.interrupts + ' times under pressure',
          );
        } else {
          const deeper = findRallyPoint(w, f, g, true);
          r.phase = 'retreating';
          r.targetX = deeper.x;
          r.targetZ = deeper.z;
          g.reason = 'Recovery interrupted · falling further back';
          record(s, w.tick, f.index, 'rally', 'Recovery interrupted under pressure · pulling further back');
        }
        continue;
      }

      // Calm lull: restore stamina, strain, and stress gradually with elapsed time.
      r.calmTicks++;
      if (w.tick % 5 === 0) {
        g.strain = Math.max(0, g.strain - 0.032);
        if (g.field) g.field.stress = Math.max(0, g.field.stress - 0.045);
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
          if (unpackLifecycle(w.identityPacked[i]) === LifecycleState.ROUTING) {
            w.stamina[i] = Math.min(1, w.stamina[i] + 0.025);
          }
        }
      }

      const stressOk = !g.field || g.field.stress < 0.32;
      if (r.calmTicks >= RECOVER_CALM_TICKS && f.avgStamina >= 0.28 && g.strain < 0.45 && stressOk) {
        r.phase = 'reforming';
        r.reformedAt = w.tick;
        r.rallies++;
        f.isRouting = false;
        f.routingCount = 0;
        f.moraleBand = 'shaken';
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
          if (unpackLifecycle(w.identityPacked[i]) === LifecycleState.ROUTING) {
            w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.ALIVE);
          }
        }
        g.intent = 'reform';
        g.since = w.tick;
        g.until = w.tick + REFORM_MIN_TICKS;
        g.reason = 'Re-forming ranks after rally';
        g.reformAfter = 0;
        f.movement.trace = [];
        f.movement.traceTick = -1;
        f.movement.gateSide = 0;
        record(
          s,
          w.tick,
          f.index,
          'rally',
          'Rallied and re-forming · ' + f.aliveCount + ' members dressing ranks',
        );
      }
      continue;
    }

    if (r.phase === 'reforming') {
      const reformAge = w.tick - r.reformedAt;
      // If hit hard and morale collapses again during reform, handle second break cleanly.
      if (pressured && f.morale <= -11 && reformAge >= 20) {
        if (r.rallies >= MAX_RALLIES) {
          makePermanentWithdrawal(w, s, f, g, 'pressure', 'Broke again during re-form at rally limit');
        } else {
          beginBreakOrWithdraw(
            w,
            s,
            f,
            g,
            {
              order: 'leave',
              breakCause: 'pressure',
              reason: 'Broke again under pressure while re-forming',
              tick: w.tick,
            },
            'policy',
          );
          f.isRouting = true;
          f.moraleBand = 'routing';
          for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
            if (unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE) {
              w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.ROUTING);
            }
          }
        }
        continue;
      }

      const dressed = assembled({ cohesion: f.cohesion, slotError: f.movement.mismatch });
      if ((reformAge >= REFORM_MIN_TICKS && dressed) || reformAge >= REFORM_SETTLE_TICKS) {
        r.phase = 'none';
        r.rejoinedAt = w.tick;
        r.rejoins++;
        r.cooldownUntil = w.tick + REJOIN_COOLDOWN_TICKS;
        if (s.rallyCounts) s.rallyCounts.returned[f.armyId]++;
        reassignRejoinedGroup(w, s, m, f, g);
        record(
          s,
          w.tick,
          f.index,
          'rally',
          'Rejoined play · ' + f.aliveCount + ' members under new assignment',
        );
      }
    }
  }
}

export function refreshLiveRallyCounts(w: BattleSimulation, s: MissionState): [number, number] {
  const recoverable: [number, number] = [0, 0];
  if (s.rallyCounts) {
    s.rallyCounts.recovering[0] = s.rallyCounts.recovering[1] = 0;
    s.rallyCounts.reforming[0] = s.rallyCounts.reforming[1] = 0;
  }
  for (const f of w.formations) {
    if (!f.aliveCount) continue;
    const g = s.groups[f.index];
    const p = g.rally?.phase;
    if (p === 'retreating' || p === 'recovering') {
      if (s.rallyCounts) s.rallyCounts.recovering[f.armyId]++;
      if (isBoundedRecoverable(g, w.tick)) recoverable[f.armyId]++;
    } else if (p === 'reforming') {
      if (s.rallyCounts) s.rallyCounts.reforming[f.armyId]++;
      if (isBoundedRecoverable(g, w.tick)) recoverable[f.armyId]++;
    }
  }
  return recoverable;
}
