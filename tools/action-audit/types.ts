/**
 * Versioned types for BattleLab's independent V3 animation truth audit (#22).
 *
 * Strictly separates three evidence stages:
 *   1. Authoritative simulation & marker events (BattleSimulation + MarkerGame)
 *   2. CPU presentation / GPU instance attributes (Playback + applyFrame + DisplayMotion + Crowd)
 *   3. Rendered WebGL2 observations (Chromium gl.readPixels metrics — explicitly marked unmeasured in CPU-only runs)
 *
 * License: MIT.
 */

export const ACTION_AUDIT_FIXTURE_VERSION = '1.0.0';

export type DisplayPathKind =
  | 'historical_foot'
  | 'historical_mounted'
  | 'procedural_foot'
  | 'procedural_mounted'
  | 'impostor_historical_foot'
  | 'impostor_historical_mounted'
  | 'impostor_procedural_foot'
  | 'impostor_procedural_mounted'
  | 'hidden';

export type EffectiveShaderAction =
  | 'idle'
  | 'walk'
  | 'trot'
  | 'gallop'
  | 'settle'
  | 'block_pose'
  | 'action_attack'
  | 'action_shoot'
  | 'fall'
  | 'hidden';

export type AuditAnomalyCode =
  | 'unmatched_action'
  | 'orphaned_event'
  | 'stuck_clip'
  | 'duplicate_start'
  | 'outgoing_blend_rewind'
  | 'outgoing_blend_phase_jump'
  | 'wrong_reset_phase'
  | 'pause_phase_drift'
  | 'seek_phase_mismatch'
  | 'exit_leak'
  | 'impostor_guard_attack'
  | 'shoot_persists_over_leave'
  | 'skipped_frame_dropped_event';

/** Stage 1: Authoritative simulation state and event deltas at a tick. */
export interface AuthoritativeStageSample {
  tick: number;
  timeSec: number;
  lifecycle: number;
  lifecycleName: string;
  intent: string;
  speed: number;
  targetId: number;
  ammo: number;
  tokens: number;
  riding: boolean;
  carried: boolean;
  statsCloseTotal: number;
  statsSpentTotal: number;
  eventFired: boolean;
  eventKind: 'none' | 'close_contact' | 'marker_shot' | 'mounted_contact' | 'exit_fall' | 'exit_withdrawn';
  simAnimClip: number;
  simAnimPhase: number;
  simAnimRate: number;
  simAnimFallOrProgress: number;
}

/** Stage 2: CPU Crowd/DisplayMotion instance buffer attributes pushed to GPU. */
export interface CpuInstanceStageSample {
  alpha: number;
  frameMode: 'normal' | 'skipped_3' | 'paused' | 'seek' | 'reset';
  cameraDistanceMetres: number;
  rendered: boolean;
  lod: number;
  displayPath: DisplayPathKind;
  aPose: [number, number, number, number];
  aAnim: [number, number, number, number];
  /** Exact shader clip/row resolved from aAnim + displayPath (mirrors HistoricalModels/MountedModels/ProceduralUnitGeometry/Impostors). */
  resolvedCurrentAction: EffectiveShaderAction;
  resolvedBlendFromAction: EffectiveShaderAction | null;
  resolvedBlendWeight: number;
  resolvedActionFrameFloat: number | null;
  isReversingOneShot: boolean;
  isArbitraryPhaseOutgoingBlend: boolean;
}

/** Stage 3: Independent rendered pixel evidence from Chromium WebGL2 (never inferred from clipId). */
export interface RenderedStageSample {
  measured: boolean;
  reasonIfUnmeasured?: string;
  foregroundPixels?: number;
  diffFromIdleRms?: number;
  /** Maximum RMS deviation measured across the rig's own genuine idle cycle (separates idle breathing from action swings). */
  idleCycleEnvelopeRms?: number;
  consecutiveFrameDiffRms?: number;
  weaponZoneDeltaPixels?: number;
  observedMotionState?: 'static' | 'active_motion' | 'hidden' | 'unmeasured';
}

export interface AuditTracePoint {
  stepIndex: number;
  phaseLabel: string;
  authoritative: AuthoritativeStageSample;
  cpu: CpuInstanceStageSample;
  rendered: RenderedStageSample;
}

export interface AuditAnomaly {
  code: AuditAnomalyCode;
  severity: 'defect' | 'limitation' | 'warning';
  stepIndex: number;
  tick: number;
  stage: 'authoritative' | 'cpu_instance' | 'rendered_webgl2';
  message: string;
  detail?: Record<string, unknown>;
}

export interface ClipSupportNote {
  role: string;
  displayPath: DisplayPathKind;
  classification: 'supported' | 'intentionally_shared' | 'intentionally_static' | 'absent_support';
  note: string;
}

export interface AuditCaseExpectations {
  allowFiniteFollowThroughSec: number;
  expectZeroActions: boolean;
  expectedAuthoritativeEvents?: number;
  expectActionVisibleNormal?: boolean;
  expectActionVisibleSkipped?: boolean;
  expectAbsentMountedActionClip?: boolean;
  checkPauseFreeze?: boolean;
  checkSeekRestore?: boolean;
  checkResetClean?: boolean;
  checkNearFarDetailChange?: boolean;
}

export interface AuditCaseResult {
  caseId: string;
  title: string;
  role: 'guard' | 'relay' | 'support' | 'mounted';
  unitType: string;
  modelChoice: string;
  description: string;
  expectations: AuditCaseExpectations;
  authoritativeEventCount: number;
  displayedActionWindowCount: number;
  displayedActionWindowCountSkipped: number | null;
  maxDisplayedActionDurationSec: number;
  clipSupportNotes: ClipSupportNote[];
  anomalies: AuditAnomaly[];
  ok: boolean;
  canonicalTraceHash: string;
  samples: AuditTracePoint[];
}

export interface CommitAuditSnapshot {
  commitSha: string;
  commitShort: string;
  commitSubject: string;
  fixtureVersion: string;
  runCommand: string;
  harnessHash: string;
  environment: {
    node: string;
    platform: string;
    arch: string;
    chromiumMeasured: boolean;
    chromiumVersion?: string;
    webglRenderer?: string;
  };
  repeatDeterminism: {
    run1CanonicalHash: string;
    run2CanonicalHash: string;
    identical: boolean;
  };
  summary: {
    totalCases: number;
    cleanCases: number;
    casesWithDefects: number;
    defectCountsByCode: Record<string, number>;
    stage3MeasuredCases: number;
  };
  cases: AuditCaseResult[];
}

export interface ComparativeAuditArchive {
  schemaVersion: 1;
  auditId: 'battlelab.neon-action-audit.v1';
  fixtureVersion: string;
  description: string;
  baselineCommit: string;
  comparisonCommit: string;
  snapshots: Record<string, CommitAuditSnapshot>;
}
