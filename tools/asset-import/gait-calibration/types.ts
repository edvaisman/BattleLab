export const GAIT_CALIBRATION_SCHEMA_VERSION = 1 as const;

export const INFANTRY_KITS = [
  'rome',
  'athens',
  'carthage',
  'medieval',
  'egyptian',
  'hittite',
  'han',
  'han_archer',
  'modern_light',
  'modern_heavy',
] as const;

export type InfantryKitId = (typeof INFANTRY_KITS)[number];
export type LodTier = 'LOD0' | 'LOD1' | 'LOD2';
export const LOD_TIERS: readonly LodTier[] = ['LOD0', 'LOD1', 'LOD2'] as const;

export const REQUIRED_CLIPS = ['idle', 'march', 'attack', 'fall'] as const;
export type ClipName = (typeof REQUIRED_CLIPS)[number];

/**
 * Runtime clip IDs from packages/simulation-core/src/types.ts (AnimClipId)
 * and packages/renderer/src/HistoricalModels.ts.
 */
export const RUNTIME_CLIP_ID = {
  IDLE: 0,
  MARCH: 1,
  CHARGE: 2,
  ATTACK: 3,
  SHOOT: 5,
  ROUT: 6,
  FALL: 7,
} as const;

export interface CalibrationConventions {
  distanceUnit: 'metres';
  errorReportUnit: 'centimetres';
  quantizationUnit: 'millimetres';
  scaleMetresPerSourceUnit: number;
  coordinateSystem: 'right-handed Y-up';
  localForwardAxis: '+Z';
  localUpAxis: '+Y';
  localLeftAxis: '+X';
  rootConvention: string;
  phaseConvention: string;
  clockConvention: string;
  blendConvention: string;
  vatFormat: string;
  shippedStrideMetres: number;
  blendReferenceSpeedMetresPerSec: number;
  blendDurationSeconds: number;
  versionAssumptions: string;
}

export interface CalibrationThresholds {
  footCandidateMaxMinYMetres: number;
  footCandidateMinZSpanMetres: number;
  footCandidateMinFirstHarmonicAmpMetres: number;
  soleHeightBandMetres: number;
  minSoleVerticesPerFoot: number;
  minFootVerticesPerFoot: number;
  contactHeightMaxMetres: number;
  contactMinBackwardVelocityMetresPerCycle: number;
  bodyUvUMax: number;
  bodyUvVMax: number;
  primarySamplesPerCycle: number;
  fineSamplesPerCycle: number;
  measuredCycles: number;
  seamJumpWarnCm: number;
  convergenceWarnCm: number;
  unitMinHeightMetres: number;
  unitMaxHeightMetres: number;
}

export const DEFAULT_THRESHOLDS: CalibrationThresholds = {
  footCandidateMaxMinYMetres: 0.12,
  footCandidateMinZSpanMetres: 0.35,
  footCandidateMinFirstHarmonicAmpMetres: 0.14,
  soleHeightBandMetres: 0.045,
  minSoleVerticesPerFoot: 3,
  minFootVerticesPerFoot: 4,
  contactHeightMaxMetres: 0.025,
  contactMinBackwardVelocityMetresPerCycle: 0.05,
  bodyUvUMax: 1 / 3 + 0.005,
  bodyUvVMax: 0.5 + 0.005,
  primarySamplesPerCycle: 64,
  fineSamplesPerCycle: 256,
  measuredCycles: 2,
  seamJumpWarnCm: 2.0,
  convergenceWarnCm: 0.5,
  unitMinHeightMetres: 1.2,
  unitMaxHeightMetres: 2.4,
};

export interface ClipTiming {
  name: ClipName;
  frameOffset: number;
  frameCount: number;
  keyframeCount: number;
  durationSeconds: number;
  loops: boolean;
}

export interface FootRegionAudit {
  side: 'left' | 'right';
  footVertexCount: number;
  soleVertexCount: number;
  soleVertexIndices: number[];
  meanXMetres: number;
  minYMetres: number;
  maxYMetres: number;
  zSpanMetres: number;
  firstHarmonicPhaseRad: number;
  firstHarmonicAmpMetres: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

export interface FootMappingAudit {
  sourceSha256: string;
  tier: LodTier;
  totalVertices: number;
  totalTriangles: number;
  characterHeightMetres: number;
  excludedAccessoryLowVertices: number;
  excludedClothingLowVertices: number;
  antiphaseSeparationDeg: number;
  lateralCenterOffsetCm: number;
  degradedGeometry: boolean;
  degradedReason: string | null;
  left: FootRegionAudit;
  right: FootRegionAudit;
}

export interface ContactInterval {
  startCycle: number;
  endCycle: number;
  durationCycles: number;
  sampleCount: number;
  meanHeightCm: number;
  minHeightCm: number;
  maxHeightCm: number;
  baselineNetDriftCm: number;
  baselinePeakSlipCm: number;
  baselineRmsSlipCm: number;
  lateralDriftPeakCm: number;
}

export interface FootCycleMetrics {
  side: 'left' | 'right';
  contactIntervalsCycle0: ContactInterval[];
  contactIntervalsTwoCycles: ContactInterval[];
  contactFraction: number;
  minHeightCm: number;
  maxHeightCm: number;
  swingPeakHeightCm: number;
  stanceMeanHeightCm: number;
  floorPenetrationCm: number;
  lateralDriftPeakCm: number;
  seamHeightJumpCm: number;
  seamZJumpCm: number;
  twoCyclePeriodicityMaxDiffCm: number;
  baselineSlipRmsCm: number;
  baselineSlipPeakCm: number;
  baselineNetDriftCm: number;
  perKitFitSlipRmsCm: number;
  perKitFitSlipPeakCm: number;
  perKitFitNetDriftCm: number;
  globalFitSlipRmsCm: number;
  globalFitSlipPeakCm: number;
  globalFitNetDriftCm: number;
  fittedStrideSingleFootMetres: number | null;
  insufficientContacts: boolean;
}

export interface BlendTransitionMetrics {
  transition: 'idle_to_march' | 'march_to_idle';
  durationSeconds: number;
  referenceSpeedMetresPerSec: number;
  startCyclePhase: number;
  sampleCount: number;
  leftPlantedDriftPeakCm: number;
  rightPlantedDriftPeakCm: number;
  maxFloorPenetrationCm: number;
  maxFootLiftGapCm: number;
  maxMidBlendVelocityErrorCmPerSec: number;
}

export interface CadenceConvergenceMetrics {
  primarySamplesPerCycle: number;
  fineSamplesPerCycle: number;
  maxHeightDiffCm: number;
  maxSlipRmsDiffCm: number;
  fittedStrideDiffCm: number;
  converged: boolean;
}

export interface CrossCheckMetrics {
  leftFitEvaluatedOnRightRmsCm: number | null;
  rightFitEvaluatedOnLeftRmsCm: number | null;
  lod0FitEvaluatedHereRmsCm: number | null;
  lod0FitEvaluatedHerePeakCm: number | null;
}

export interface TierMeasurement {
  kit: InfantryKitId;
  tier: LodTier;
  sourceSha256: string;
  registrySha256: string;
  digestMatchesRegistry: boolean;
  clips: Record<ClipName, ClipTiming>;
  halfFloatMaxQuantizationErrorMm: number;
  halfFloatFootMaxQuantizationErrorMm: number;
  footMapping: FootMappingAudit;
  left: FootCycleMetrics;
  right: FootCycleMetrics;
  baselineStrideMetres: number;
  fittedStrideMetres: number | null;
  fittedStrideUncertaintyCm: number | null;
  globalFittedStrideMetres: number | null;
  combinedBaselineSlipRmsCm: number;
  combinedBaselineSlipPeakCm: number;
  combinedPerKitFitSlipRmsCm: number;
  combinedPerKitFitSlipPeakCm: number;
  combinedGlobalFitSlipRmsCm: number;
  combinedGlobalFitSlipPeakCm: number;
  irreducibleShapeErrorRmsCm: number;
  cadenceConvergence: CadenceConvergenceMetrics;
  crossCheck: CrossCheckMetrics;
  blends: {
    idleToMarch: BlendTransitionMetrics;
    marchToIdle: BlendTransitionMetrics;
  };
  warnings: string[];
  limitations: string[];
}

export interface GlobalFitSummary {
  baselineStrideMetres: number;
  globalFittedStrideMetres: number;
  perKitLod0StrideRangeMetres: [number, number];
  meanBaselineSlipRmsCm: number;
  meanPerKitFitSlipRmsCm: number;
  meanGlobalFitSlipRmsCm: number;
  maxBaselineSlipPeakCm: number;
  maxPerKitFitSlipPeakCm: number;
  maxGlobalFitSlipPeakCm: number;
  topErrorSources: Array<{
    rank: number;
    source: string;
    magnitudeCm: number;
    fixableByScalarStride: boolean;
    explanation: string;
  }>;
  verdict: string;
}

export interface GaitCalibrationTable {
  schemaVersion: typeof GAIT_CALIBRATION_SCHEMA_VERSION;
  generator: string;
  conventions: CalibrationConventions;
  thresholds: CalibrationThresholds;
  globalSummary: GlobalFitSummary;
  entries: TierMeasurement[];
}

export interface CompareIssue {
  severity: 'error' | 'warning';
  kit: string;
  tier: string;
  code: string;
  message: string;
}

export interface CompareResult {
  passed: boolean;
  issues: CompareIssue[];
  checkedEntries: number;
}
