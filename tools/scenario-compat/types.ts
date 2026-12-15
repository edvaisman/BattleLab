/**
 * Versioned schema types for BattleLab's offline save-compatibility corpus
 * and engine-agnostic scenario comparator.
 *
 * License: MIT.
 */

import type {
  ArmyConfig,
  Commanders,
  FormationPlacement,
  HistoricalNote,
  SimulationAssumptions,
  TerrainConfig,
} from '@battlelab/scenario-schema';

export type CompatCaseKind = 'public_release' | 'original_valid' | 'original_invalid' | 'in_memory_valid' | 'in_memory_invalid';

export type ExpectedOutcome = 'accept' | 'reject';

export type DiffCategory =
  | 'lost_field'
  | 'added_default'
  | 'value_changed'
  | 'order_changed'
  | 'count_mismatch'
  | 'unexpected_rejection'
  | 'accepted_invalid'
  | 'source_corrupted'
  | 'expected_normalization';

export type NormalizationKind =
  | 'defaulted_missing_field'
  | 'omitted_noop_commanders'
  | 'compact_json_near_limit';

export interface ExpectedNormalization {
  path: string;
  kind: NormalizationKind;
  defaultValue?: unknown;
  reason: string;
}

/**
 * Raw explicit fields parsed directly from a source save file BEFORE running
 * any production migration or serializer. Distinguishes omitted keys (`undefined`)
 * from explicit `0`, `false`, `""`, and `null`.
 */
export interface ExplicitScenarioFields {
  schemaVersion?: number;
  id: string;
  name: string;
  description?: string;
  era?: string;
  seed: number;
  terrain: TerrainConfig;
  armies: [ArmyConfig, ArmyConfig];
  formations: FormationPlacement[];
  assumptions?: SimulationAssumptions;
  historicalNote?: HistoricalNote;
  commanders?: Commanders;
}

export interface IndependentScenarioSummary {
  army0Agents: number;
  army1Agents: number;
  totalAgents: number;
  formationCount: number;
  formationIds: string[];
  unitTypesUsed: string[];
  factionsUsed: [string, string];
  hasHistoricalNote: boolean;
  hasExplicitCommandersField: boolean;
  hasActiveCommanders: boolean;
  commanderSidesPresent: [boolean, boolean];
}

export interface ExpectedScenarioRecord {
  schemaVersion: 1;
  caseId: string;
  kind: CompatCaseKind;
  sourceSha256: string;
  sourceByteLength: number;
  expectedOutcome: ExpectedOutcome;
  description: string;
  explicitFields?: ExplicitScenarioFields;
  expectedNormalizations: ExpectedNormalization[];
  summary?: IndependentScenarioSummary;
  expectedErrorPatterns?: string[];
}

export interface PinnedReleaseSpec {
  tag: string;
  commit: string;
  expectedFileCount: number;
}

export interface PublicReleaseEntry {
  caseId: string;
  releaseTag: string;
  commit: string;
  sourcePath: string;
  blobPath: string;
  sha256: string;
  byteLength: number;
  expectedResultPath: string;
  summary: IndependentScenarioSummary;
}

export interface OriginalFixtureEntry {
  caseId: string;
  category: string;
  description: string;
  fixturePath: string;
  sha256: string;
  byteLength: number;
  expectedOutcome: ExpectedOutcome;
  expectedResultPath: string;
}

export interface DocumentedDefaultRule {
  fieldPath: string;
  condition: string;
  behavior: string;
  category: NormalizationKind;
  sourceReference: string;
}

export interface KnownCompatibilityException {
  caseId: string;
  releaseTag?: string;
  summary: string;
  minimalReproduction?: string;
  issueReference?: string;
}

export interface ScenarioCompatManifest {
  schemaVersion: 1;
  corpusId: string;
  description: string;
  epistemicNote: string;
  pinnedReleases: PinnedReleaseSpec[];
  publicReleaseCount: number;
  uniquePublicBlobCount: number;
  publicEntries: PublicReleaseEntry[];
  validFixtures: OriginalFixtureEntry[];
  invalidFixtures: OriginalFixtureEntry[];
  documentedDefaults: DocumentedDefaultRule[];
  knownExceptions: KnownCompatibilityException[];
}

export interface FieldDiff {
  category: DiffCategory;
  path: string;
  message: string;
  expected?: unknown;
  actual?: unknown;
}

export interface CaseComparisonResult {
  caseId: string;
  kind: CompatCaseKind;
  expectedOutcome: ExpectedOutcome;
  actualOutcome: 'accept' | 'reject';
  ok: boolean;
  diffs: FieldDiff[];
  normalizations: FieldDiff[];
  actualErrors?: string[];
  actualCounts?: { army0: number; army1: number; total: number };
}

export interface AdapterResult {
  ok: boolean;
  exportedJson?: string;
  parsedValue?: unknown;
  errors?: string[];
}

/**
 * Engine-agnostic adapter interface allowing a future V3 engine or external
 * tool to validate save preservation against the corpus without running a game.
 */
export interface ScenarioCompatAdapter {
  name: string;
  importAndExport(rawJsonText: string, caseId: string): AdapterResult;
}

export interface CorpusComparisonReport {
  schemaVersion: 1;
  adapterName: string;
  ok: boolean;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  normalizationCount: number;
  results: CaseComparisonResult[];
}
