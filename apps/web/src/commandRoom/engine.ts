import { arenaObjectives, arenaScore, arenaOpponent, fieldLabels, arenaNames } from './arena.js';
import { routeFor, sessionTheater } from './routing.js';
import { createMission, type MissionId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { buildD142ArenaScenario } from '../../../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import {
  assertSeedInRange,
  classifySeedPartition,
  exportCampaignToken,
  exportChallengeCode,
  importCampaignToken,
  importChallengeCode,
  type CommandRoomMissionId,
} from './challenge.js';
import {
  advanceCampaignState,
  ASHFORD_ENGAGEMENTS,
  computeCampaignDigest,
  createInitialCampaignState,
  createInitialPuzzleState,
  createInitialRescueState,
  getEngagementById,
  stepRescueState,
  SURPRISE_PUZZLES,
} from './modes.js';
import {
  exportCheckpointJson,
  verifyCheckpointJson,
} from './checkpoint.js';
import {
  exportAarJson as encodeAarJson,
  exportAarMarkdown as encodeAarMarkdown,
  verifyAarJson,
} from './aarExport.js';
import { computeTacticalHeatmap, HEATMAP_LAYERS } from './heatmap.js';
import {
  appendReplayFrame,
  buildReplayHudState,
  clampReplayIndex,
  getReplayFrameSnapshot,
} from './replay.js';
import {
  createDistilledV3Memory,
  createNeuralNemesisMemory,
  decideAttentionV2,
  decideAttentionV3,
  decideDistilledV3,
  decideNeuralNemesis,
  decideRulesBaseline,
  evaluateMlpRefusalGateV4,
  evaluateRulesRefusalGate,
  resolveTheaterMetaRouter,
  resolveTheaterMetaRouterV2,
  resolveTheaterMetaRouterV3Hybrid,
  resolveTheaterMetaRouterV4,
  type D84Theater,
  type DistilledV3Memory,
  type NemesisFogObservation,
  type NeuralNemesisMemory,
} from './neuralModels.js';
import {
  COMMAND_ROOM_MODES,
  INTENT_PLANS,
  PLAYBACK_SPEEDS,
  SEED_DEFAULT,
  TRUE_SYMMETRIC_ARENA_IDS,
  type AarExportBundle,
  type AarReport,
  type AiDoctrine,
  type CampaignHudState,
  type CheckpointCommand,
  type CheckpointPayload,
  type CombinedOpsSubsystemConfig,
  type CombinedOpsSubsystemKey,
  type CombinedOpsTelemetry,
  type CommandRoomMode,
  type CommandRoomState,
  type DatedMessage,
  type EqualTimeComparison,
  type EqualTimeSideSnapshot,
  FIELD_ORDERS, type FieldOrder,
  type FogSnapshot,
  type HeatmapLayer,
  type IntentPlanId,
  type NeuralDecisionRecord,
  type ObjectiveMarker,
  type PlaybackSpeed,
  type PuzzleChoiceId,
  type PuzzleHudState,
  type PuzzleId,
  type RefusalEventRecord,
  type RefusalGateMode,
  type ReplayFrame,
  type RescueHudState,
  type ResolvedDoctrineId,
  type SideSummaryView,
  type SymmetryTelemetryState,
  type TacticalHeatmapGrid,
  type TrueSymmetricArenaId,
  type UnitMarker,
  type Waypoint,
} from './types.js';

export const FIXED_STEP_DT = 0.05;
export const DEFAULT_DECISION_STEP_TICKS = 20;
const BASE_DATE_MS = Date.UTC(2026, 11, 24, 8, 0, 0); // 2026-12-24T08:00:00Z
const MAX_MESSAGES = 80;

export interface CommandRoomOptions {
  mode?: CommandRoomMode;
  seed?: number;
  missionId?: CommandRoomMissionId;
  activeSide?: 0 | 1;
  intentPlan?: IntentPlanId;
  aiDoctrine?: AiDoctrine;
  refusalGateMode?: RefusalGateMode;
  subsystems?: Partial<CombinedOpsSubsystemConfig>;
  fieldOrders?: boolean;
  symmetricArenaMode?: boolean;
  symmetricArenaId?: TrueSymmetricArenaId;
  speed?: PlaybackSpeed;
  spectator?: boolean;
  decisionStepTicks?: number;
  puzzleId?: PuzzleId;
}

function buildScenario(missionId: CommandRoomMissionId, seed: number, mode: CommandRoomMode) {
  const safeSeed = assertSeedInRange(seed);
  const scenario = createMission(missionId as MissionId);
  return {
    ...scenario,
    seed: safeSeed,
    name: `${scenario.name} [D71:${mode} #${safeSeed}]`,
  };
}

function formatSimTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDateStamp(seconds: number): string {
  const d = new Date(BASE_DATE_MS + Math.max(0, Math.round(seconds)) * 1000);
  const iso = d.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}Z`;
}

function computeSightRadius(unitType: string, routing: number, alive: number): number {
  if (alive <= 0) return 0;
  const base =
    unitType.includes('cavalry') || unitType.includes('rider') || unitType.includes('outrider')
      ? 68
      : unitType.includes('archer') || unitType.includes('relay') || unitType.includes('support')
        ? 60
        : 48;
  return routing / Math.max(1, alive) > 0.5 ? base * 0.7 : base;
}

function buildSideSummary(sim: BattleSimulation, side: 0 | 1): SideSummaryView {
  const sums = sim.getArmySummaries();
  const s = sums[side];
  return {
    side,
    initial: s.initial,
    // The engine's survivors include troops who have left the battlefield.
    // The desk reports those separately, including in saves and replays.
    alive: s.alive - s.withdrawn,
    casualties: s.casualties,
    routing: s.routing,
    withdrawn: s.withdrawn,
    kills: s.kills,
    avgMorale: Math.round(s.avgMorale * 10) / 10,
    avgCohesion: Math.round(s.avgCohesion * 1000) / 1000,
  };
}

function applyPlanToSim(
  sim: BattleSimulation,
  side: 0 | 1,
  planId: IntentPlanId,
  customWaypoints: readonly Waypoint[],
): number {
  const plan = INTENT_PLANS.find((p) => p.id === planId) ?? INTENT_PLANS[1];
  const friendly = sim.formations.filter((f) => f.armyId === side);
  const dir = side === 0 ? 1 : -1;
  const halfD = sim.terrain.halfD;
  const fallbackZ =
    plan.stance === 'attack'
      ? dir * Math.min(26, halfD * 0.25)
      : plan.stance === 'withdraw'
        ? -dir * Math.min(44, halfD * 0.45)
        : 0;

  const targetWp = customWaypoints.length > 0 ? customWaypoints[customWaypoints.length - 1] : null;
  let updated = 0;

  const reserveStart = Math.max(1, Math.floor(friendly.length * (1 - plan.reserveRatio)));

  for (let i = 0; i < friendly.length; i++) {
    const f = friendly[i];
    if (f.aliveCount <= 0) continue;
    const isReserve = i >= reserveStart;
    if (targetWp) {
      const spreadX = (i - (friendly.length - 1) / 2) * 8;
      f.anchorX = Math.max(-sim.terrain.halfW + 12, Math.min(sim.terrain.halfW - 12, targetWp.x + spreadX));
      f.anchorZ = Math.max(
        -sim.terrain.halfD + 12,
        Math.min(sim.terrain.halfD - 12, targetWp.z + (isReserve ? -dir * 12 : 0)),
      );
    } else {
      f.anchorZ = isReserve ? fallbackZ - dir * 14 : fallbackZ;
    }
    f.targetFacing = plan.stance === 'withdraw' ? Math.atan2(-dir, 0) : Math.atan2(dir, 0);
    f.stance =
      plan.stance === 'attack'
        ? isReserve
          ? 'hold'
          : 'advance'
        : plan.stance === 'withdraw'
          ? 'skirmish'
          : 'hold';
    updated += 1;
  }

  return updated;
}

export function runEqualTimeComparison(
  seed: number,
  missionId: CommandRoomMissionId,
  activeSide: 0 | 1,
  baselinePlan: IntentPlanId,
  candidatePlan: IntentPlanId,
  ticks: number,
  mode: CommandRoomMode = 'standard',
): EqualTimeComparison {
  const safeSeed = assertSeedInRange(seed);
  const partition = classifySeedPartition(safeSeed);
  const safeTicks = Math.max(10, Math.min(600, Math.floor(ticks)));

  const execute = (planId: IntentPlanId): EqualTimeSideSnapshot => {
    const sim = BattleSimulation.forV4(buildScenario(missionId, safeSeed, mode), false);
    applyPlanToSim(sim, activeSide, planId, []);
    for (let t = 0; t < safeTicks; t++) {
      if (sim.winnerArmyId >= 0) break;
      sim.step(FIXED_STEP_DT, false);
    }
    const own = buildSideSummary(sim, activeSide);
    const enemy = buildSideSummary(sim, activeSide === 0 ? 1 : 0);
    return {
      intentPlan: planId,
      ticks: sim.tick,
      elapsedSeconds: Math.round(sim.time * 100) / 100,
      stateHash: sim.getStateHash(),
      own,
      enemy,
      scoreDelta: own.alive - enemy.alive,
    };
  };

  const baseline = execute(baselinePlan);
  const candidate = execute(candidatePlan);

  return {
    mode,
    seed: safeSeed,
    partition,
    missionId,
    ticks: safeTicks,
    baseline,
    candidate,
    aliveDelta: candidate.own.alive - baseline.own.alive,
    casualtyDelta: candidate.own.casualties - baseline.own.casualties,
    moraleDelta: Math.round((candidate.own.avgMorale - baseline.own.avgMorale) * 10) / 10,
    cohesionDelta: Math.round((candidate.own.avgCohesion - baseline.own.avgCohesion) * 1000) / 1000,
  };
}

type RestoreResult = { ok: true; payload: CheckpointPayload } | { ok: false; error: string };

export class CommandRoomSession {
  private sim: BattleSimulation;
  private mode: CommandRoomMode;
  private seed: number;
  private missionId: CommandRoomMissionId;
  private activeSide: 0 | 1;
  private intentPlan: IntentPlanId;
  private speed: PlaybackSpeed;
  private paused = true;
  private spectator: boolean;
  private spectatorUsed: boolean;
  private decisionStepTicks: number;
  private decisionsIssued = 0;
  private selectedUnitIndex: number | null = null;
  private drawingRoute = false;
  private aarOpen = false;
  private compareOpen = false;
  private challengeOpen = false;
  private waypoints: Waypoint[] = [];
  private waypointSeq = 1;
  private messageSeq = 1;
  private messages: DatedMessage[] = [];
  private lastKnownEnemies = new Map<
    number,
    {
      x: number;
      z: number;
      facing: number;
      alive: number;
      routing: number;
      engaged: number;
      morale: number;
      sightRadius: number;
      width: number;
      depth: number;
      tick: number;
    }
  >();
  private comparison: EqualTimeComparison | null = null;
  private heatmapLayer: HeatmapLayer = 'off';
  private replayFrames: ReplayFrame[] = [];
  private replayIndex: number | null = null;
  private rescue: RescueHudState;
  private campaign: CampaignHudState;
  private puzzle: PuzzleHudState;
  private aiDoctrine: AiDoctrine;
  private refusalGateMode: RefusalGateMode;
  private subsystems: CombinedOpsSubsystemConfig;
  private initialSubsystems: CombinedOpsSubsystemConfig;
  private fieldOrders: boolean;
  private fieldOpponent: ReturnType<typeof arenaOpponent>;
  private opponentChanged = false;
  private symmetricArenaMode: boolean;
  private symmetricArenaId: TrueSymmetricArenaId;
  private seat0ControlTicks = 0;
  private seat1ControlTicks = 0;
  private rescuesCount = 0;
  private deadlocksCount = 0;
  private refusalEventSeq = 1;
  private refusalEvents: RefusalEventRecord[] = [];
  private nemesisMemory: NeuralNemesisMemory = createNeuralNemesisMemory();
  private attentionV2Memory: NeuralNemesisMemory = createNeuralNemesisMemory();
  private attentionV3Memory: NeuralNemesisMemory = createNeuralNemesisMemory();
  private distilledV3Memory: DistilledV3Memory = createDistilledV3Memory();
  private lastNeuralDecision: NeuralDecisionRecord | null = null;
  private lastAiDecisionLatencyMs: number | null = null;
  private initialIntentPlan: IntentPlanId;
  private initialAiDoctrine: AiDoctrine;
  private initialRefusalGateMode: RefusalGateMode;
  private hasCampaignHistory = true;
  private commandLog: CheckpointCommand[] = [];
  private checkpointStatus: string | null = null;
  private replayingCheckpoint = false;
  private statusBanner = 'Ready. Issue an order or press Play to let commanders lead.';

  constructor(options: CommandRoomOptions = {}) {
    this.mode = options.mode ?? 'standard';
    this.seed = assertSeedInRange(options.seed ?? SEED_DEFAULT);
    const modeSpec = COMMAND_ROOM_MODES.find((m) => m.id === this.mode) ?? COMMAND_ROOM_MODES[0];
    this.missionId = (options.missionId ?? modeSpec.defaultMissionId) as CommandRoomMissionId;
    this.activeSide = options.activeSide ?? 0;
    this.intentPlan = options.intentPlan ?? 'hold-crossing';
    this.initialIntentPlan = this.intentPlan;
    this.aiDoctrine = options.aiDoctrine ?? 'scripted';
    this.refusalGateMode = options.refusalGateMode ?? 'rules';
    this.initialAiDoctrine = this.aiDoctrine;
    this.initialRefusalGateMode = this.refusalGateMode;
    this.subsystems = {
      refusalGateEnabled: options.subsystems?.refusalGateEnabled ?? true,
      medicRescueEnabled: options.subsystems?.medicRescueEnabled ?? true,
      bridgeArbitrationEnabled: options.subsystems?.bridgeArbitrationEnabled ?? true,
    };
    this.initialSubsystems = { ...this.subsystems };
    this.symmetricArenaMode = Boolean(options.symmetricArenaMode);
    this.fieldOrders = this.symmetricArenaMode && this.mode === 'standard' && !!options.fieldOrders;
    this.fieldOpponent = arenaOpponent(this.seed, this.activeSide === 0 ? 1 : 0);
    this.symmetricArenaId =
      options.symmetricArenaId && (TRUE_SYMMETRIC_ARENA_IDS as readonly string[]).includes(options.symmetricArenaId)
        ? options.symmetricArenaId
        : 'v4_true_symmetric_ridge';
    this.speed = options.speed ?? 1;
    this.spectator = Boolean(options.spectator);
    this.spectatorUsed = this.spectator;
    this.decisionStepTicks = Math.max(5, Math.min(100, options.decisionStepTicks ?? DEFAULT_DECISION_STEP_TICKS));

    this.rescue = createInitialRescueState();
    this.campaign = createInitialCampaignState();
    this.puzzle = createInitialPuzzleState(
      options.puzzleId ?? 'd70-v4-trimmed-depot-west',
      classifySeedPartition(this.seed),
    );

    if (this.mode === 'puzzle' && !options.missionId) this.missionId = this.puzzle.spec.missionId as CommandRoomMissionId;
    this.elevation = undefined;
    this.sim = this.createSimForSession();
    this.seedInitialMessages();
    this.recordReplayFrame('Opening deployment');
  }

  private createSimForSession(): BattleSimulation {
    if (this.symmetricArenaMode) {
      const safeSeed = assertSeedInRange(this.seed);
      const scenario = buildD142ArenaScenario(this.symmetricArenaId, safeSeed);
      return new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);
    }
    return BattleSimulation.forV4(buildScenario(this.missionId, this.seed, this.mode), false);
  }

  private seedInitialMessages(): void {
    const partition = classifySeedPartition(this.seed);
    this.pushMessage('system', 'HQ', `Mode: ${this.mode.toUpperCase()} · mission=${this.missionId} · seed ${this.seed} (${partition}).`);
    if (this.mode === 'rescue') {
      this.pushMessage('intel', 'Convoy', 'No One Left Behind: 5 groups (150 people) queued. Monitor bridge integrity closely.');
    } else if (this.mode === 'campaign') {
      this.pushMessage('intel', 'Theater', `Ashford Valley Day ${this.campaign.day}/8 — ${this.campaign.currentEngagement.title}.`);
    } else if (this.mode === 'puzzle') {
      this.pushMessage('intel', 'Signals', `Paused at decision beat t=tick ${this.puzzle.spec.decisionTick}. ${this.puzzle.spec.reportSummary}`);
    } else {
      this.pushMessage('intel', 'Signals', 'Fog-of-war active. Toggle Spectator only if you want full ground truth.');
    }
  }

  private pushMessage(severity: DatedMessage['severity'], source: string, text: string): void {
    const msg: DatedMessage = {
      id: this.messageSeq++,
      tick: this.sim.tick,
      simTimeLabel: formatSimTime(this.sim.time),
      dateStamp: formatDateStamp(this.sim.time),
      severity,
      source,
      text,
    };
    this.messages.unshift(msg);
    if (this.messages.length > MAX_MESSAGES) {
      this.messages.length = MAX_MESSAGES;
    }
  }

  private buildObjectives(): ObjectiveMarker[] {
    if (this.symmetricArenaMode) return arenaObjectives(this.sim, this.symmetricArenaId);
    const dir = this.activeSide === 0 ? 1 : -1;
    const halfD = this.sim.terrain.halfD;
    if (this.mode === 'rescue') {
      return [
        { id: 'bridge-main', label: `Bridge (${this.rescue.bridgeState})`, x: -12, z: 0, radius: 13, kind: 'bridge' },
        { id: 'east-ford', label: 'East Ford', x: 46, z: 4, radius: 12, kind: 'ford' },
        { id: 'extract-line', label: 'Extraction', x: 0, z: dir * Math.min(44, halfD * 0.45), radius: 14, kind: 'escort' },
      ];
    }
    if (this.mode === 'campaign') {
      const scaleX = this.sim.terrain.halfW / 90;
      const scaleZ = this.sim.terrain.halfD / 86;
      return this.campaign.sectors.slice(0, 6).map((s) => ({
        id: s.id,
        label: s.name,
        x: Math.round(s.x * scaleX),
        z: Math.round(s.z * scaleZ),
        radius: 10,
        kind: 'sector' as const,
      }));
    }
    if (this.mode === 'puzzle') {
      return [
        { id: 'depot-south', label: 'Depot South', x: 0, z: -dir * 32, radius: 12, kind: 'depot_south' },
        { id: 'depot-west', label: 'Depot West', x: -42, z: 6, radius: 12, kind: 'depot_west' },
        { id: 'depot-center', label: 'Center Node', x: 18, z: dir * 24, radius: 11, kind: 'depot_center' },
      ];
    }
    return [
      { id: 'crossing', label: 'Crossing', x: 0, z: 0, radius: 14, kind: 'crossing' },
      { id: 'escort', label: 'Forward Lane', x: 0, z: dir * Math.min(34, halfD * 0.35), radius: 12, kind: 'escort' },
      { id: 'rally', label: 'Rally Line', x: 0, z: -dir * Math.min(44, halfD * 0.45), radius: 12, kind: 'rally' },
    ];
  }

  private buildFogSnapshot(forceSpectator?: boolean): FogSnapshot {
    const effectiveSpectator = forceSpectator !== undefined ? forceSpectator : this.spectator;
    const friendlies = this.sim.formations.filter((f) => f.armyId === this.activeSide);
    const sightCircles = friendlies
      .map((f) => ({
        x: f.centroidX,
        z: f.centroidZ,
        r: computeSightRadius(f.unitType, f.routingCount, f.aliveCount),
      }))
      .filter((c) => c.r > 0);

    const units: UnitMarker[] = [];
    for (const f of this.sim.formations) {
      const side = (f.armyId === 0 ? 0 : 1) as 0 | 1;
      const liveSightRadius = computeSightRadius(f.unitType, f.routingCount, f.aliveCount);
      const liveMorale = Math.round((f.aliveCount > 0 ? (f.aliveCount - f.routingCount) / f.aliveCount : 0) * 100);
      const isFriendly = side === this.activeSide;
      let visible = effectiveSpectator || isFriendly;
      let isGhost = false;
      let width = f.width;
      let depth = f.depth;
      let x = f.centroidX;
      let z = f.centroidZ;
      let facing = f.facing;
      let alive = f.aliveCount;
      let routing = f.routingCount;
      let engaged = f.engagedCount;
      let morale = liveMorale;
      let sightRadius = liveSightRadius;

      if (!visible) {
        visible = sightCircles.some((c) => {
          const dx = f.centroidX - c.x;
          const dz = f.centroidZ - c.z;
          return dx * dx + dz * dz <= c.r * c.r;
        });
        if (visible) {
          this.lastKnownEnemies.set(f.index, {
            x: f.centroidX,
            z: f.centroidZ,
            facing: f.facing,
            alive: f.aliveCount,
            routing: f.routingCount,
            engaged: f.engagedCount,
            morale: liveMorale,
            sightRadius: liveSightRadius, width, depth,
            tick: this.sim.tick,
          });
        } else {
          const known = this.lastKnownEnemies.get(f.index);
          if (known) {
            isGhost = true;
            x = known.x;
            z = known.z;
            facing = known.facing;
            alive = known.alive;
            routing = known.routing;
            engaged = known.engaged;
            morale = known.morale;
            sightRadius = known.sightRadius;
            width = known.width;
            depth = known.depth;
          }
        }
      }

      if (!visible && !isGhost) continue;

      units.push({
        index: f.index,
        id: f.id,
        name: f.name,
        side,
        unitType: f.unitType,
        x,
        z,
        facing,
        width, depth,
        alive,
        initial: f.initialCount,
        routing,
        engaged,
        morale,
        sightRadius,
        visible,
        isGhost,
        selected: this.selectedUnitIndex === f.index,
        ...(this.fieldOrders && side === this.activeSide && this.sim.mission ? {
          fieldOrder: this.sim.mission.current.groups[f.index].lock ?? undefined,
          inReserve: !this.sim.mission.current.groups[f.index].released,
          waitingOrder: this.sim.mission.spec.orders.slice(this.sim.mission.current.delivered)
            .filter(o => o.group === f.id && o.tick === this.sim.tick + 1).at(-1)?.order,
        } : {}),
      });
    }

    const objectives = this.buildObjectives();
    const routeLinks =
      this.mode === 'campaign'
        ? this.campaign.supplyRoutes.map((r) => ({
            fromId: r.fromSector,
            toId: r.toSector,
            status: r.status,
          }))
        : undefined;

    return {
      mode: this.mode,
      tick: this.sim.tick,
      simTime: this.sim.time,
      ...(this.symmetricArenaMode ? { field: arenaScore(this.sim, this.symmetricArenaId) } : {}),
      worldHalfW: this.sim.terrain.halfW,
      worldHalfD: this.sim.terrain.halfD,
      activeSide: this.activeSide,
      spectator: effectiveSpectator,
      fogActive: !effectiveSpectator,
      bridgeState: this.mode === 'rescue' ? this.rescue.bridgeState : undefined,
      routeLinks,
      units,
      objectives,
      waypoints: this.waypoints.map((w) => ({ ...w })),
    };
  }

  private recordReplayFrame(note?: string): void {
    const fogSnap = this.buildFogSnapshot(false);
    const specSnap = this.buildFogSnapshot(true);
    appendReplayFrame(this.replayFrames, fogSnap, specSnap, note);
  }

  private resolveActiveSnapshot(): FogSnapshot {
    if (this.replayIndex !== null && this.replayFrames.length > 0) {
      const idx = clampReplayIndex(this.replayIndex, this.replayFrames.length);
      return getReplayFrameSnapshot(this.replayFrames[idx], this.spectator);
    }
    return this.buildFogSnapshot();
  }

  private buildModeSummary(): string {
    if (this.symmetricArenaMode) {
      const board = arenaScore(this.sim, this.symmetricArenaId);
      return arenaNames[this.symmetricArenaId] + ' · ' + board?.score.map(x => x.toFixed(1)).join(' – ') +
        ' · ' + (this.fieldOrders ? 'Field orders' : 'Legacy controls');
    }
    if (this.mode === 'rescue') {
      return `Bridge Rescue: ${this.rescue.bridgeState.toUpperCase()} (${this.rescue.bridgeIntegrityPct}%), ${this.rescue.rescuedGroups}/${this.rescue.totalGroups} groups (${this.rescue.rescuedHeadcount}/${this.rescue.totalHeadcount} rescued), route=${this.rescue.alternateRoute}, outcome=${this.rescue.outcome}.`;
    }
    if (this.mode === 'campaign') {
      return `Ashford Valley Day ${this.campaign.day}/8 (${this.campaign.currentEngagement.title}) · Supplies ${this.campaign.carryover.suppliesRemaining}/${this.campaign.carryover.suppliesInitial} · Friendly sectors ${this.campaign.carryover.territoryFriendly}/12 · Digest ${this.campaign.stateDigest}.`;
    }
    if (this.mode === 'puzzle') {
      const bm = this.puzzle.activeBenchmark;
      return `Puzzle ${this.puzzle.puzzleId} (${bm.checksPassed}/${bm.checksTotal} ${bm.verdict}): short Δ=${bm.shortTermDelta}, terminal Δ=${bm.terminalDelta >= 0 ? '+' : ''}${bm.terminalDelta}, revealed=${this.puzzle.continuationRevealed ? 'Yes' : 'No'}.`;
    }
    return `Standard Battle on ${this.missionId} · fog-of-war ${this.spectator ? 'bypassed (Spectator)' : 'active'}.`;
  }

  private buildAarReport(): AarReport {
    const s0 = buildSideSummary(this.sim, 0);
    const s1 = buildSideSummary(this.sim, 1);
    const outcome: AarReport['outcome'] =
      this.sim.winnerArmyId < 0
        ? 'ongoing'
        : this.sim.winnerArmyId === 2
          ? 'draw'
          : this.sim.winnerArmyId === this.activeSide
            ? 'victory'
            : 'defeat';

    const routeInfo = this.getResolvedDoctrineInfo();
    return {
      mode: this.mode,
      seed: this.seed,
      partition: classifySeedPartition(this.seed),
      missionId: this.missionId,
      outcome,
      activeSide: this.activeSide,
      elapsedTicks: this.sim.tick,
      elapsedSeconds: Math.round(this.sim.time * 100) / 100,
      intentPlan: this.intentPlan,
      spectatorUsed: this.spectatorUsed,
      decisionsIssued: this.decisionsIssued,
      stateHash: this.sim.getStateHash(),
      sides: [s0, s1],
      highlights: this.messages.slice(0, 6),
      modeSummary: this.buildModeSummary(),
      ...(this.symmetricArenaMode ? { symmetricArenaId: this.symmetricArenaId } : {}),
      aiDoctrine: this.aiDoctrine,
      resolvedDoctrine: routeInfo.resolvedDoctrine,
      resolvedWeightDigest: routeInfo.weightDigest,
      refusalGateMode: this.refusalGateMode,
      refusalCount: this.refusalEvents.length,
    };
  }

  getState(): CommandRoomState {
    const snapshot = this.resolveActiveSnapshot();
    const heatmap = computeTacticalHeatmap(snapshot, { layer: this.heatmapLayer });
    const routeInfo = this.getResolvedDoctrineInfo();
    return {
      mode: this.mode,
      seed: this.seed,
      partition: classifySeedPartition(this.seed),
      missionId: this.missionId,
      activeSide: this.activeSide,
      intentPlan: this.intentPlan,
      aiDoctrine: this.aiDoctrine,
      resolvedDoctrine: routeInfo.resolvedDoctrine,
      resolvedWeightDigest: routeInfo.weightDigest,
      refusalGateMode: this.refusalGateMode,
      subsystems: { ...this.subsystems },
      combinedOpsTelemetry: this.getCombinedOpsTelemetry(),
      fieldOrders: this.fieldOrders,
      symmetricArenaMode: this.symmetricArenaMode,
      symmetricArenaId: this.symmetricArenaId,
      symmetryTelemetry: this.getSymmetryTelemetry(),
      refusalEvents: this.refusalEvents.map((e) => ({ ...e })),
      lastNeuralDecision: this.lastNeuralDecision ? { ...this.lastNeuralDecision } : null,
      lastAiDecisionLatencyMs: this.lastAiDecisionLatencyMs,
      estimatedSoldiersSaved: this.computeEstimatedSoldiersSaved(),
      speed: this.speed,
      paused: this.paused,
      spectator: this.spectator,
      spectatorUsed: this.spectatorUsed,
      decisionStepTicks: this.decisionStepTicks,
      decisionsIssued: this.decisionsIssued,
      selectedUnitIndex: this.selectedUnitIndex,
      drawingRoute: this.drawingRoute,
      aarOpen: this.aarOpen,
      compareOpen: this.compareOpen,
      challengeOpen: this.challengeOpen,
      checkpointStatus: this.checkpointStatus,
      heatmapLayer: this.heatmapLayer,
      replay: buildReplayHudState(this.replayFrames, this.replayIndex, this.sim.tick, this.spectator),
      heatmap,
      snapshot,
      messages: this.messages.map((m) => ({ ...m })),
      aar: this.buildAarReport(),
      comparison: this.comparison,
      rescue: { ...this.rescue, groups: this.rescue.groups.map((g) => ({ ...g })) },
      campaign: {
        ...this.campaign,
        sectors: this.campaign.sectors.map((s) => ({ ...s })),
        supplyRoutes: this.campaign.supplyRoutes.map((r) => ({ ...r })),
        officers: this.campaign.officers.map((o) => ({ ...o })),
        nextOptions: this.campaign.nextOptions.map((n) => ({ ...n })),
        completedEngagements: this.campaign.completedEngagements.map((e) => ({ ...e })),
        carryover: { ...this.campaign.carryover },
      },
      puzzle: { ...this.puzzle },
      statusBanner: this.statusBanner,
    };
  }

  /** Static terrain is public. Keep it outside the replay buffer and sample it once per map. */
  private elevation?: Float32Array;
  getMapElevation(): Float32Array | undefined {
    if (!this.symmetricArenaMode) return;
    if (!this.elevation) {
      const t = this.sim.terrain;
      this.elevation = Float32Array.from({ length: 193 * 193 }, (_, i) =>
        t.getHeight((i % 193 / 96 - 1) * t.halfW, (Math.floor(i / 193) / 96 - 1) * t.halfD));
    }
    return this.elevation;
  }

  getStateHash(): string {
    return this.sim.getStateHash();
  }

  isSymmetricArenaMode(): boolean {
    return this.symmetricArenaMode;
  }

  getSymmetricArenaId(): TrueSymmetricArenaId {
    return this.symmetricArenaId;
  }

  getSymmetryTelemetry(): SymmetryTelemetryState {
    const s0 = buildSideSummary(this.sim, 0);
    const s1 = buildSideSummary(this.sim, 1);
    return {
      modeLabel: this.symmetricArenaMode ? 'true-symmetric' : 'legacy',
      symmetricExecution: this.symmetricArenaMode,
      arenaId: this.symmetricArenaId,
      seat0ControlTicks: this.seat0ControlTicks,
      seat1ControlTicks: this.seat1ControlTicks,
      controlTickDelta: this.seat0ControlTicks - this.seat1ControlTicks,
      seat0Casualties: s0.casualties,
      seat1Casualties: s1.casualties,
      casualtyDelta: s0.casualties - s1.casualties,
    };
  }

  /** Keep explicit player preferences. Everything tied to a particular battle,
   * including AI memory, fog, decisions and replay frames, begins from scratch. */
  private restart(options: CommandRoomOptions, campaign?: CampaignHudState): void {
    const fresh = new CommandRoomSession({
      seed: this.seed, activeSide: this.activeSide, intentPlan: this.intentPlan,
      aiDoctrine: this.aiDoctrine, refusalGateMode: this.refusalGateMode,
      subsystems: this.subsystems, spectator: this.spectator, speed: this.speed,
      decisionStepTicks: this.decisionStepTicks, puzzleId: this.puzzle.puzzleId,
      ...options,
    });
    if (campaign) {
      fresh.campaign = campaign;
      fresh.hasCampaignHistory = this.hasCampaignHistory;
    }
    Object.assign(this, fresh);
  }

  setSymmetricArenaMode(enabled: boolean, arenaId?: TrueSymmetricArenaId, fieldOrders = this.fieldOrders): void {
    this.restart({ mode: 'standard', fieldOrders, symmetricArenaMode: enabled, symmetricArenaId: arenaId ?? this.symmetricArenaId });
    this.statusBanner = enabled ? 'Mirrored armies ready. Give your first order.' : 'Standard battle ready.';
  }

  toggleSymmetricArenaMode(): void {
    this.setSymmetricArenaMode(!this.symmetricArenaMode);
  }

  setSymmetricArenaId(arenaId: TrueSymmetricArenaId): void {
    if (!(TRUE_SYMMETRIC_ARENA_IDS as readonly string[]).includes(arenaId)) return;
    this.setSymmetricArenaMode(true, arenaId);
  }

  setMode(mode: CommandRoomMode): void {
    const spec = COMMAND_ROOM_MODES.find((m) => m.id === mode);
    if (!spec) return;
    this.restart({ mode });
    this.statusBanner = `Switched to ${spec.label} (${this.missionId}, seed ${this.seed}).`;
  }

  /* ── Bridge Rescue Controls ────────────────────────────────────────────── */

  rerouteToEastFord(): void {
    if (this.mode !== 'rescue' || this.rescue.alternateRoute === 'east_ford') return;
    this.recordCommand({ tick: this.sim.tick, kind: 'rescue_reroute' });
    this.rescue = { ...this.rescue, alternateRoute: 'east_ford' };
    this.decisionsIssued += 1;
    this.plotWaypoint(46, 4, false);
    this.pushMessage('order', 'Convoy HQ', 'Rerouted convoy groups to East Ford alternate crossing.');
    this.statusBanner = 'East Ford reroute ordered — convoy resuming extraction.';
  }

  /* ── Ashford Valley Campaign Controls ──────────────────────────────────── */

  advanceCampaignEngagement(nextEngagementId?: string): void {
    if (this.mode !== 'campaign' || this.campaign.outcome !== 'ongoing') return;
    const own = buildSideSummary(this.sim, this.activeSide);
    const enemy = buildSideSummary(this.sim, this.activeSide === 0 ? 1 : 0);
    const outcome: 'victory' | 'defeat' | 'draw' =
      this.sim.winnerArmyId === this.activeSide
        ? 'victory'
        : this.sim.winnerArmyId === 2 || this.sim.winnerArmyId < 0 ? 'draw' : 'defeat';

    const prevTitle = this.campaign.currentEngagement.title;
    this.campaign = advanceCampaignState(
      this.campaign,
      outcome,
      own.casualties,
      enemy.casualties,
      nextEngagementId,
    );
    this.restart({ mode: 'campaign', missionId: this.campaign.currentEngagement.missionId as CommandRoomMissionId }, this.campaign);
    this.pushMessage(
      'outcome',
      'Theater',
      `Resolved ${prevTitle} (${outcome.toUpperCase()}) → Day ${this.campaign.day}/8: ${this.campaign.currentEngagement.title}. Supplies ${this.campaign.carryover.suppliesRemaining}.`,
    );
    this.statusBanner = `Campaign advanced to Day ${this.campaign.day}/8: ${this.campaign.currentEngagement.title}.`;
  }

  exportCampaignForkToken(): string {
    const sectorControl: Record<string, 'friendly' | 'enemy' | 'contested'> = {};
    for (const s of this.campaign.sectors) sectorControl[s.id] = s.control;
    return exportCampaignToken({
      seed: this.seed,
      day: this.campaign.day,
      currentEngagementId: this.campaign.currentEngagement.id,
      completedEngagementIds: this.campaign.completedEngagements.map((e) => e.engagementId),
      ...(this.hasCampaignHistory ? { battles: this.campaign.completedEngagements } : {}),
      suppliesRemaining: this.campaign.carryover.suppliesRemaining,
      totalFriendlyLosses: this.campaign.carryover.totalFriendlyLosses,
      totalEnemyLosses: this.campaign.carryover.totalEnemyLosses,
      consecutiveDefeats: this.campaign.consecutiveDefeats,
      sectorControl,
    });
  }

  importCampaignForkToken(raw: string): { ok: true } | { ok: false; error: string } {
    const res = importCampaignToken(raw);
    if (!res.ok) {
      this.statusBanner = `Campaign token import failed: ${res.error}`;
      return res;
    }
    const p = res.payload;
    if (p.battles) {
      let campaign = createInitialCampaignState();
      for (const [i, battle] of p.battles.entries()) {
        if (campaign.outcome !== 'ongoing' || campaign.currentEngagement.id !== p.completedEngagementIds[i]) {
          return { ok: false, error: 'Campaign has a broken sequence of engagements.' };
        }
        campaign = advanceCampaignState(campaign, battle.outcome, battle.friendlyLosses, battle.enemyLosses,
          p.completedEngagementIds[i + 1] ?? p.currentEngagementId);
      }
      if (campaign.day !== p.day || campaign.currentEngagement.id !== p.currentEngagementId ||
        campaign.carryover.suppliesRemaining !== p.suppliesRemaining ||
        campaign.carryover.totalFriendlyLosses !== p.totalFriendlyLosses ||
        campaign.carryover.totalEnemyLosses !== p.totalEnemyLosses ||
        campaign.consecutiveDefeats !== p.consecutiveDefeats ||
        campaign.sectors.some((s) => s.control !== p.sectorControl[s.id])) {
        return { ok: false, error: 'Campaign results disagree with the recorded battles.' };
      }
      this.restart({ seed: p.seed, mode: 'campaign', missionId: campaign.currentEngagement.missionId as CommandRoomMissionId }, campaign);
      this.hasCampaignHistory = true;
      this.statusBanner = 'Campaign restored at day ' + p.day + '.';
      return { ok: true };
    }
    // Legacy forks stored aggregate losses only. Never present these as
    // complete histories, or inherit officers and routes from a previous game.
    const cur = getEngagementById(p.currentEngagementId);
    this.restart({ mode: 'campaign', seed: p.seed, missionId: cur.missionId as CommandRoomMissionId });
    this.hasCampaignHistory = false;
    const sectors = this.campaign.sectors.map((s) => ({
      ...s,
      control: p.sectorControl[s.id] ?? s.control,
    }));
    const completedEngagements = p.completedEngagementIds.map((id) => {
      const eng = ASHFORD_ENGAGEMENTS.find((e) => e.id === id) ?? cur;
      return {
        engagementId: id,
        day: eng.day,
        title: eng.title,
        outcome: 'draw' as const,
        friendlyLosses: 0,
        enemyLosses: 0,
        suppliesAfter: p.suppliesRemaining,
      };
    });
    const base: Omit<CampaignHudState, 'stateDigest'> = {
      ...this.campaign,
      day: p.day,
      currentEngagement: cur,
      completedEngagements,
      nextOptions: cur.nextIds.map((id) => getEngagementById(id)),
      sectors,
      carryover: {
        ...this.campaign.carryover,
        territoryFriendly: sectors.filter((s) => s.control === 'friendly').length,
        territoryContested: sectors.filter((s) => s.control === 'contested').length,
        territoryEnemy: sectors.filter((s) => s.control === 'enemy').length,
        suppliesRemaining: p.suppliesRemaining,
        totalFriendlyLosses: p.totalFriendlyLosses,
        totalEnemyLosses: p.totalEnemyLosses,
      },
      consecutiveDefeats: p.consecutiveDefeats,
      outcome: 'ongoing',
      lossReason: 'none',
    };
    this.campaign = { ...base, stateDigest: computeCampaignDigest(base) };
    this.pushMessage('system', 'Campaign', `Fork token loaded: Day ${p.day}/8 (${cur.title}), supplies=${p.suppliesRemaining}.`);
    this.statusBanner = `Campaign fork loaded at Day ${p.day}/8: ${cur.title}.`;
    return { ok: true };
  }

  /* ── D70 Surprise Puzzle Controls ──────────────────────────────────────── */

  selectPuzzle(puzzleId: PuzzleId): void {
    if (!SURPRISE_PUZZLES[puzzleId]) return;
    this.restart({ mode: 'puzzle', puzzleId });
    this.pushMessage('intel', 'Puzzle', `Loaded ${this.puzzle.spec.title} (decision tick ${this.puzzle.spec.decisionTick}).`);
    this.statusBanner = `Puzzle loaded: ${this.puzzle.spec.shortTitle}. Pick a tactical card before reveal.`;
  }

  submitPuzzleChoice(choiceId: PuzzleChoiceId): void {
    if (this.mode !== 'puzzle') return;
    const opt = this.puzzle.spec.options.find((o) => o.id === choiceId);
    if (!opt) return;
    this.recordCommand({ tick: this.sim.tick, kind: 'puzzle_choice', choiceId });
    this.puzzle = {
      ...this.puzzle,
      chosenOption: choiceId,
      decisionLocked: true,
      playerMatchedBestLine: choiceId === 'candidate',
    };
    this.issuePlan(opt.intentPlan, false);
    this.pushMessage('order', 'Puzzle', `Committed choice: ${opt.label}. Click "Reveal Delayed Payoff" to compare.`);
    this.statusBanner = `Choice locked: ${opt.label}. Ready for delayed-payoff reveal.`;
  }

  revealPuzzleOutcome(): void {
    if (this.mode !== 'puzzle') return;
    if (!this.puzzle.decisionLocked) {
      this.statusBanner = 'Lock a tactical card choice before revealing the delayed payoff.';
      return;
    }
    this.recordCommand({ tick: this.sim.tick, kind: 'puzzle_reveal' });
    this.puzzle = { ...this.puzzle, continuationRevealed: true, pausedAtDecisionBeat: false };
    const bm = this.puzzle.activeBenchmark;
    this.pushMessage(
      'outcome',
      'AAR Reveal',
      `${this.puzzle.puzzleId} [${bm.partition}]: ${bm.checksPassed}/${bm.checksTotal} ${bm.verdict} · short Δ=${bm.shortTermDelta}, terminal Δ=+${bm.terminalDelta}.`,
    );
    this.statusBanner = `Delayed payoff revealed: ${bm.checksPassed}/${bm.checksTotal} ${bm.verdict} (terminal Δ=+${bm.terminalDelta}).`;
  }

  /* ── Shared Controls ───────────────────────────────────────────────────── */

  private mapModeToTheater(): D84Theater {
    return sessionTheater(this.mode, this.symmetricArenaMode ? this.symmetricArenaId : undefined);
  }

  private buildFormationRefusalFeatures(
    formationIndex: number,
    planId: IntentPlanId,
  ): number[] {
    const f = this.sim.formations.find((item) => item.index === formationIndex);
    if (!f) return [1, 1, 1, 1, 0, 0, 0, 0.2, 1, 0, 0, 0];
    const aliveRatio = Math.max(0, Math.min(1, f.aliveCount / Math.max(1, f.initialCount)));
    const moraleNorm = Math.max(
      0,
      Math.min(1, f.aliveCount > 0 ? (f.aliveCount - f.routingCount) / f.aliveCount : 0),
    );
    const cohesion = Math.max(0, Math.min(1, typeof f.cohesion === 'number' ? f.cohesion : moraleNorm));
    const maybeFatigue = (f as unknown as { fatigue?: number; stamina?: number });
    const stamina = Math.max(
      0,
      Math.min(
        1,
        typeof maybeFatigue.stamina === 'number'
          ? maybeFatigue.stamina
          : typeof maybeFatigue.fatigue === 'number'
            ? 1 - maybeFatigue.fatigue
            : moraleNorm * 0.9,
      ),
    );
    const enemies = this.sim.formations.filter((e) => e.armyId !== f.armyId && e.aliveCount > 0);
    let nearbyEnemyAlive = 0;
    let flankThreat = 0;
    for (const e of enemies) {
      const dx = e.centroidX - f.centroidX;
      const dz = e.centroidZ - f.centroidZ;
      const dist = Math.hypot(dx, dz);
      if (dist < Math.min(42, computeSightRadius(f.unitType, f.routingCount, f.aliveCount))) {
        nearbyEnemyAlive += e.aliveCount;
        if (Math.abs(dx) > Math.abs(dz)) flankThreat += e.aliveCount;
      }
    }
    const enemyPressure = Math.max(0, Math.min(1, nearbyEnemyAlive / Math.max(1, f.aliveCount * 1.6)));
    const flankExposure = Math.max(0, Math.min(1, flankThreat / Math.max(1, nearbyEnemyAlive || 1)));
    const crossingRisk = this.mode === 'rescue' ? 0.72 : this.mode === 'puzzle' ? 0.68 : 0.45;
    const orderRisk =
      planId === 'rescue-escort' ? 0.85 : planId === 'hold-crossing' ? 0.55 : 0.28;
    const friendlyReserve = this.sim.formations.filter(
      (a) => a.armyId === f.armyId && a.index !== f.index && a.aliveCount > 0 && a.engagedCount === 0,
    ).length;
    const reserveAvailable = Math.max(0, Math.min(1, friendlyReserve / 3));
    const timeProgress = Math.max(0, Math.min(1, this.sim.tick / 1200));
    const isRouting = f.aliveCount > 0 && f.routingCount / f.aliveCount > 0.5 ? 1 : 0;
    const isHighPriorityObj = this.mode === 'rescue' || this.mode === 'puzzle' ? 1 : 0;
    return [
      aliveRatio,
      moraleNorm,
      cohesion,
      stamina,
      enemyPressure,
      flankExposure,
      crossingRisk,
      orderRisk,
      reserveAvailable,
      timeProgress,
      isRouting,
      isHighPriorityObj,
    ];
  }

  evaluateRefusalForFormation(
    formationIndex: number,
    planId: IntentPlanId,
    featureOverride?: readonly number[],
  ): RefusalEventRecord | null {
    if (!this.subsystems.refusalGateEnabled) return null;
    const f = this.sim.formations.find((item) => item.index === formationIndex);
    if (!f || f.aliveCount <= 0) return null;
    const features = featureOverride ?? this.buildFormationRefusalFeatures(formationIndex, planId);
    const result =
      this.refusalGateMode === 'mlp_v4'
        ? evaluateMlpRefusalGateV4(features)
        : evaluateRulesRefusalGate(features);
    if (!result.refuse) return null;
    const rec: RefusalEventRecord = {
      id: this.refusalEventSeq++,
      tick: this.sim.tick,
      simTimeLabel: formatSimTime(this.sim.time),
      formationIndex: f.index,
      formationName: f.name,
      planId,
      gateMode: this.refusalGateMode,
      refuseProb: result.refuseProb,
      threshold: result.threshold,
      action: result.action,
      rationale: result.rationale,
      reasonLabel: result.reasonLabel,
    };
    this.refusalEvents.unshift(rec);
    if (this.refusalEvents.length > 40) {
      this.refusalEvents.length = 40;
    }
    this.pushMessage(
      'order',
      `REFUSED · ${this.refusalGateMode === 'mlp_v4' ? 'MLP v4' : 'Rules'}`,
      `${f.name} refused ${planId} (p=${result.refuseProb.toFixed(2)} >= ${result.threshold.toFixed(2)}): ${result.reasonLabel}.`,
    );
    return rec;
  }

  /** Send real directives through the mission queue. A scheduled order is not
   * a promise of execution. The next tick still runs the normal legality check. */
  issueFieldOrder(order: FieldOrder, group: number | null = null): boolean {
    const m = this.sim.mission;
    if (!m || !this.fieldOrders || !FIELD_ORDERS.includes(order) || this.sim.winnerArmyId >= 0 ||
      (group !== null && this.sim.formations[group]?.armyId !== this.activeSide) ||
      (order.startsWith('supply-') && !m.spec.supply)) return false;
    const own = this.sim.formations.filter(f => f.armyId === this.activeSide && f.aliveCount > 0 &&
      (group === null || f.index === group));
    if (!own.length) return false;
    const plan = order === 'return' ? 'ordered-withdrawal' : order === 'hold' ? 'hold-crossing' : 'rescue-escort';
    let queued = 0;
    let refused = 0;
    for (const f of own) {
      if (order !== 'release' && this.evaluateRefusalForFormation(f.index, plan)) {
        refused++;
        continue;
      }
      if (m.queue(this.sim, f.index, order)) queued++;
    }
    if (order !== 'release') this.intentPlan = plan;
    this.decisionsIssued++;
    this.recordCommand({ tick: this.sim.tick, kind: 'field', order, group });
    const who = group === null ? 'Army' : own[0].name;
    const summary = fieldLabels[order] + ' · ' + queued + ' of ' + own.length + ' queued' +
      (refused ? ', ' + refused + ' refused' : '') + (queued ? ' for the next tick.' : '.');
    this.pushMessage('order', who, summary);
    this.statusBanner = who + ' · ' + summary;
    return true;
  }

  applyIntentPlan(planId: IntentPlanId): void {
    if (this.fieldOrders) {
      this.issueFieldOrder(planId === 'hold-crossing' ? 'hold' : planId === 'ordered-withdrawal' ? 'return' : 'join');
      return;
    }
    this.issuePlan(planId, true);
  }

  private issuePlan(planId: IntentPlanId, record: boolean): void {
    const plan = INTENT_PLANS.find((p) => p.id === planId);
    if (!plan) return;
    if (record) this.recordCommand({ tick: this.sim.tick, kind: 'plan', planId });
    this.intentPlan = planId;
    const count = applyPlanToSim(this.sim, this.activeSide, planId, this.waypoints);
    const friendly = this.sim.formations.filter((f) => f.armyId === this.activeSide && f.aliveCount > 0);
    let refusedCount = 0;
    for (const f of friendly) {
      const refusal = this.evaluateRefusalForFormation(f.index, planId);
      if (refusal) {
        f.stance = 'hold';
        refusedCount += 1;
      }
    }
    this.decisionsIssued += 1;
    const gateNote = refusedCount > 0 ? ` · ${refusedCount} refused (${this.refusalGateMode})` : '';
    this.statusBanner = `Plan set: ${plan.label} (${count} formations updated${gateNote}).`;
    this.pushMessage('order', `Cmdr Side ${this.activeSide}`, `${plan.label} issued to ${count} formations${gateNote}.`);
  }

  private computeEstimatedSoldiersSaved(): number {
    let saved = 0;
    for (const ev of this.refusalEvents) {
      const p = Number.isFinite(ev.refuseProb) ? Math.max(0, Math.min(1, ev.refuseProb)) : 0;
      const base = ev.gateMode === 'mlp_v4' ? 32 : 20;
      saved += Math.max(1, Math.round(p * base));
    }
    return saved;
  }

  private recordCommand(cmd: CheckpointCommand): void {
    if (this.replayingCheckpoint) return;
    if (this.commandLog.length < 2_000) {
      this.commandLog.push(cmd);
    }
  }

  getResolvedDoctrineInfo(): {
    resolvedDoctrine: ResolvedDoctrineId;
    weightDigest: string;
    paramCount: 495 | 275 | 0;
    label: string;
  } {
    const { resolvedDoctrine, weightDigest, paramCount, label } =
      routeFor(this.aiDoctrine, this.mode, this.symmetricArenaMode ? this.symmetricArenaId : undefined);
    return { resolvedDoctrine, weightDigest, paramCount, label };
  }

  setAiDoctrine(doctrine: AiDoctrine): void {
    if (
      doctrine !== 'scripted' &&
      doctrine !== 'neural_nemesis' &&
      doctrine !== 'distilled_v3' &&
      doctrine !== 'attention_v2' &&
      doctrine !== 'attention_memory_v3' &&
      doctrine !== 'theater_meta_router_v1' &&
      doctrine !== 'theater_meta_router_v2' &&
      doctrine !== 'theater_meta_router_v3_hybrid' &&
      doctrine !== 'theater_meta_router_v4'
    ) {
      return;
    }
    this.recordCommand({ tick: this.sim.tick, kind: 'ai_doctrine', doctrine });
    this.aiDoctrine = doctrine;
    this.fieldOpponent = arenaOpponent(this.seed, this.activeSide === 0 ? 1 : 0);
    this.opponentChanged = true;
    this.nemesisMemory = createNeuralNemesisMemory();
    this.attentionV2Memory = createNeuralNemesisMemory();
    this.attentionV3Memory = createNeuralNemesisMemory();
    this.distilledV3Memory = createDistilledV3Memory();
    this.lastNeuralDecision = null;
    this.lastAiDecisionLatencyMs = null;
    const route = this.getResolvedDoctrineInfo();
    const label =
      doctrine === 'theater_meta_router_v4'
        ? `Meta-Router v4 (D155 #1 Specialist) -> ${route.label} [${route.weightDigest}]`
        : doctrine === 'theater_meta_router_v3_hybrid'
          ? `Meta-Router v3 Hybrid (D151 PROMOTE) -> ${route.label} [${route.weightDigest}]`
          : doctrine === 'theater_meta_router_v2'
            ? `Meta-Router v2 -> ${route.label} [${route.weightDigest}]`
            : doctrine === 'theater_meta_router_v1'
              ? `Meta-Router v1 -> ${route.label} [${route.weightDigest}]`
              : doctrine === 'neural_nemesis'
                ? 'Neural Nemesis (D84 495p)'
                : doctrine === 'distilled_v3'
                  ? 'Distilled v3 (D93 275p)'
                  : doctrine === 'attention_v2'
                    ? 'Attention v2 (D97 495p, 21-1-14 H2H)'
                    : doctrine === 'attention_memory_v3'
                      ? 'Attention v3 (D113 495p, 92ebc3f5edb62f6b)'
                      : 'Scripted';
    this.statusBanner = `AI doctrine set to ${label} (fog-safe opponent observations).`;
    this.pushMessage('system', 'AI', `Opponent AI switched to ${label}.`);
  }

  toggleAiDoctrine(): void {
    const next: AiDoctrine =
      this.aiDoctrine === 'scripted'
        ? 'neural_nemesis'
        : this.aiDoctrine === 'neural_nemesis'
          ? 'distilled_v3'
          : this.aiDoctrine === 'distilled_v3'
            ? 'attention_v2'
            : this.aiDoctrine === 'attention_v2'
              ? 'attention_memory_v3'
              : this.aiDoctrine === 'attention_memory_v3'
                ? 'theater_meta_router_v1'
                : this.aiDoctrine === 'theater_meta_router_v1'
                  ? 'theater_meta_router_v2'
                  : this.aiDoctrine === 'theater_meta_router_v2'
                    ? 'theater_meta_router_v3_hybrid'
                    : this.aiDoctrine === 'theater_meta_router_v3_hybrid'
                      ? 'theater_meta_router_v4'
                      : 'scripted';
    this.setAiDoctrine(next);
  }

  setRefusalGateMode(mode: RefusalGateMode): void {
    if (mode !== 'rules' && mode !== 'mlp_v4') return;
    this.recordCommand({ tick: this.sim.tick, kind: 'refusal_gate', mode });
    this.refusalGateMode = mode;
    const label = mode === 'mlp_v4' ? 'MLP v4 Gate (D83 462p, τ=0.53)' : 'Rules Gate';
    this.statusBanner = `Refusal gate set to ${label}.`;
    this.pushMessage('system', 'Gate', `Subordinate refusal gate switched to ${label}.`);
  }

  toggleRefusalGateMode(): void {
    this.setRefusalGateMode(this.refusalGateMode === 'rules' ? 'mlp_v4' : 'rules');
  }

  getSubsystems(): CombinedOpsSubsystemConfig {
    return { ...this.subsystems };
  }

  setSubsystemEnabled(subsystem: CombinedOpsSubsystemKey, enabled: boolean): void {
    if (
      subsystem !== 'refusalGateEnabled' &&
      subsystem !== 'medicRescueEnabled' &&
      subsystem !== 'bridgeArbitrationEnabled'
    ) {
      return;
    }
    const nextEnabled = Boolean(enabled);
    this.recordCommand({ tick: this.sim.tick, kind: 'subsystem_toggle', subsystem, enabled: nextEnabled });
    this.subsystems = {
      ...this.subsystems,
      [subsystem]: nextEnabled,
    };
    const label =
      subsystem === 'refusalGateEnabled'
        ? 'Refusal Gate'
        : subsystem === 'medicRescueEnabled'
          ? 'Medic Rescue'
          : 'Bridge Arbitration';
    this.statusBanner = `Combined-Ops ${label} set to ${nextEnabled ? 'ON' : 'OFF'}.`;
    this.pushMessage('system', 'Ops', `Subsystem ${label} turned ${nextEnabled ? 'ON' : 'OFF'}.`);
  }

  toggleSubsystem(subsystem: CombinedOpsSubsystemKey): void {
    this.setSubsystemEnabled(subsystem, !this.subsystems[subsystem]);
  }

  getCombinedOpsTelemetry(): CombinedOpsTelemetry {
    let supplyDeliveryRatio = 1;
    if (this.mode === 'rescue') {
      supplyDeliveryRatio = Math.max(0, Math.min(1, this.rescue.rescueProgressPct / 100));
    } else if (this.mode === 'campaign') {
      const init = Math.max(1, this.campaign.carryover.suppliesInitial);
      supplyDeliveryRatio = Math.max(0, Math.min(1, this.campaign.carryover.suppliesRemaining / init));
    } else {
      const own = buildSideSummary(this.sim, this.activeSide);
      const init = Math.max(1, own.initial);
      supplyDeliveryRatio = Math.max(0, Math.min(1, (own.alive + own.withdrawn) / init));
    }
    return {
      rescuesCount: this.rescuesCount,
      refusalsCount: this.refusalEvents.length,
      deadlocksCount: this.deadlocksCount,
      supplyDeliveryRatio: Math.round(supplyDeliveryRatio * 1000) / 1000,
    };
  }

  /**
   * Builds a strictly fog-safe observation for the opponent side (never spectator).
   * Unspotted non-ghost player formations are completely invisible to Neural Nemesis.
   */
  getEnemyFogObservation(): NemesisFogObservation {
    const enemySide = (this.activeSide === 0 ? 1 : 0) as 0 | 1;
    const friendlies = this.sim.formations.filter((f) => f.armyId === enemySide);
    const sightCircles = friendlies
      .map((f) => ({
        x: f.centroidX,
        z: f.centroidZ,
        r: computeSightRadius(f.unitType, f.routingCount, f.aliveCount),
      }))
      .filter((c) => c.r > 0);

    let ownTotalAlive = 0;
    let ownCenterAlive = 0;
    let ownRouting = 0;
    let ownReserveReady = 0;
    let moraleSum = 0;
    let aliveFormCount = 0;

    for (const f of friendlies) {
      if (f.aliveCount <= 0) continue;
      ownTotalAlive += f.aliveCount;
      if (Math.abs(f.centroidX) < this.sim.terrain.halfW * 0.35) ownCenterAlive += f.aliveCount;
      ownRouting += f.routingCount;
      if (f.engagedCount === 0) ownReserveReady += f.aliveCount;
      moraleSum += (f.aliveCount - f.routingCount) / f.aliveCount;
      aliveFormCount += 1;
    }

    const sectorStrength = { left: 0, center: 0, right: 0 };
    let visibleEnemyCount = 0;
    let ghostCount = 0;
    const thirdW = this.sim.terrain.halfW * 0.35;

    for (const f of this.sim.formations) {
      if (f.armyId === enemySide || f.aliveCount <= 0) continue;
      const isVisible = sightCircles.some((c) => {
        const dx = f.centroidX - c.x;
        const dz = f.centroidZ - c.z;
        return dx * dx + dz * dz <= c.r * c.r;
      });
      if (!isVisible) continue;
      visibleEnemyCount += 1;
      if (f.centroidX < -thirdW) sectorStrength.left += f.aliveCount;
      else if (f.centroidX > thirdW) sectorStrength.right += f.aliveCount;
      else sectorStrength.center += f.aliveCount;
    }

    const reports: NemesisFogObservation['reports'] = (['left', 'center', 'right'] as const).map(
      (sector) => ({
        sector,
        estimatedStrength: sectorStrength[sector],
        decayedConfidence: sectorStrength[sector] > 0 ? 0.9 : 0.2,
        ageTicks: sectorStrength[sector] > 0 ? 0 : 80,
      }),
    );

    const ownMorale = aliveFormCount > 0 ? moraleSum / aliveFormCount : 0;
    const tickProgress = this.sim.tick / 1200;
    const theaterPhase: NemesisFogObservation['theaterPhase'] =
      tickProgress < 0.28 ? 'opening' : tickProgress < 0.72 ? 'mid' : 'endgame';

    return {
      tick: this.sim.tick,
      theater: this.mapModeToTheater(),
      theaterPhase,
      objectiveDelta: Math.max(-1, Math.min(1, (ownTotalAlive - (sectorStrength.left + sectorStrength.center + sectorStrength.right)) / 400)),
      ownTotalAlive,
      ownCenterAlive,
      ownRouting,
      ownReserveReady,
      ownMorale,
      ownSupply: Math.max(0.2, Math.min(1, 1 - tickProgress * 0.45)),
      ownObjectiveControl: 0.5,
      reports,
      visibleEnemyCount,
      ghostCount,
      fogSafe: true,
    };
  }

  private applyOpponentDecision(
    doctrine: AiDoctrine,
    paramCount: 495 | 275 | 0,
    sourceLabel: string,
    decision: {
      action: string;
      targetSector: 'left' | 'center' | 'right';
      commitment: number;
      rationaleTag: string;
      visibleEnemyCount: number;
      ghostCount: number;
      fogSafe: true;
    },
    latencyMs: number,
    resolvedDoctrine?: ResolvedDoctrineId,
    resolvedWeightDigest?: string,
  ): void {
    const enemySide = (this.activeSide === 0 ? 1 : 0) as 0 | 1;
    const safeLatency = Number.isFinite(latencyMs) ? Math.max(0, latencyMs) : 0;
    const roundedLatency = Math.round(safeLatency * 1000) / 1000;
    const route = this.getResolvedDoctrineInfo();
    this.lastAiDecisionLatencyMs = roundedLatency;
    this.lastNeuralDecision = {
      tick: this.sim.tick,
      action: decision.action,
      targetSector: decision.targetSector,
      commitment: decision.commitment,
      rationaleTag: decision.rationaleTag,
      visibleEnemyCount: decision.visibleEnemyCount,
      ghostCount: decision.ghostCount,
      fogSafe: true,
      doctrine,
      resolvedDoctrine: resolvedDoctrine ?? route.resolvedDoctrine,
      resolvedWeightDigest: resolvedWeightDigest ?? route.weightDigest,
      paramCount,
    };

    const enemyUnits = this.sim.formations.filter((f) => f.armyId === enemySide && f.aliveCount > 0);
    const dir = enemySide === 0 ? 1 : -1;
    const sectorX =
      decision.targetSector === 'left'
        ? -this.sim.terrain.halfW * 0.42
        : decision.targetSector === 'right'
          ? this.sim.terrain.halfW * 0.42
          : 0;
    const targetZ =
      decision.action === 'screen_and_reserve'
        ? -dir * this.sim.terrain.halfD * 0.25
        : decision.action === 'hold_center'
          ? 0
          : dir * this.sim.terrain.halfD * 0.22;

    for (let i = 0; i < enemyUnits.length; i++) {
      const u = enemyUnits[i];
      const spreadX = (i - (enemyUnits.length - 1) / 2) * 7;
      u.anchorX = Math.max(-this.sim.terrain.halfW + 12, Math.min(this.sim.terrain.halfW - 12, sectorX + spreadX));
      u.anchorZ = Math.max(-this.sim.terrain.halfD + 12, Math.min(this.sim.terrain.halfD - 12, targetZ));
      u.stance =
        decision.action === 'hold_center' || decision.action === 'screen_and_reserve'
          ? 'hold'
          : decision.action === 'feint_and_probe'
            ? 'skirmish'
            : 'advance';
    }

    this.pushMessage(
      'intel',
      sourceLabel,
      `Action: ${decision.action} -> ${decision.targetSector} (commit=${decision.commitment.toFixed(2)}, fog-safe spotted=${decision.visibleEnemyCount}, ${roundedLatency.toFixed(2)}ms).`,
    );
  }

  private runNeuralNemesisStep(): void {
    const obs = this.getEnemyFogObservation();
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision = decideNeuralNemesis(obs, this.nemesisMemory);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision('neural_nemesis', 495, 'Neural Nemesis', decision, t1 - t0);
  }

  private runDistilledV3Step(): void {
    const obs = this.getEnemyFogObservation();
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision = decideDistilledV3(obs, this.distilledV3Memory);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision('distilled_v3', 275, 'Distilled v3', decision, t1 - t0);
  }

  private runAttentionV2Step(): void {
    const obs = this.getEnemyFogObservation();
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision = decideAttentionV2(obs, this.attentionV2Memory);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision('attention_v2', 495, 'Attention v2', decision, t1 - t0);
  }

  private runAttentionV3Step(): void {
    const obs = this.getEnemyFogObservation();
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision = decideAttentionV3(obs, this.attentionV3Memory);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision('attention_memory_v3', 495, 'Attention v3', decision, t1 - t0);
  }

  private runMetaRouterStep(): void {
    const obs = this.getEnemyFogObservation();
    const route = resolveTheaterMetaRouter(obs.theater);
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision =
      route.resolvedDoctrine === 'neural_nemesis'
        ? decideNeuralNemesis(obs, this.nemesisMemory)
        : route.resolvedDoctrine === 'attention_v2'
          ? decideAttentionV2(obs, this.attentionV2Memory)
          : decideRulesBaseline(obs);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision(
      'theater_meta_router_v1',
      route.paramCount,
      `Meta-Router (${route.shortTag})`,
      decision,
      t1 - t0,
      route.resolvedDoctrine,
      route.weightDigest,
    );
  }

  private runMetaRouterV2Step(): void {
    const obs = this.getEnemyFogObservation();
    const route = resolveTheaterMetaRouterV2(obs.theater);
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision =
      route.resolvedDoctrine === 'attention_memory_v3'
        ? decideAttentionV3(obs, this.attentionV3Memory)
        : decideAttentionV2(obs, this.attentionV2Memory);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision(
      'theater_meta_router_v2',
      route.paramCount,
      `Meta-Router v2 (${route.shortTag})`,
      decision,
      t1 - t0,
      route.resolvedDoctrine,
      route.weightDigest,
    );
  }

  private runMetaRouterV3HybridStep(): void {
    const obs = this.getEnemyFogObservation();
    const routingKey = this.symmetricArenaMode ? this.symmetricArenaId : obs.theater;
    const route = resolveTheaterMetaRouterV3Hybrid(routingKey);
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision =
      route.resolvedDoctrine === 'attention_v2'
        ? decideAttentionV2(obs, this.attentionV2Memory)
        : decideRulesBaseline(obs);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision(
      'theater_meta_router_v3_hybrid',
      route.paramCount,
      `Meta-Router v3 Hybrid (${route.d151SelectedCommander})`,
      decision,
      t1 - t0,
      route.resolvedDoctrine,
      route.weightDigest,
    );
  }

  private runMetaRouterV4Step(): void {
    const obs = this.getEnemyFogObservation();
    const routingKey = this.symmetricArenaMode ? this.symmetricArenaId : obs.theater;
    const route = resolveTheaterMetaRouterV4(routingKey);
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const decision =
      route.resolvedDoctrine === 'attention_v2'
        ? decideAttentionV2(obs, this.attentionV2Memory)
        : decideRulesBaseline(obs);
    const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    this.applyOpponentDecision(
      'theater_meta_router_v4',
      route.paramCount,
      `Meta-Router v4 (${route.d155SelectedCommander})`,
      decision,
      t1 - t0,
      route.resolvedDoctrine,
      route.weightDigest,
    );
  }

  setSpeed(speed: PlaybackSpeed): void {
    if (!PLAYBACK_SPEEDS.includes(speed)) return;
    this.speed = speed;
    this.statusBanner = `Playback speed set to ${speed}x.`;
    this.pushMessage('system', 'Clock', `Simulation pacing set to ${speed}x.`);
  }

  togglePause(): void {
    this.paused = !this.paused;
    this.statusBanner = this.paused ? 'Simulation paused.' : `Simulation running at ${this.speed}x.`;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  setSpectator(enabled: boolean): void {
    this.spectator = enabled;
    if (enabled) this.spectatorUsed = true;
    this.statusBanner = enabled
      ? 'Spectator ON: full ground truth revealed (fog bypassed).'
      : 'Spectator OFF: fog-of-war view restored.';
    this.pushMessage(
      'intel',
      'View',
      enabled ? 'Spectator mode enabled — all units visible.' : 'Spectator mode disabled — fog-of-war restored.',
    );
  }

  toggleSpectator(): void {
    this.setSpectator(!this.spectator);
  }

  // A display frame can be as short as one tick. Sample the replay at
  // fixed simulation times, reserving extra frames for explicit steps.
  stepTicks(ticks: number, captureEndpoint = true): void {
    const count = Math.max(0, Math.floor(ticks));
    if (count > 0 && this.replayIndex !== null) {
      this.replayIndex = null;
    }
    const prevWinner = this.sim.winnerArmyId;
    for (let i = 0; i < count; i++) {
      if (this.sim.winnerArmyId >= 0) break;
      this.sim.step(FIXED_STEP_DT, false);
      let s0NearCenter = 0;
      let s1NearCenter = 0;
      for (const f of this.sim.formations) {
        if (f.aliveCount <= 0) continue;
        const distSq = f.centroidX * f.centroidX + f.centroidZ * f.centroidZ;
        if (distSq <= 35 * 35) {
          if (f.armyId === 0) s0NearCenter += f.aliveCount;
          else if (f.armyId === 1) s1NearCenter += f.aliveCount;
        }
      }
      if (s0NearCenter > s1NearCenter) this.seat0ControlTicks += 1;
      else if (s1NearCenter > s0NearCenter) this.seat1ControlTicks += 1;
      if (this.fieldOrders) {
        const next = this.fieldOpponent(this.sim, this.symmetricArenaId, this.aiDoctrine, this.opponentChanged);
        this.opponentChanged = false;
        if (next) {
          const { route, decision, latencyMs, reports } = next;
          this.lastAiDecisionLatencyMs = latencyMs;
          this.lastNeuralDecision = {
            tick: this.sim.tick, ...decision, doctrine: this.aiDoctrine, resolvedDoctrine: route.resolvedDoctrine,
            resolvedWeightDigest: route.weightDigest, paramCount: route.paramCount,
            visibleEnemyCount: reports, ghostCount: 0, fogSafe: true,
          };
        }
      } else if (this.aiDoctrine === 'neural_nemesis' && this.sim.tick % 20 === 0) {
        this.runNeuralNemesisStep();
      } else if (this.aiDoctrine === 'distilled_v3' && this.sim.tick % 20 === 0) {
        this.runDistilledV3Step();
      } else if (this.aiDoctrine === 'attention_v2' && this.sim.tick % 20 === 0) {
        this.runAttentionV2Step();
      } else if (this.aiDoctrine === 'attention_memory_v3' && this.sim.tick % 20 === 0) {
        this.runAttentionV3Step();
      } else if (this.aiDoctrine === 'theater_meta_router_v1' && this.sim.tick % 20 === 0) {
        this.runMetaRouterStep();
      } else if (this.aiDoctrine === 'theater_meta_router_v2' && this.sim.tick % 20 === 0) {
        this.runMetaRouterV2Step();
      } else if (this.aiDoctrine === 'theater_meta_router_v3_hybrid' && this.sim.tick % 20 === 0) {
        this.runMetaRouterV3HybridStep();
      } else if (this.aiDoctrine === 'theater_meta_router_v4' && this.sim.tick % 20 === 0) {
        this.runMetaRouterV4Step();
      }
      if (this.mode === 'rescue') {
        const prevRescued = this.rescue.rescuedHeadcount;
        const stepped = stepRescueState(this.rescue, this.sim.tick, this.intentPlan);
        this.rescue = stepped.state;
        if (this.subsystems.medicRescueEnabled && this.rescue.rescuedHeadcount > prevRescued) {
          this.rescuesCount += this.rescue.rescuedHeadcount - prevRescued;
        }
        if (
          !this.subsystems.bridgeArbitrationEnabled &&
          this.sim.tick % 20 === 0 &&
          (this.rescue.bridgeState === 'threatened' || this.rescue.bridgeState === 'damaged') &&
          this.rescue.groups.some((g) => g.status === 'queued' || g.status === 'crossing')
        ) {
          this.deadlocksCount += 1;
        }
        for (const ev of stepped.events) {
          this.pushMessage('contact', 'Rescue', ev);
          this.recordReplayFrame(ev.slice(0, 48));
        }
      } else if (this.sim.tick % 20 === 0) {
        if (this.subsystems.medicRescueEnabled) {
          const own = this.sim.formations.filter((f) => f.armyId === this.activeSide);
          const woundedCount = own.filter((f) => f.aliveCount > 0 && f.aliveCount < f.initialCount).length;
          if (woundedCount > 0) this.rescuesCount += 1;
        }
        if (!this.subsystems.bridgeArbitrationEnabled) {
          const congested = this.sim.formations.filter((f) => f.armyId === this.activeSide && f.aliveCount > 0 && f.routingCount > 0).length;
          if (congested > 0) this.deadlocksCount += 1;
        }
      }
      if (this.sim.tick % 20 === 0) {
        this.recordReplayFrame();
      } else if (this.fieldOrders) {
        // Advance contact memory on simulation ticks, independent of repaint speed.
        this.buildFogSnapshot(false);
      }
    }
    if (count > 0 && captureEndpoint) {
      this.recordReplayFrame();
    }
    if (prevWinner < 0 && this.sim.winnerArmyId >= 0) {
      this.paused = true;
      this.aarOpen = true;
      const label =
        this.sim.winnerArmyId === 2
          ? 'Battle ended in a draw.'
          : `Battle complete — winner: Side ${this.sim.winnerArmyId}.`;
      this.recordReplayFrame('Battle complete');
      this.pushMessage('outcome', 'HQ', label);
      this.statusBanner = label;
    }
  }

  stepNextDecision(): void {
    this.paused = true;
    const before = this.sim.tick;
    this.stepTicks(this.decisionStepTicks);
    const advanced = this.sim.tick - before;
    this.recordReplayFrame(`Decision beat (t=${formatSimTime(this.sim.time)})`);
    this.pushMessage('system', 'Clock', `Stepped ${advanced} ticks to next decision beat (t=${formatSimTime(this.sim.time)}).`);
    this.statusBanner = `Paused at decision beat t=${formatSimTime(this.sim.time)} (tick ${this.sim.tick}).`;
  }

  /* ── v3 Fog-Safe Replay Scrubber ───────────────────────────────────────── */

  getReplayFrames(): readonly ReplayFrame[] {
    return this.replayFrames;
  }

  getReplayFrame(index: number): ReplayFrame | null {
    if (this.replayFrames.length === 0) return null;
    const safeIdx = clampReplayIndex(index, this.replayFrames.length);
    return this.replayFrames[safeIdx] ?? null;
  }

  seekReplay(index: number): void {
    if (this.replayFrames.length === 0) return;
    this.paused = true;
    this.replayIndex = clampReplayIndex(index, this.replayFrames.length);
    const frame = this.replayFrames[this.replayIndex];
    this.statusBanner = `Replay scrubbing frame ${this.replayIndex + 1}/${this.replayFrames.length} (tick ${frame.tick}, ${this.spectator ? 'Spectator' : 'Fog-Safe'}).`;
  }

  stepReplay(delta: number): void {
    if (this.replayFrames.length === 0) return;
    const base = this.replayIndex ?? this.replayFrames.length - 1;
    this.seekReplay(base + Math.round(delta));
  }

  exitReplay(): void {
    this.replayIndex = null;
    this.statusBanner = `Returned to live view (tick ${this.sim.tick}).`;
  }

  /* ── v3 Tactical Heatmap Overlay ───────────────────────────────────────── */

  setHeatmapLayer(layer: HeatmapLayer): void {
    if (!HEATMAP_LAYERS.includes(layer)) return;
    this.heatmapLayer = layer;
    this.statusBanner =
      layer === 'off'
        ? 'Tactical heatmap overlay hidden.'
        : `Tactical heatmap layer set to ${layer.toUpperCase()} (${this.spectator ? 'Spectator' : 'Fog-Safe'}).`;
  }

  getHeatmap(): TacticalHeatmapGrid {
    return computeTacticalHeatmap(this.resolveActiveSnapshot(), { layer: this.heatmapLayer });
  }

  /* ── v3 Portable AAR Exporter & Verifier ───────────────────────────────── */

  exportAarJson(): string {
    return encodeAarJson(this.buildAarReport(), {
      replayFrameCount: this.replayFrames.length,
      heatmap: this.getHeatmap(),
    });
  }

  exportAarMarkdown(): string {
    return encodeAarMarkdown(this.buildAarReport(), {
      replayFrameCount: this.replayFrames.length,
      heatmap: this.getHeatmap(),
    });
  }

  verifyAarImport(raw: string): { ok: true; bundle: AarExportBundle } | { ok: false; error: string } {
    const result = verifyAarJson(raw);
    if (result.ok) {
      this.statusBanner = `AAR verified: ${result.bundle.mode} seed ${result.bundle.seed} (checksum ${result.bundle.checksum}).`;
    } else {
      this.statusBanner = `AAR verification failed: ${result.error}`;
    }
    return result;
  }

  /* ── v3.5 Crash-Recovery Checkpoint Export & Import ────────────────────── */

  exportCheckpoint(): string {
    const route = this.getResolvedDoctrineInfo();
    const s0 = buildSideSummary(this.sim, 0);
    const s1 = buildSideSummary(this.sim, 1);
    // Older drills retain their original checkpoint format. New field games
    // compare the simulation snapshot instead of the shorter HUD fingerprint.
    const fingerprint = this.fieldOrders ? this.sim.getStateDigest() : this.sim.getStateHash();
    const json = exportCheckpointJson({
      mode: this.mode,
      seed: this.seed,
      missionId: this.missionId,
      activeSide: this.activeSide,
      intentPlan: this.intentPlan,
      aiDoctrine: this.aiDoctrine,
      resolvedDoctrine: route.resolvedDoctrine,
      resolvedWeightDigest: route.weightDigest,
      refusalGateMode: this.refusalGateMode,
      subsystems: { ...this.subsystems },
      ...(
        this.initialSubsystems.refusalGateEnabled !== this.subsystems.refusalGateEnabled ||
        this.initialSubsystems.medicRescueEnabled !== this.subsystems.medicRescueEnabled ||
        this.initialSubsystems.bridgeArbitrationEnabled !== this.subsystems.bridgeArbitrationEnabled
          ? { initialSubsystems: { ...this.initialSubsystems } }
          : {}
      ),
      ...(this.fieldOrders ? { fieldOrders: true } : {}),
      ...(this.symmetricArenaMode
        ? { symmetricArenaMode: true, symmetricArenaId: this.symmetricArenaId }
        : {}),
      speed: this.speed,
      spectator: this.spectator,
      spectatorUsed: this.spectatorUsed,
      decisionStepTicks: this.decisionStepTicks,
      decisionsIssued: this.decisionsIssued,
      tick: this.sim.tick,
      simTime: this.sim.time,
      stateHash: fingerprint,
      sides: [s0, s1],
      waypoints: this.waypoints.map((wp) => ({ x: wp.x, z: wp.z })),
      ...(this.mode === 'puzzle' ? { puzzleId: this.puzzle.puzzleId } : {}),
      ...(this.mode === 'campaign' ? { campaignToken: this.exportCampaignForkToken() } : {}),
      ...(this.commandLog.some(c => c.kind === 'ai_doctrine') ? { initialAiDoctrine: this.initialAiDoctrine } : {}),
      ...(this.commandLog.some(c => c.kind === 'refusal_gate') ? { initialRefusalGateMode: this.initialRefusalGateMode } : {}),
      ...(new Set(this.commandLog.map(c => JSON.stringify(c))).size !== this.commandLog.length
        ? { orderedCommandCount: this.commandLog.length } : {}),
      ...(this.initialIntentPlan !== this.intentPlan || this.commandLog.some(c => c.kind === 'plan' || c.kind === 'puzzle_choice' || c.kind === 'field') ? { initialIntentPlan: this.initialIntentPlan } : {}),
      commandLog: this.commandLog.map((c) => ({ ...c })),
    });
    this.checkpointStatus = `Checkpoint exported at tick ${this.sim.tick} (${json.length} bytes, hash ${fingerprint}).`;
    this.statusBanner = this.checkpointStatus;
    return json;
  }

  importCheckpoint(raw: string): RestoreResult {
    const steps = this.restoreSteps(raw);
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
  }

  /** Let the UI yield between short bursts of replay and discard the
   * isolated reconstruction if cancelled. Only the last step commits. */
  *restoreSteps(raw: string): Generator<{ tick: number; total: number }, RestoreResult> {
    const verified = verifyCheckpointJson(raw);
    if (!verified.ok) {
      this.checkpointStatus = `Checkpoint REJECTED: ${verified.error}`;
      this.statusBanner = this.checkpointStatus;
      return verified;
    }

    const cp = verified.payload;
    const initialAiDoctrine = cp.initialAiDoctrine ?? cp.aiDoctrine;
    const initialIntentPlan: IntentPlanId =
      cp.initialIntentPlan ??
      (cp.commandLog.length > 0 && cp.commandLog[0].tick === 0 && cp.commandLog[0].kind === 'plan'
        ? cp.commandLog[0].planId
        : cp.intentPlan);
    const initialSubsystems: CombinedOpsSubsystemConfig | undefined =
      cp.initialSubsystems ?? cp.subsystems;

    // Replay deterministically inside an isolated session before mutating live state.
    const rebuilt = new CommandRoomSession({
      mode: cp.mode,
      seed: cp.seed,
      missionId: cp.missionId as CommandRoomMissionId,
      activeSide: cp.activeSide,
      intentPlan: initialIntentPlan,
      aiDoctrine: initialAiDoctrine,
      refusalGateMode: cp.initialRefusalGateMode ?? cp.refusalGateMode,
      ...(initialSubsystems ? { subsystems: initialSubsystems } : {}),
      fieldOrders: cp.fieldOrders,
      symmetricArenaMode: cp.symmetricArenaMode ?? false,
      ...(cp.symmetricArenaId ? { symmetricArenaId: cp.symmetricArenaId } : {}),
      speed: cp.speed,
      spectator: cp.spectator,
      decisionStepTicks: cp.decisionStepTicks,
      puzzleId: cp.puzzleId,
    });
    if (cp.campaignToken) {
      const result = rebuilt.importCampaignForkToken(cp.campaignToken);
      if (!result.ok || rebuilt.seed !== cp.seed || rebuilt.missionId !== cp.missionId) {
        return { ok: false, error: 'Checkpoint campaign does not match this battle.' };
      }
    }
    rebuilt.replayingCheckpoint = true;
    let currentTick = 0;
    function* advance(to: number) {
      while (currentTick < to) {
        const count = Math.min(10, to - currentTick);
        currentTick += count;
        rebuilt.stepTicks(count, currentTick === to);
        if (rebuilt.sim.tick !== currentTick) break;
        if (currentTick < cp.tick) yield { tick: currentTick, total: cp.tick };
      }
    }
    try {
      for (const cmd of cp.commandLog) {
        yield* advance(cmd.tick);
        switch (cmd.kind) {
          case 'field':
            if (!rebuilt.issueFieldOrder(cmd.order, cmd.group)) return { ok: false, error: 'Invalid field order in saved battle.' };
            break;
          case 'plan':
            rebuilt.applyIntentPlan(cmd.planId);
            break;
          case 'waypoint':
            rebuilt.addWaypoint(cmd.x, cmd.z);
            break;
          case 'clear_waypoints':
            rebuilt.clearWaypoints();
            break;
          case 'ai_doctrine':
            rebuilt.setAiDoctrine(cmd.doctrine);
            break;
          case 'refusal_gate':
            rebuilt.setRefusalGateMode(cmd.mode);
            break;
          case 'subsystem_toggle':
            rebuilt.setSubsystemEnabled(cmd.subsystem, cmd.enabled);
            break;
          case 'rescue_reroute':
            rebuilt.rerouteToEastFord();
            break;
          case 'puzzle_choice':
            rebuilt.submitPuzzleChoice(cmd.choiceId);
            break;
          case 'puzzle_reveal':
            rebuilt.revealPuzzleOutcome();
            break;
        }
      }
      yield* advance(cp.tick);
    } finally {
      rebuilt.replayingCheckpoint = false;
    }

    const rebuiltHash = cp.fieldOrders ? rebuilt.sim.getStateDigest() : rebuilt.sim.getStateHash();
    const rebuiltRoute = rebuilt.getResolvedDoctrineInfo();
    if (rebuilt.sim.tick !== cp.tick || rebuiltHash !== cp.stateHash) {
      const err = `Checkpoint parity mismatch (expected tick=${cp.tick} hash=${cp.stateHash}, got tick=${rebuilt.sim.tick} hash=${rebuiltHash}).`;
      this.checkpointStatus = `Checkpoint REJECTED: ${err}`;
      this.statusBanner = this.checkpointStatus;
      return { ok: false, error: err };
    }
    if (
      rebuiltRoute.resolvedDoctrine !== cp.resolvedDoctrine ||
      rebuiltRoute.weightDigest !== cp.resolvedWeightDigest
    ) {
      const err = `Checkpoint router digest mismatch (expected ${cp.resolvedDoctrine}/${cp.resolvedWeightDigest}, got ${rebuiltRoute.resolvedDoctrine}/${rebuiltRoute.weightDigest}).`;
      this.checkpointStatus = `Checkpoint REJECTED: ${err}`;
      this.statusBanner = this.checkpointStatus;
      return { ok: false, error: err };
    }
    if (rebuilt.aiDoctrine !== cp.aiDoctrine || rebuilt.refusalGateMode !== cp.refusalGateMode ||
      rebuilt.intentPlan !== cp.intentPlan || rebuilt.symmetricArenaMode !== !!cp.symmetricArenaMode ||
      rebuilt.decisionsIssued !== cp.decisionsIssued ||
      Math.abs(rebuilt.sim.time - cp.simTime) > 0.001 ||
      JSON.stringify(rebuilt.waypoints.map(({ x, z }) => ({ x, z }))) !== JSON.stringify(cp.waypoints) ||
      cp.sides.some((side, i) => JSON.stringify(side) !== JSON.stringify(buildSideSummary(rebuilt.sim, i as 0 | 1)))) {
      const error = 'Checkpoint orders or totals disagree with replay.';
      this.checkpointStatus = this.statusBanner = 'Checkpoint REJECTED: ' + error;
      return { ok: false, error };
    }
    if (cp.subsystems !== undefined) {
      const rs = rebuilt.subsystems;
      if (
        rs.refusalGateEnabled !== cp.subsystems.refusalGateEnabled ||
        rs.medicRescueEnabled !== cp.subsystems.medicRescueEnabled ||
        rs.bridgeArbitrationEnabled !== cp.subsystems.bridgeArbitrationEnabled
      ) {
        const err = 'Checkpoint subsystem state mismatch after deterministic replay.';
        this.checkpointStatus = `Checkpoint REJECTED: ${err}`;
        this.statusBanner = this.checkpointStatus;
        return { ok: false, error: err };
      }
    }

    // Commit verified restored state atomically
    Object.assign(this, rebuilt);
    this.paused = true;
    this.aarOpen = false;
    this.spectatorUsed = cp.spectatorUsed;
    this.commandLog = cp.commandLog.map((c) => ({ ...c }));
    this.checkpointStatus = `Checkpoint restored bit-exact at tick ${cp.tick} (hash ${rebuiltHash}, checksum ${cp.checksum}).`;
    this.statusBanner = this.checkpointStatus;
    return { ok: true, payload: cp };
  }

  selectUnit(unitIndex: number | null): void {
    this.selectedUnitIndex = unitIndex;
    if (unitIndex === null) return;
    const unit = this.resolveActiveSnapshot().units.find(u => u.index === unitIndex);
    if (unit) this.statusBanner = (unit.isGhost ? 'Last seen · ' : 'Selected · ') + unit.name + ' (' + unit.alive + '/' + unit.initial + ').';
  }

  pickUnitAtWorld(wx: number, wz: number, hitRadius = 8): UnitMarker | null {
    const snap = this.resolveActiveSnapshot();
    let best: UnitMarker | null = null;
    let bestDist = hitRadius * hitRadius;
    for (const u of snap.units) {
      const dx = u.x - wx;
      const dz = u.z - wz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestDist) {
        bestDist = d2;
        best = u;
      }
    }
    this.selectUnit(best ? best.index : null);
    return best;
  }

  setDrawingRoute(drawing: boolean): void {
    this.drawingRoute = drawing;
    this.statusBanner = drawing
      ? 'Route draw mode ON: click or tap the map to plot waypoints.'
      : 'Route draw mode OFF.';
  }

  addWaypoint(wx: number, wz: number): Waypoint {
    return this.plotWaypoint(wx, wz, true);
  }

  private plotWaypoint(wx: number, wz: number, record: boolean): Waypoint {
    const x = Math.round(Math.max(-this.sim.terrain.halfW + 8, Math.min(this.sim.terrain.halfW - 8, wx)) * 10) / 10;
    const z = Math.round(Math.max(-this.sim.terrain.halfD + 8, Math.min(this.sim.terrain.halfD - 8, wz)) * 10) / 10;
    if (record) this.recordCommand({ tick: this.sim.tick, kind: 'waypoint', x, z });
    const wp: Waypoint = { id: `wp-${this.waypointSeq++}`, x, z, label: `WP${this.waypoints.length + 1}` };
    if (this.waypoints.length >= 12) {
      this.waypoints.shift();
    }
    this.waypoints.push(wp);
    this.decisionsIssued += 1;
    applyPlanToSim(this.sim, this.activeSide, this.intentPlan, this.waypoints);
    this.pushMessage('order', 'Route', `Waypoint ${wp.label} plotted at (${x}, ${z}).`);
    this.statusBanner = `Plotted ${wp.label} at (${x}, ${z}).`;
    return wp;
  }

  clearWaypoints(): void {
    this.recordCommand({ tick: this.sim.tick, kind: 'clear_waypoints' });
    this.waypoints = [];
    this.pushMessage('order', 'Route', 'Cleared plotted waypoint route.');
    this.statusBanner = 'Waypoint route cleared.';
  }

  setAarOpen(open: boolean): void {
    this.aarOpen = open;
  }

  setCompareOpen(open: boolean): void {
    this.compareOpen = open;
    if (open && !this.comparison) {
      this.computeComparison();
    }
  }

  setChallengeOpen(open: boolean): void {
    this.challengeOpen = open;
  }

  computeComparison(baselinePlan?: IntentPlanId, candidatePlan?: IntentPlanId, ticks = 80): EqualTimeComparison {
    const base = baselinePlan ?? 'hold-crossing';
    const cand = candidatePlan ?? (this.intentPlan === base ? 'rescue-escort' : this.intentPlan);
    this.comparison = runEqualTimeComparison(this.seed, this.missionId, this.activeSide, base, cand, ticks, this.mode);
    this.statusBanner = `Equal-time comparison computed (${ticks} ticks: ${base} vs ${cand}).`;
    return this.comparison;
  }

  exportChallenge(): string {
    return exportChallengeCode({
      mode: this.mode,
      seed: this.seed,
      missionId: this.missionId,
      intentPlan: this.intentPlan,
      activeSide: this.activeSide,
      speed: this.speed,
      waypoints: this.waypoints,
      modeContext: this.symmetricArenaMode
        ? { arena: this.symmetricArenaId, fieldOrders: this.fieldOrders, opponent: this.aiDoctrine, gate: this.refusalGateMode }
        : this.mode === 'puzzle'
          ? { puzzleId: this.puzzle.puzzleId }
          : this.mode === 'campaign'
            ? { campaignDay: this.campaign.day, engagementId: this.campaign.currentEngagement.id }
            : this.mode === 'rescue'
              ? { rescueAlternate: this.rescue.alternateRoute }
              : undefined,
    });
  }

  importChallenge(raw: string): { ok: true } | { ok: false; error: string } {
    const result = importChallengeCode(raw);
    if (!result.ok) {
      this.statusBanner = `Challenge import failed: ${result.error}`;
      return result;
    }
    const p = result.payload;
    this.restart({
      fieldOrders: p.modeContext?.fieldOrders, symmetricArenaMode: !!p.modeContext?.arena,
      symmetricArenaId: p.modeContext?.arena, aiDoctrine: p.modeContext?.opponent ?? 'scripted',
      refusalGateMode: p.modeContext?.gate ?? 'rules', subsystems: {},
      mode: p.mode, seed: p.seed, missionId: p.missionId as CommandRoomMissionId,
      activeSide: p.activeSide, intentPlan: p.intentPlan, speed: p.speed, puzzleId: p.modeContext?.puzzleId });
    if (p.mode === 'rescue' && p.modeContext?.rescueAlternate === 'east_ford') {
      this.rerouteToEastFord();
      this.clearWaypoints();
    }
    for (const point of p.waypoints) this.addWaypoint(point.x, point.z);
    if (!this.fieldOrders) this.applyIntentPlan(p.intentPlan);
    this.pushMessage('system', 'Challenge', `Imported ${p.mode} seed ${this.seed} (${p.partition}), plan=${p.intentPlan}, ${this.waypoints.length} waypoints.`);
    this.statusBanner = `Challenge loaded: ${p.mode} · seed ${this.seed} (${p.partition}).`;
    return { ok: true };
  }

  reset(newSeed?: number): void {
    this.restart({
      seed: newSeed ?? this.seed, mode: this.mode,
      missionId: this.mode === 'campaign' ? undefined : this.missionId,
      fieldOrders: this.fieldOrders, symmetricArenaMode: this.symmetricArenaMode, symmetricArenaId: this.symmetricArenaId,
    });
    this.statusBanner = `Session reset on ${this.mode} · seed ${this.seed}.`;
  }
}
