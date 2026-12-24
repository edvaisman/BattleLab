export const SEED_MIN = 139_000_000;
export const SEED_DEV_MAX = 139_849_999;
export const SEED_SEALED_MIN = 139_850_000;
export const SEED_MAX = 139_999_999;
export const SEED_DEFAULT = 139_100_001;

export const SEED_D78_MIN = 146_000_000;
export const SEED_D78_DEV_MAX = 146_849_999;
export const SEED_D78_SEALED_MIN = 146_850_000;
export const SEED_D78_MAX = 146_999_999;
export const SEED_D78_DEFAULT = 146_100_001;

export const SEED_D85_MIN = 153_000_000;
export const SEED_D85_DEV_MAX = 153_849_999;
export const SEED_D85_SEALED_MIN = 153_850_000;
export const SEED_D85_MAX = 153_999_999;
export const SEED_D85_DEFAULT = 153_100_001;

export const SEED_D87_MIN = 155_000_000;
export const SEED_D87_DEV_MAX = 155_849_999;
export const SEED_D87_SEALED_MIN = 155_850_000;
export const SEED_D87_MAX = 155_999_999;
export const SEED_D87_DEFAULT = 155_100_001;

export const SEED_D91_MIN = 159_000_000;
export const SEED_D91_DEV_MAX = 159_849_999;
export const SEED_D91_SEALED_MIN = 159_850_000;
export const SEED_D91_MAX = 159_999_999;
export const SEED_D91_DEFAULT = 159_100_001;

export const SEED_D94_MIN = 162_000_000;
export const SEED_D94_DEV_MAX = 162_849_999;
export const SEED_D94_SEALED_MIN = 162_850_000;
export const SEED_D94_MAX = 162_999_999;
export const SEED_D94_DEFAULT = 162_100_001;

export const SEED_D98_MIN = 166_000_000;
export const SEED_D98_DEV_MAX = 166_849_999;
export const SEED_D98_SEALED_MIN = 166_850_000;
export const SEED_D98_MAX = 166_999_999;
export const SEED_D98_DEFAULT = 166_100_001;

export const SEED_D101_MIN = 169_000_000;
export const SEED_D101_DEV_MAX = 169_849_999;
export const SEED_D101_SEALED_MIN = 169_850_000;
export const SEED_D101_MAX = 169_999_999;
export const SEED_D101_DEFAULT = 169_100_001;

export const SEED_D104_MIN = 172_000_000;
export const SEED_D104_DEV_MAX = 172_849_999;
export const SEED_D104_SEALED_MIN = 172_850_000;
export const SEED_D104_MAX = 172_999_999;
export const SEED_D104_DEFAULT = 172_100_001;

export const SEED_D108_MIN = 176_000_000;
export const SEED_D108_DEV_MAX = 176_849_999;
export const SEED_D108_SEALED_MIN = 176_850_000;
export const SEED_D108_MAX = 176_999_999;
export const SEED_D108_DEFAULT = 176_100_001;

export const SEED_D115_MIN = 183_000_000;
export const SEED_D115_DEV_MAX = 183_849_999;
export const SEED_D115_SEALED_MIN = 183_850_000;
export const SEED_D115_MAX = 183_999_999;
export const SEED_D115_DEFAULT = 183_100_001;

export const SEED_D125_MIN = 193_000_000;
export const SEED_D125_DEV_MAX = 193_849_999;
export const SEED_D125_SEALED_MIN = 193_850_000;
export const SEED_D125_MAX = 193_999_999;
export const SEED_D125_DEFAULT = 193_100_001;

export const SEED_D129_MIN = 197_000_000;
export const SEED_D129_DEV_MAX = 197_849_999;
export const SEED_D129_SEALED_MIN = 197_850_000;
export const SEED_D129_MAX = 197_999_999;
export const SEED_D129_DEFAULT = 197_100_001;

export const SEED_D133_MIN = 201_000_000;
export const SEED_D133_DEV_MAX = 201_849_999;
export const SEED_D133_SEALED_MIN = 201_850_000;
export const SEED_D133_MAX = 201_999_999;
export const SEED_D133_DEFAULT = 201_100_001;

export const ASHFORD_ENGAGEMENT_IDS = [
  'eng-1-bridgehead',
  'eng-2-crossroads',
  'eng-3-fallback-woods',
  'eng-3-rally-mill',
  'eng-4-meadow-ford',
  'eng-5-east-depot',
  'eng-5-west-flank',
  'eng-6-rail-cut',
  'eng-7-citadel-approach',
  'eng-8-decisive-finale',
  'eng-bonus-convoy-screen',
  'eng-bonus-home-defense',
] as const;
export type AshfordEngagementId = (typeof ASHFORD_ENGAGEMENT_IDS)[number];

export type SeedPartition = 'dev' | 'sealed';

export type CommandRoomMode = 'standard' | 'rescue' | 'campaign' | 'puzzle';

export interface CommandRoomModeSpec {
  id: CommandRoomMode;
  label: string;
  shortLabel: string;
  summary: string;
  defaultMissionId: string;
}

export const COMMAND_ROOM_MODES: readonly CommandRoomModeSpec[] = [
  {
    id: 'standard',
    label: 'Standard Battle',
    shortLabel: 'Battle',
    summary: 'Fog-safe tactical battle with 3 one-tap intent plans and equal-time comparison.',
    defaultMissionId: 'court',
  },
  {
    id: 'rescue',
    label: 'Bridge Rescue',
    shortLabel: 'Rescue',
    summary: 'No One Left Behind: protect the convoy, react to bridge loss, and extract via East Ford.',
    defaultMissionId: 'junction',
  },
  {
    id: 'campaign',
    label: 'Ashford Campaign',
    shortLabel: 'Campaign',
    summary: '8-day branching season on Ashford Valley with 7-dimension carryover and fork tokens.',
    defaultMissionId: 'ridge',
  },
  {
    id: 'puzzle',
    label: 'Surprise Puzzles',
    shortLabel: 'Puzzles',
    summary: 'D70 5/5 delayed-payoff tactical puzzles with pause-and-decide cards and AAR reveal.',
    defaultMissionId: 'crossroads',
  },
] as const;

export type IntentPlanId = 'rescue-escort' | 'hold-crossing' | 'ordered-withdrawal';

export interface IntentPlanSpec {
  id: IntentPlanId;
  label: string;
  shortLabel: string;
  summary: string;
  stance: 'attack' | 'hold' | 'withdraw';
  reserveRatio: number;
}

export const INTENT_PLANS: readonly IntentPlanSpec[] = [
  {
    id: 'rescue-escort',
    label: 'Rescue / Escort',
    shortLabel: 'Rescue',
    summary: 'Commit vanguard to clear the lane and escort the exposed column past the crossing.',
    stance: 'attack',
    reserveRatio: 0.2,
  },
  {
    id: 'hold-crossing',
    label: 'Hold Crossing + Reserve',
    shortLabel: 'Hold',
    summary: 'Anchor the near bank at the crossing while holding a mobile reserve behind center.',
    stance: 'hold',
    reserveRatio: 0.35,
  },
  {
    id: 'ordered-withdrawal',
    label: 'Ordered Withdrawal',
    shortLabel: 'Withdraw',
    summary: 'Break contact in sequence and fall back under covering screens to the rally line.',
    stance: 'withdraw',
    reserveRatio: 0.4,
  },
] as const;

export const PLAYBACK_SPEEDS = [0.25, 1, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export interface Waypoint {
  id: string;
  x: number;
  z: number;
  label?: string;
}

export interface UnitMarker {
  index: number;
  id: string;
  name: string;
  side: 0 | 1;
  unitType: string;
  x: number;
  z: number;
  facing: number;
  width: number;
  depth: number;
  alive: number;
  initial: number;
  routing: number;
  engaged: number;
  morale: number;
  sightRadius: number;
  visible: boolean;
  isGhost: boolean;
  selected: boolean;
}

export type ObjectiveKind =
  | 'crossing'
  | 'rally'
  | 'escort'
  | 'bridge'
  | 'ford'
  | 'sector'
  | 'depot_west'
  | 'depot_south'
  | 'depot_center';

export interface ObjectiveMarker {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
  kind: ObjectiveKind;
}

export interface FogSnapshot {
  mode: CommandRoomMode;
  tick: number;
  simTime: number;
  worldHalfW: number;
  worldHalfD: number;
  activeSide: 0 | 1;
  spectator: boolean;
  fogActive: boolean;
  bridgeState?: BridgeState;
  routeLinks?: Array<{ fromId: string; toId: string; status: 'intact' | 'congested' | 'severed' }>;
  units: UnitMarker[];
  objectives: ObjectiveMarker[];
  waypoints: Waypoint[];
}

export type MessageSeverity = 'order' | 'contact' | 'intel' | 'system' | 'outcome';

export interface DatedMessage {
  id: number;
  tick: number;
  simTimeLabel: string;
  dateStamp: string;
  severity: MessageSeverity;
  source: string;
  text: string;
}

export interface SideSummaryView {
  side: 0 | 1;
  initial: number;
  alive: number;
  casualties: number;
  routing: number;
  withdrawn: number;
  kills: number;
  avgMorale: number;
  avgCohesion: number;
}

/* ── Bridge Rescue (D43 `no_one_left_behind`) ────────────────────────────── */

export type BridgeState = 'intact' | 'threatened' | 'damaged' | 'destroyed';
export type RescueGroupStatus = 'queued' | 'crossing' | 'rerouted' | 'rescued' | 'lost';

export interface RescueGroupState {
  id: string;
  label: string;
  kind: 'wagon' | 'escort' | 'rearguard';
  headcount: number;
  progressPct: number;
  status: RescueGroupStatus;
}

export interface RescueHudState {
  scenarioId: 'no_one_left_behind_300';
  bridgeState: BridgeState;
  bridgeIntegrityPct: number;
  bridgeLostAtTick: number | null;
  reportArrivedTick: number | null;
  alternateRoute: 'none' | 'east_ford';
  groups: RescueGroupState[];
  rescuedGroups: number;
  totalGroups: number;
  rescuedHeadcount: number;
  totalHeadcount: number;
  rescueProgressPct: number;
  extractionDeadlineTick: number;
  rearGuardHoldTicks: number;
  outcome: 'ongoing' | 'rescued_all' | 'partial_rescue' | 'raider_victory';
}

/* ── Ashford Valley 8-Day Campaign (D52 `ashford_valley_theater`) ────────── */

export type SectorControl = 'friendly' | 'enemy' | 'contested';
export type SupplyRouteStatus = 'intact' | 'congested' | 'severed';

export interface CampaignSectorState {
  id: string;
  name: string;
  control: SectorControl;
  x: number;
  z: number;
}

export interface CampaignSupplyRouteState {
  id: string;
  label: string;
  fromSector: string;
  toSector: string;
  status: SupplyRouteStatus;
  throughputRatio: number;
}

export interface CampaignEngagementSpec {
  id: string;
  day: number;
  title: string;
  sectorId: string;
  missionId: string;
  recoveryKind?: 'rearguard_woods' | 'rally_mill';
  restRecovery: number;
  baseResupplyRatio: number;
  nextIds: readonly string[];
  summary: string;
}

export interface CampaignOfficerState {
  id: string;
  name: string;
  status: 'available' | 'wounded' | 'exhausted';
  recoveryDays: number;
  moraleBonus: number;
}

export interface CampaignCarryoverState {
  territoryFriendly: number;
  territoryContested: number;
  territoryEnemy: number;
  suppliesRemaining: number;
  suppliesInitial: number;
  officersAvailable: number;
  officersTotal: number;
  exhaustedFormations: number;
  avgFatiguePct: number;
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  commitmentsCount: number;
  sightingsCount: number;
}

export interface CampaignTokenPayload {
  v: 1;
  kind: 'battlelab-ashford-campaign-token';
  theaterId: 'ashford_valley_theater';
  seed: number;
  partition: SeedPartition;
  day: number;
  currentEngagementId: string;
  completedEngagementIds: string[];
  suppliesRemaining: number;
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  consecutiveDefeats: number;
  sectorControl: Record<string, SectorControl>;
  checksum: string;
}

export interface CampaignHudState {
  theaterId: 'ashford_valley_theater';
  day: number;
  maxDays: number;
  currentEngagement: CampaignEngagementSpec;
  completedEngagements: Array<{
    engagementId: string;
    day: number;
    title: string;
    outcome: 'victory' | 'defeat' | 'draw';
    friendlyLosses: number;
    enemyLosses: number;
    suppliesAfter: number;
  }>;
  nextOptions: CampaignEngagementSpec[];
  sectors: CampaignSectorState[];
  supplyRoutes: CampaignSupplyRouteState[];
  officers: CampaignOfficerState[];
  carryover: CampaignCarryoverState;
  consecutiveDefeats: number;
  outcome: 'ongoing' | 'victory' | 'defeat' | 'draw';
  lossReason: 'none' | 'army_destroyed' | 'finale_defeated' | 'supply_collapse' | 'consec_defeats_home_lost';
  stateDigest: string;
}

/* ── D70 5/5 Surprise Puzzles ────────────────────────────────────────────── */

export type PuzzleId = 'd70-v4-trimmed-depot-west' | 'd70-v5-report-conditioned-flank';
export type PuzzleChoiceId = 'candidate' | 'obvious_alternative' | 'hold_default';

export interface PuzzleCheckResult {
  checkName: string;
  passed: boolean;
  shortTermDelta: number;
  terminalDelta: number;
  detail: string;
}

export interface PuzzleBenchmarkSnapshot {
  partition: SeedPartition;
  referenceSeed: number;
  checksPassed: number;
  checksTotal: number;
  verdict: 'robust_surprise' | 'promising_partial' | 'fell_apart';
  shortTermDelta: number;
  terminalDelta: number;
  delayedPayoffSignature: boolean;
  checks: readonly PuzzleCheckResult[];
}

export interface PuzzleSpec {
  id: PuzzleId;
  title: string;
  shortTitle: string;
  scenario: 'v4_supply_lines';
  missionId: string;
  decisionTick: number;
  shortTermTick: number;
  horizonTick: number;
  visibleOwnCount: number;
  visibleOtherReportsCount: number;
  reportSummary: string;
  decisiveTrigger: string;
  prompt: string;
  options: readonly {
    id: PuzzleChoiceId;
    label: string;
    intentPlan: IntentPlanId;
    description: string;
  }[];
  devBenchmark: PuzzleBenchmarkSnapshot;
  sealedBenchmark: PuzzleBenchmarkSnapshot;
  antiExploitClean: boolean;
  fogViewOk: boolean;
}

export interface PuzzleHudState {
  puzzleId: PuzzleId;
  spec: PuzzleSpec;
  activeBenchmark: PuzzleBenchmarkSnapshot;
  pausedAtDecisionBeat: boolean;
  chosenOption: PuzzleChoiceId | null;
  decisionLocked: boolean;
  continuationRevealed: boolean;
  playerMatchedBestLine: boolean | null;
}

/* ── Shared AAR / Comparison / Challenge ─────────────────────────────────── */

export type AiDoctrine =
  | 'scripted'
  | 'neural_nemesis'
  | 'distilled_v3'
  | 'attention_v2'
  | 'attention_memory_v3'
  | 'theater_meta_router_v1'
  | 'theater_meta_router_v2';
export type ResolvedDoctrineId =
  | 'scripted'
  | 'neural_nemesis'
  | 'distilled_v3'
  | 'attention_v2'
  | 'attention_memory_v3'
  | 'rules_baseline';
export type RefusalGateMode = 'rules' | 'mlp_v4';

export interface RefusalEventRecord {
  id: number;
  tick: number;
  simTimeLabel: string;
  formationIndex: number;
  formationName: string;
  planId: IntentPlanId;
  gateMode: RefusalGateMode;
  refuseProb: number;
  threshold: number;
  action: string;
  rationale: string;
  reasonLabel: string;
}

export interface NeuralDecisionRecord {
  tick: number;
  action: string;
  targetSector: 'left' | 'center' | 'right';
  commitment: number;
  rationaleTag: string;
  visibleEnemyCount: number;
  ghostCount: number;
  fogSafe: true;
  doctrine?: AiDoctrine;
  resolvedDoctrine?: ResolvedDoctrineId;
  resolvedWeightDigest?: string;
  paramCount?: number;
  latencyMs?: number;
}

export interface AarReport {
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  outcome: 'ongoing' | 'victory' | 'defeat' | 'draw';
  activeSide: 0 | 1;
  elapsedTicks: number;
  elapsedSeconds: number;
  intentPlan: IntentPlanId;
  spectatorUsed: boolean;
  decisionsIssued: number;
  stateHash: string;
  sides: [SideSummaryView, SideSummaryView];
  highlights: DatedMessage[];
  modeSummary: string;
  aiDoctrine?: AiDoctrine;
  resolvedDoctrine?: ResolvedDoctrineId;
  resolvedWeightDigest?: string;
  refusalGateMode?: RefusalGateMode;
  refusalCount?: number;
  lastAiDecisionLatencyMs?: number;
  estimatedSoldiersSaved?: number;
}

export interface EqualTimeSideSnapshot {
  intentPlan: IntentPlanId;
  ticks: number;
  elapsedSeconds: number;
  stateHash: string;
  own: SideSummaryView;
  enemy: SideSummaryView;
  scoreDelta: number;
}

export interface EqualTimeComparison {
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  ticks: number;
  baseline: EqualTimeSideSnapshot;
  candidate: EqualTimeSideSnapshot;
  aliveDelta: number;
  casualtyDelta: number;
  moraleDelta: number;
  cohesionDelta: number;
}

export interface ShareableModeContext {
  puzzleId?: PuzzleId;
  campaignDay?: number;
  engagementId?: string;
  rescueAlternate?: 'none' | 'east_ford';
}

export interface ShareableChallengePayload {
  v: 2;
  kind: 'battlelab-command-room-v2-challenge';
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  intentPlan: IntentPlanId;
  activeSide: 0 | 1;
  speed: PlaybackSpeed;
  waypoints: Array<{ x: number; z: number }>;
  modeContext?: ShareableModeContext;
  checksum: string;
}

export type HeatmapLayer = 'off' | 'combined' | 'casualty' | 'control' | 'pressure';

export interface ReplayFrame {
  index: number;
  tick: number;
  simTime: number;
  fogSnapshot: FogSnapshot;
  spectatorSnapshot: FogSnapshot | null;
  fogFrameHash: string;
  note?: string;
}

export interface ReplayHudState {
  frameCount: number;
  currentIndex: number | null;
  scrubbing: boolean;
  currentTick: number;
  latestTick: number;
  currentNote: string | null;
  fogSafe: boolean;
}

export interface HeatmapCell {
  col: number;
  row: number;
  wx: number;
  wz: number;
  casualty: number;
  control: number;
  pressure: number;
  combined: number;
}

export interface TacticalHeatmapGrid {
  layer: HeatmapLayer;
  cols: number;
  rows: number;
  worldHalfW: number;
  worldHalfD: number;
  cells: HeatmapCell[];
  maxCasualty: number;
  maxPressure: number;
  friendlyControlledCells: number;
  enemyControlledCells: number;
  contestedCells: number;
  fogSafe: boolean;
  hash: string;
}

export interface AarExportHeatmapSummary {
  layer: HeatmapLayer;
  contestedCells: number;
  friendlyControlledCells: number;
  enemyControlledCells: number;
  hash: string;
}

export interface AarExportHighlight {
  tick: number;
  simTimeLabel: string;
  severity: MessageSeverity;
  source: string;
  text: string;
}

export interface AarExportBundle {
  v: 1;
  kind: 'battlelab-command-room-v3-aar';
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  outcome: 'ongoing' | 'victory' | 'defeat' | 'draw';
  activeSide: 0 | 1;
  elapsedTicks: number;
  elapsedSeconds: number;
  intentPlan: IntentPlanId;
  spectatorUsed: boolean;
  decisionsIssued: number;
  stateHash: string;
  fogSafeReplayFrames: number;
  heatmapSummary: AarExportHeatmapSummary;
  sides: [SideSummaryView, SideSummaryView];
  highlights: AarExportHighlight[];
  modeSummary: string;
  aiDoctrine?: AiDoctrine;
  resolvedDoctrine?: ResolvedDoctrineId;
  resolvedWeightDigest?: string;
  refusalGateMode?: RefusalGateMode;
  refusalCount?: number;
  lastAiDecisionLatencyMs?: number;
  estimatedSoldiersSaved?: number;
  checksum: string;
}

export type CombinedOpsSubsystemKey =
  | 'refusalGateEnabled'
  | 'medicRescueEnabled'
  | 'bridgeArbitrationEnabled';

export interface CombinedOpsSubsystemConfig {
  refusalGateEnabled: boolean;
  medicRescueEnabled: boolean;
  bridgeArbitrationEnabled: boolean;
}

export interface CombinedOpsTelemetry {
  rescuesCount: number;
  refusalsCount: number;
  deadlocksCount: number;
  supplyDeliveryRatio: number;
}

export type CheckpointCommand =
  | { tick: number; kind: 'plan'; planId: IntentPlanId }
  | { tick: number; kind: 'waypoint'; x: number; z: number }
  | { tick: number; kind: 'clear_waypoints' }
  | { tick: number; kind: 'ai_doctrine'; doctrine: AiDoctrine }
  | { tick: number; kind: 'refusal_gate'; mode: RefusalGateMode }
  | { tick: number; kind: 'subsystem_toggle'; subsystem: CombinedOpsSubsystemKey; enabled: boolean }
  | { tick: number; kind: 'rescue_reroute' }
  | { tick: number; kind: 'puzzle_choice'; choiceId: PuzzleChoiceId }
  | { tick: number; kind: 'puzzle_reveal' };

export interface CheckpointPayload {
  v: 1;
  kind: 'battlelab-command-room-v35-checkpoint';
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  activeSide: 0 | 1;
  intentPlan: IntentPlanId;
  aiDoctrine: AiDoctrine;
  resolvedDoctrine: ResolvedDoctrineId;
  resolvedWeightDigest: string;
  refusalGateMode: RefusalGateMode;
  subsystems?: CombinedOpsSubsystemConfig;
  initialSubsystems?: CombinedOpsSubsystemConfig;
  speed: PlaybackSpeed;
  spectator: boolean;
  spectatorUsed: boolean;
  decisionStepTicks: number;
  decisionsIssued: number;
  tick: number;
  simTime: number;
  stateHash: string;
  sides: [SideSummaryView, SideSummaryView];
  totalInitial: number;
  totalAlive: number;
  totalCasualties: number;
  waypoints: Array<{ x: number; z: number }>;
  puzzleId?: PuzzleId;
  initialIntentPlan?: IntentPlanId;
  commandLog: CheckpointCommand[];
  checksum: string;
}

export interface CommandRoomState {
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  activeSide: 0 | 1;
  intentPlan: IntentPlanId;
  aiDoctrine: AiDoctrine;
  resolvedDoctrine: ResolvedDoctrineId;
  resolvedWeightDigest: string;
  refusalGateMode: RefusalGateMode;
  subsystems: CombinedOpsSubsystemConfig;
  combinedOpsTelemetry: CombinedOpsTelemetry;
  refusalEvents: RefusalEventRecord[];
  lastNeuralDecision: NeuralDecisionRecord | null;
  lastAiDecisionLatencyMs: number | null;
  estimatedSoldiersSaved: number;
  speed: PlaybackSpeed;
  paused: boolean;
  spectator: boolean;
  spectatorUsed: boolean;
  decisionStepTicks: number;
  decisionsIssued: number;
  selectedUnitIndex: number | null;
  drawingRoute: boolean;
  aarOpen: boolean;
  compareOpen: boolean;
  challengeOpen: boolean;
  checkpointStatus: string | null;
  heatmapLayer: HeatmapLayer;
  replay: ReplayHudState;
  heatmap: TacticalHeatmapGrid;
  snapshot: FogSnapshot;
  messages: DatedMessage[];
  aar: AarReport;
  comparison: EqualTimeComparison | null;
  rescue: RescueHudState;
  campaign: CampaignHudState;
  puzzle: PuzzleHudState;
  statusBanner: string;
}

export interface ResponsiveLayoutMetrics {
  mode: 'mobile' | 'tablet' | 'desktop';
  width: number;
  height: number;
  columns: 1 | 2 | 3;
  canvasWidth: number;
  canvasHeight: number;
  minTouchTargetPx: number;
  horizontalPaddingPx: number;
  allowSidePanels: boolean;
}
