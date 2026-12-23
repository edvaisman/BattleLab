import type { ArmyId, ConvoyLiveMissionConfig, ConvoyPhase, Directive } from '@battlelab/scenario-schema';
import { distance2 } from '../../v3/numeric.js';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { LifecycleState, unpackLifecycle } from '../../types.js';

export type ConvoyRole = 'wagon' | 'rearguard' | 'escort' | 'raider';

export type ConvoyOutcome = 'PENDING' | 'ESCORT_VICTORY' | 'RAIDER_VICTORY' | 'DRAW';

export type ConvoySignalKind =
  | 'PHASE_CHANGE'
  | 'WAGON_CLEARED'
  | 'WAGON_LOST'
  | 'REAR_GUARD_HOLD'
  | 'ORDER_ISSUED'
  | 'EVAC_GROUP'
  | 'OUTCOME';

export interface ConvoyVisibleSignal {
  tick: number;
  kind: ConvoySignalKind;
  message: string;
  groupId?: string;
}

export interface ConvoyGroupTelemetry {
  formationId: string;
  armyId: ArmyId;
  role: ConvoyRole;
  initialCount: number;
  aliveCount: number;
  casualties: number;
  ammoInitial: number;
  ammoRemaining: number;
  ammoSpent: number;
  centroidX: number;
  centroidZ: number;
  distanceMoved: number;
  clearedCorridor: boolean;
  evacuated: boolean;
  beyondGate: number;
  beyondExit: number;
  guarding: number;
  currentOrder: Directive | null;
  lastOrderTick: number | null;
}

export interface ConvoyPlayerOverride {
  tick: number;
  groupId: string;
  order: Directive;
  seat: ArmyId;
}

export interface ConvoyLiveState {
  version: 'convoy-live-v1';
  phase: ConvoyPhase;
  phaseChangedTick: number;
  tick: number;
  clearedGroupIds: string[];
  lostGroupIds: string[];
  evacuatedGroupIds: string[];
  lastWagonClearedTick: number | null;
  rearGuardHoldStartTick: number | null;
  rearGuardHoldTicks: number;
  totalDistanceMoved: [number, number];
  totalCasualties: [number, number];
  totalAmmoInitial: [number, number];
  totalAmmoRemaining: [number, number];
  totalAmmoSpent: [number, number];
  ordersReceived: number;
  lastSyncedOrderCount: number;
  playerOverrides: ConvoyPlayerOverride[];
  outcome: ConvoyOutcome;
  outcomeReason: string;
  signals: ConvoyVisibleSignal[];
  groups: ConvoyGroupTelemetry[];
  prevCentroids: Array<{ x: number; z: number }>;
}

const MAX_SIGNALS = 128;

function pushSignal(
  state: ConvoyLiveState,
  tick: number,
  kind: ConvoySignalKind,
  message: string,
  groupId?: string,
): void {
  if (state.signals.length >= MAX_SIGNALS) state.signals.shift();
  state.signals.push(groupId ? { tick, kind, message, groupId } : { tick, kind, message });
}

function sumAliveAmmo(w: BattleSimulation, startIdx: number, count: number): number {
  let total = 0;
  const end = startIdx + count;
  for (let i = startIdx; i < end; i++) {
    if (unpackLifecycle(w.identityPacked[i]) <= LifecycleState.ROUTING) {
      total += w.ammo[i];
    }
  }
  return total;
}

function roleForFormation(config: ConvoyLiveMissionConfig, armyId: ArmyId, formationId: string): ConvoyRole {
  if (armyId === config.raiderArmyId) return 'raider';
  if (config.wagonGroupIds.includes(formationId)) return 'wagon';
  if (config.rearGuardGroupIds.includes(formationId)) return 'rearguard';
  return 'escort';
}

function createInitialState(w: BattleSimulation, config: ConvoyLiveMissionConfig): ConvoyLiveState {
  const totalAmmoInitial: [number, number] = [0, 0];
  const groups: ConvoyGroupTelemetry[] = [];
  const prevCentroids: Array<{ x: number; z: number }> = [];

  for (const f of w.formations) {
    const ammoInitial = sumAliveAmmo(w, f.startAgentIdx, f.initialCount);
    totalAmmoInitial[f.armyId] += ammoInitial;
    groups.push({
      formationId: f.id,
      armyId: f.armyId,
      role: roleForFormation(config, f.armyId, f.id),
      initialCount: f.initialCount,
      aliveCount: f.aliveCount,
      casualties: Math.max(0, f.initialCount - f.aliveCount),
      ammoInitial,
      ammoRemaining: ammoInitial,
      ammoSpent: 0,
      centroidX: f.centroidX,
      centroidZ: f.centroidZ,
      distanceMoved: 0,
      clearedCorridor: false,
      evacuated: false,
      beyondGate: 0,
      beyondExit: 0,
      guarding: 0,
      currentOrder: null,
      lastOrderTick: null,
    });
    prevCentroids.push({ x: f.centroidX, z: f.centroidZ });
  }

  return {
    version: 'convoy-live-v1',
    phase: 'KEEP_ROAD_OPEN',
    phaseChangedTick: 0,
    tick: 0,
    clearedGroupIds: [],
    lostGroupIds: [],
    evacuatedGroupIds: [],
    lastWagonClearedTick: null,
    rearGuardHoldStartTick: null,
    rearGuardHoldTicks: 0,
    totalDistanceMoved: [0, 0],
    totalCasualties: [0, 0],
    totalAmmoInitial,
    totalAmmoRemaining: [totalAmmoInitial[0], totalAmmoInitial[1]],
    totalAmmoSpent: [0, 0],
    ordersReceived: 0,
    lastSyncedOrderCount: 0,
    playerOverrides: [],
    outcome: 'PENDING',
    outcomeReason: '',
    signals: [
      {
        tick: 0,
        kind: 'PHASE_CHANGE',
        message: 'Bring ' + config.requiredClearedGroups + ' supply columns across the river.',
      },
    ],
    groups,
    prevCentroids,
  };
}

/** The same spatial and lifecycle rules govern adjudication and restore.
 * Only the physics buffers and the mission roster are authoritative. */
export function measureConvoyGroup(
  w: BattleSimulation,
  data: Pick<BattleSimulation, 'ammo' | 'identityPacked' | 'kinematicsA'>,
  i: number,
  routing: boolean,
  cfg: ConvoyLiveMissionConfig,
) {
  const f = w.formations[i];
  // Read the completed tick, including losses since the last formation
  // review. A routing soldier cannot deliver supplies or hold a bank.
  let alive = 0,
    dead = 0,
    ammoNow = 0,
    unspent = 0;
  let beyondGate = 0,
    beyondExit = 0,
    guarding = 0;
  const c = cfg.corridor;
  for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++) {
    const life = unpackLifecycle(data.identityPacked[j]);
    unspent += data.ammo[j];
    if (life === LifecycleState.DYING || life === LifecycleState.DEAD) dead++;
    if (life > LifecycleState.ROUTING) continue;
    alive++;
    ammoNow += data.ammo[j];
    if (life !== LifecycleState.ALIVE || routing || f.armyId !== cfg.escortArmyId) continue;
    const x = data.kinematicsA[4 * j],
      z = data.kinematicsA[4 * j + 1];
    // A map line on a bend may cut the bridge itself. Supply and
    // withdrawal only count when the soldier is on dry land beyond it.
    const center = w.terrain.getRiverCenterZ(x);
    const across = z < center - w.terrain.riverHalfWidth;
    if (across && z <= cfg.evacLineZ) beyondExit++;
    if (Math.abs(x - c.x) > c.halfWidth) continue;
    if (across && z <= c.zMin) beyondGate++;
    if (z > center + w.terrain.riverHalfWidth && z >= c.zMax && z <= c.zMax + 62) guarding++;
  }

  return { alive, dead, ammoNow, unspent, beyondGate, beyondExit, guarding };
}

export class LiveConvoyRules {
  current: ConvoyLiveState;
  readonly config: ConvoyLiveMissionConfig;

  constructor(w: BattleSimulation, config: ConvoyLiveMissionConfig) {
    this.config = config;
    this.current = createInitialState(w, config);
  }

  snapshot(): ConvoyLiveState {
    return structuredClone(this.current);
  }

  restore(state: ConvoyLiveState): void {
    this.current = structuredClone(state);
  }

  /**
   * Issues a legal command-v1 directive through MissionRules.queue()
   * and records the player override in snapshot-safe telemetry.
   */
  issuePlayerOrder(w: BattleSimulation, formationIndex: number, order: Directive): boolean {
    const f = w.formations[formationIndex];
    if (!f || !w.mission) return false;
    // Both the player and a portable replay use the same delivery path.
    return w.mission.queue(w, formationIndex, order);
  }

  step(w: BattleSimulation): void {
    const s = this.current;
    const cfg = this.config;
    s.tick = w.tick;

    // 1. Sync newly delivered command-v1 orders from MissionRules (single authority tree)
    if (w.mission) {
      const orders = w.mission.spec.orders;
      const delivered = w.mission.current.delivered;
      if (delivered > s.lastSyncedOrderCount) {
        for (let i = s.lastSyncedOrderCount; i < delivered && i < orders.length; i++) {
          const item = orders[i];
          const g = s.groups.find((gr) => gr.formationId === item.group);
          if (g) {
            g.currentOrder = item.order;
            g.lastOrderTick = item.tick;
            s.playerOverrides.push({
              tick: item.tick,
              groupId: item.group,
              order: item.order,
              seat: g.armyId,
            });
            pushSignal(
              s,
              item.tick,
              'ORDER_ISSUED',
              'Order delivered to ' + item.group + ' · ' + item.order,
              item.group,
            );
          }
          s.ordersReceived++;
        }
        s.lastSyncedOrderCount = delivered;
      }
    }

    // 2. Read actual formation positions, headcounts, casualties, and ammo
    const casualties: [number, number] = [0, 0];
    const ammoRemaining: [number, number] = [0, 0];
    const distMoved: [number, number] = [0, 0];

    for (let i = 0; i < w.formations.length; i++) {
      const f = w.formations[i];
      const g = s.groups[i];
      const prev = s.prevCentroids[i];

      const { alive, dead, ammoNow, unspent, beyondGate, beyondExit, guarding } = measureConvoyGroup(
        w,
        w,
        i,
        f.isRouting,
        cfg,
      );
      g.beyondGate = beyondGate;
      g.beyondExit = beyondExit;
      g.guarding = guarding;
      if (alive > 0) {
        const dx = f.centroidX - prev.x;
        const dz = f.centroidZ - prev.z;
        const stepDist = distance2(dx, dz);
        if (Number.isFinite(stepDist) && stepDist < 50) {
          g.distanceMoved += stepDist;
        }
        prev.x = f.centroidX;
        prev.z = f.centroidZ;
      }

      g.aliveCount = alive;
      g.casualties = dead;
      g.ammoRemaining = ammoNow;
      g.ammoSpent = Math.max(0, g.ammoInitial - unspent);
      g.centroidX = f.centroidX;
      g.centroidZ = f.centroidZ;

      casualties[f.armyId] += dead;
      ammoRemaining[f.armyId] += ammoNow;
      distMoved[f.armyId] += g.distanceMoved;

      if (g.role === 'wagon' && !g.clearedCorridor && !s.lostGroupIds.includes(f.id)) {
        const needed = Math.ceil(g.initialCount * cfg.minSurvivingToClear);
        if (alive < needed) {
          s.lostGroupIds.push(f.id);
          pushSignal(s, w.tick, 'WAGON_LOST', f.name + ' no longer has enough carriers.', f.id);
        } else if (g.beyondGate >= Math.max(needed, Math.floor(alive / 2) + 1)) {
          g.clearedCorridor = true;
          s.clearedGroupIds.push(f.id);
          s.lastWagonClearedTick = w.tick;
          pushSignal(
            s,
            w.tick,
            'WAGON_CLEARED',
            f.name + ' crossed with ' + g.beyondGate + ' carriers.',
            f.id,
          );
        }
      }
    }
    s.totalCasualties = casualties;
    s.totalAmmoRemaining = ammoRemaining;
    s.totalAmmoSpent = [0, 0];
    for (const g of s.groups) s.totalAmmoSpent[g.armyId] += g.ammoSpent;
    s.totalDistanceMoved = distMoved;
    if (s.phase === 'COMPLETE') return;
    const guards = s.groups.filter((g) => g.role === 'rearguard');
    const viable = (g: ConvoyGroupTelemetry) =>
      g.aliveCount >= Math.ceil(g.initialCount * cfg.minSurvivingToClear);
    if (
      cfg.wagonGroupIds.length - s.lostGroupIds.length < cfg.requiredClearedGroups ||
      !guards.some(viable)
    ) {
      this.finish(w, 'RAIDER_VICTORY', 'The escort lost a required column or its rear guard.');
      return;
    }
    if (s.phase === 'KEEP_ROAD_OPEN' && s.clearedGroupIds.length >= cfg.requiredClearedGroups) {
      s.phase = 'REAR_GUARD_HOLD';
      s.phaseChangedTick = w.tick;
      pushSignal(s, w.tick, 'REAR_GUARD_HOLD', 'Supplies across. Hold the near bank before withdrawing.');
    }
    if (s.phase === 'REAR_GUARD_HOLD') {
      const covering = guards.some((g) => viable(g) && g.guarding > g.aliveCount / 2);
      if (covering) {
        s.rearGuardHoldStartTick ??= w.tick;
        s.rearGuardHoldTicks = w.tick - s.rearGuardHoldStartTick + 1;
      } else {
        s.rearGuardHoldStartTick = null;
        s.rearGuardHoldTicks = 0;
      }
      if (s.rearGuardHoldTicks >= cfg.rearGuardHoldMinTicks) {
        s.phase = 'WITHDRAW_EVAC';
        s.phaseChangedTick = w.tick;
        pushSignal(
          s,
          w.tick,
          'PHASE_CHANGE',
          'Road secure. Bring every surviving group to the evacuation line.',
        );
      }
    } else if (s.phase === 'WITHDRAW_EVAC') {
      const survivors = s.groups.filter((g) => g.armyId === cfg.escortArmyId && g.aliveCount);
      // No permanent evacuation credit while people remain in the fight.
      for (const g of s.groups) {
        const out = g.armyId === cfg.escortArmyId && g.beyondExit > g.aliveCount / 2;
        if (out && !g.evacuated)
          pushSignal(
            s,
            w.tick,
            'EVAC_GROUP',
            w.formations[s.groups.indexOf(g)].name + ' reached safety.',
            g.formationId,
          );
        g.evacuated = out;
      }
      s.evacuatedGroupIds = survivors.filter((g) => g.evacuated).map((g) => g.formationId);
      if (survivors.length && survivors.every((g) => g.evacuated)) {
        this.finish(w, 'ESCORT_VICTORY', 'The convoy crossed under cover and the survivors reached safety.');
        return;
      }
    }
    if (w.tick >= cfg.maxTicks)
      this.finish(w, 'RAIDER_VICTORY', 'The raiders delayed the convoy beyond its deadline.');
  }

  private finish(w: BattleSimulation, outcome: 'ESCORT_VICTORY' | 'RAIDER_VICTORY', reason: string) {
    const s = this.current;
    const score = w.mission!.current.score;
    const win = outcome === 'ESCORT_VICTORY';
    score.winner = win ? this.config.escortArmyId : this.config.raiderArmyId;
    score.reason = win ? 'convoy-home' : w.tick >= this.config.maxTicks ? 'convoy-time' : 'convoy-lost';
    s.phase = 'COMPLETE';
    s.phaseChangedTick = w.tick;
    s.outcome = outcome;
    s.outcomeReason = reason;
    pushSignal(s, w.tick, 'OUTCOME', reason);
  }
}
