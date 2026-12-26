import type { Entry } from '@battlelab/simulation-core';

export interface RecordingProvenanceLike {
  omittedBeforeStart?: boolean;
  droppedEvents?: number;
  decimations?: number;
  initialInterval?: number;
  eventLimit?: number;
  motionByteLimit?: number;
}

export interface RecordingFrameLike {
  tick: number;
  present?: number[];
  inside?: number[];
  arrived?: number[];
  withdrawn?: number[];
  leader?: number;
  held?: number;
  points?: number[];
  claims?: number[];
  zoneLead?: number[];
  wards?: Array<{ contested: boolean; held: number }>;
  open?: Array<number | string>;
  winner?: number;
  result?: string;
  buffer?: ArrayLike<number>;
}

export interface RecordingGroupLike {
  id?: string;
  name?: string;
  side?: number;
  initial?: number;
  crews?: number;
  role?: string;
}

/** Accepts both current Recordings and legacy/partial/truncated V1 JSON payloads. */
export interface RecordingLike {
  format?: string;
  rate?: number;
  interval?: number;
  start?: number;
  end?: number;
  name?: string;
  seed?: number;
  policy?: number;
  objective?: string;
  kind?: string;
  scoring?: string;
  scoreUnit?: string;
  sustain?: number;
  duration?: number;
  roster?: number[];
  armies?: Array<{ name?: string; color?: string }>;
  groups?: RecordingGroupLike[];
  zones?: Array<{ x: number; z: number; radius: number }>;
  exits?: Array<{ x: number; z: number; halfX: number; halfZ: number; group?: number }>;
  walls?: Array<{ x0: number; x1: number; z0: number; z1: number; id: number | string }>;
  blocks?: Array<{ x: number; z: number; halfX: number; halfZ: number }>;
  width?: number;
  depth?: number;
  river?: Array<[number, number] | number[]>;
  crossings?: Array<{ x: number; z: number; width: number }>;
  riverWidth?: number;
  groupStride?: number;
  crewStride?: number;
  intents?: string[];
  provenance?: RecordingProvenanceLike;
  frames?: RecordingFrameLike[];
  events?: Array<Partial<Entry> & { tick?: number; group?: number; kind?: string; text?: string }>;
}

export interface ReviewGroupInfo {
  index: number;
  id: string;
  syntheticId: boolean;
  name: string;
  side: 0 | 1;
  sideName: string;
  initial: number;
  crews: number;
  role: string;
}

export interface ReviewGap {
  fromTick: number;
  toTick: number;
  expectedInterval: number;
  missingTicks: number;
}

export interface ReviewIntegrityReport {
  isLegacyFormat: boolean;
  omittedBeforeStart: boolean;
  omittedStartTicks: number;
  gaps: ReviewGap[];
  truncatedTail: boolean;
  declaredEnd: number;
  lastValidTick: number | null;
  corruptFrameCount: number;
  droppedEvents: number;
  decimations: number;
  initialInterval: number;
  missingFields: string[];
  notices: string[];
}

export type ReviewMomentKind = 'decision' | 'score-change' | 'intent-change' | 'result';
export type ReviewMomentSource = 'recorded-event' | 'recorded-sample' | 'observed-between-samples';
export type ReviewMomentFilterKind = 'all' | 'decision' | 'score-change';

export interface ReviewMoment {
  id: string;
  tick: number;
  timeLabel: string;
  kind: ReviewMomentKind;
  source: ReviewMomentSource;
  groupId: string | null;
  groupIndex: number;
  side: 0 | 1 | -1;
  label: string;
  detail: string;
  exactSample: boolean;
  beforeFrameIndex: number | null;
  sampleFrameIndex: number;
  afterFrameIndex: number | null;
}

export interface ReviewSampleLookup {
  requestedTick: number;
  exactSample: boolean;
  sampleIndex: number;
  sampleTick: number;
  nextSampleIndex: number | null;
  nextSampleTick: number | null;
  inGap: boolean;
  truncated: boolean;
  statusLabel: string;
}

export interface ReviewGroupState {
  groupId: string;
  groupIndex: number;
  name: string;
  side: 0 | 1;
  sideName: string;
  role: string;
  tick: number;
  frameIndex: number;
  dataMissing: boolean;
  x: number;
  z: number;
  facingRad: number;
  alive: number;
  initial: number;
  cohesionPct: number;
  energyPct: number;
  tokens: number;
  intent: string;
  goalX: number;
  goalZ: number;
  slotError: number;
  precedingIndex: number;
  precedingName: string | null;
  strainPct: number;
  spent: number;
  withdrawn: number;
  seenIndex: number;
  seenName: string | null;
  width: number;
  riding: boolean;
}

export interface ReviewScoreState {
  tick: number;
  frameIndex: number;
  kind: string;
  scoring: string;
  scoreUnit: string;
  primaryValues: [number, number];
  primaryLabel: string;
  present: [number, number];
  points: [number, number] | null;
  leader: number;
  heldSec: number;
  claims: [number, number];
  winner: number;
  result: string;
  summary: string;
}

export interface ReviewComparison {
  groupId: string;
  groupName: string;
  sideName: string;
  beforeTick: number;
  afterTick: number;
  beforeClock: string;
  afterClock: string;
  deltaSec: number;
  beforeFrameIndex: number;
  afterFrameIndex: number;
  spansGap: boolean;
  gapNotice: string | null;
  beforeGroup: ReviewGroupState;
  afterGroup: ReviewGroupState;
  displacementM: number | null;
  deltaAlive: number | null;
  deltaCohesionPct: number | null;
  deltaEnergyPct: number | null;
  deltaSlotError: number | null;
  deltaWithdrawn: number | null;
  deltaTokens: number | null;
  intentChanged: boolean;
  beforeScore: ReviewScoreState;
  afterScore: ReviewScoreState;
  scoreChanged: boolean;
  scoreDeltaSummary: string;
}

export interface NormalizedReviewFrame {
  tick: number;
  present: [number, number];
  inside: [number, number];
  arrived: [number, number];
  withdrawn: [number, number];
  leader: number;
  held: number;
  points: [number, number] | null;
  claims: [number, number];
  zoneLead: number[];
  wards: Array<{ contested: boolean; held: number }> | null;
  open: Array<number | string>;
  winner: number;
  result: string;
  buffer: number[];
  bufferValid: boolean;
}

export interface NormalizedReviewEvent {
  tick: number;
  group: number;
  groupId: string | null;
  kind: string;
  text: string;
}

export interface NormalizedReviewModel {
  name: string;
  seed: number;
  objective: string;
  kind: string;
  scoring: string;
  scoreUnit: string;
  rate: number;
  interval: number;
  start: number;
  end: number;
  durationSec: number;
  sustain: number;
  groupStride: number;
  crewStride: number;
  roster: [number, number];
  armies: Array<{ name: string; color: string }>;
  groups: ReviewGroupInfo[];
  groupIndexById: Record<string, number>;
  frames: NormalizedReviewFrame[];
  events: NormalizedReviewEvent[];
  intents: string[];
  moments: ReviewMoment[];
  integrity: ReviewIntegrityReport;
}
