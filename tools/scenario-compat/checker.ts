/**
 * Engine-agnostic scenario compatibility comparator and independent expectation
 * builder. Distinguishes missing keys from explicit 0, false, "" and null;
 * separates documented legacy defaults from unexpected field loss or invented
 * defaults; never mutates input files or expected records.
 *
 * Zero Git, browser, or network dependencies.
 * License: MIT.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_ASSUMPTIONS } from '@battlelab/scenario-schema';
import type {
  ArmyConfig,
  Commanders,
  FormationPlacement,
  HistoricalNote,
  SimulationAssumptions,
  TerrainConfig,
} from '@battlelab/scenario-schema';
import type {
  AdapterResult,
  CaseComparisonResult,
  CompatCaseKind,
  CorpusComparisonReport,
  DocumentedDefaultRule,
  ExpectedNormalization,
  ExpectedScenarioRecord,
  ExplicitScenarioFields,
  FieldDiff,
  IndependentScenarioSummary,
  ScenarioCompatAdapter,
  ScenarioCompatManifest,
} from './types';

export const DEFAULT_FIXTURE_ROOT = 'tests/fixtures/scenario-compat';

export const DOCUMENTED_DEFAULT_RULES: DocumentedDefaultRule[] = [
  {
    fieldPath: 'schemaVersion',
    condition: 'Key omitted (undefined) in a legacy save',
    behavior: 'migrateScenario sets schemaVersion = 1',
    category: 'defaulted_missing_field',
    sourceReference: 'packages/scenario-schema/src/validation.ts:migrateScenario',
  },
  {
    fieldPath: 'assumptions',
    condition: 'Key omitted (undefined) in a legacy save',
    behavior: 'migrateScenario fills DEFAULT_ASSUMPTIONS (moraleImpact=1, fatigueRate=1, chargeMultiplier=2.5, flankingBonus=1.5, arrowLethality=1, cohesionStrength=1, terrainSlopeEffect=1, friendlyFire=false)',
    category: 'defaulted_missing_field',
    sourceReference: 'packages/scenario-schema/src/validation.ts:migrateScenario',
  },
  {
    fieldPath: 'description',
    condition: 'Key omitted (undefined) in a legacy save',
    behavior: 'validateScenario sets description = ""',
    category: 'defaulted_missing_field',
    sourceReference: 'packages/scenario-schema/src/validation.ts:validateScenario',
  },
  {
    fieldPath: 'era',
    condition: 'Key omitted (undefined) in a legacy save',
    behavior: 'validateScenario sets era = "Custom"',
    category: 'defaulted_missing_field',
    sourceReference: 'packages/scenario-schema/src/validation.ts:validateScenario',
  },
  {
    fieldPath: 'commanders',
    condition: 'Explicitly set to { version: 1, sides: [null, null] } (Original on both sides)',
    behavior: 'validateScenario omits commanders from normalized output because neither side overrides Original behavior',
    category: 'omitted_noop_commanders',
    sourceReference: 'packages/scenario-schema/src/validation.ts:validateScenario',
  },
  {
    fieldPath: '$serialization',
    condition: 'Pretty-printed JSON exceeds 262,144 UTF-8 bytes while compact JSON fits within 262,144 bytes',
    behavior: 'serializeScenario switches from 2-space pretty JSON to compact single-line JSON',
    category: 'compact_json_near_limit',
    sourceReference: 'packages/scenario-schema/src/validation.ts:serializeScenario',
  },
];

export function sha256Buffer(buf: Buffer | Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

function strictScalarEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return a === b;
  }
  return Object.is(a, b);
}

/**
 * Independently compute summary counts directly from raw JSON fields without
 * calling BattleLab's production serializer or count helpers.
 */
export function computeIndependentSummary(explicit: ExplicitScenarioFields): IndependentScenarioSummary {
  let army0Agents = 0;
  let army1Agents = 0;
  const formationIds: string[] = [];
  const unitSet = new Set<string>();
  for (const f of explicit.formations) {
    if (f.armyId === 0) army0Agents += f.count;
    else if (f.armyId === 1) army1Agents += f.count;
    formationIds.push(f.id);
    unitSet.add(f.unitType);
  }
  const c0 = explicit.commanders?.sides[0] !== null && explicit.commanders?.sides[0] !== undefined;
  const c1 = explicit.commanders?.sides[1] !== null && explicit.commanders?.sides[1] !== undefined;
  return {
    army0Agents,
    army1Agents,
    totalAgents: army0Agents + army1Agents,
    formationCount: explicit.formations.length,
    formationIds,
    unitTypesUsed: [...unitSet].sort(),
    factionsUsed: [explicit.armies[0].factionId, explicit.armies[1].factionId],
    hasHistoricalNote: explicit.historicalNote !== undefined,
    hasExplicitCommandersField: explicit.commanders !== undefined,
    hasActiveCommanders: c0 || c1,
    commanderSidesPresent: [c0, c1],
  };
}

/**
 * Build an independent ExpectedScenarioRecord directly from a raw valid JSON
 * save buffer + documented legacy defaults (never runs production serializeScenario).
 */
export function deriveExpectedValidRecord(
  caseId: string,
  kind: CompatCaseKind,
  rawBuf: Buffer,
  description: string,
): ExpectedScenarioRecord {
  const rawText = rawBuf.toString('utf8');
  const parsed: unknown = JSON.parse(rawText);
  if (!isPlainRecord(parsed)) {
    throw new Error(`Expected valid scenario object for ${caseId}`);
  }

  const normalizations: ExpectedNormalization[] = [];
  const explicit: ExplicitScenarioFields = {
    id: parsed.id as string,
    name: parsed.name as string,
    seed: parsed.seed as number,
    terrain: structuredClone(parsed.terrain as TerrainConfig),
    armies: structuredClone(parsed.armies as [ArmyConfig, ArmyConfig]),
    formations: structuredClone(parsed.formations as FormationPlacement[]),
  };

  if (hasOwn(parsed, 'schemaVersion')) {
    explicit.schemaVersion = parsed.schemaVersion as number;
  } else {
    normalizations.push({
      path: 'schemaVersion',
      kind: 'defaulted_missing_field',
      defaultValue: 1,
      reason: 'migrateScenario defaults omitted schemaVersion to 1',
    });
  }

  if (hasOwn(parsed, 'description')) {
    explicit.description = parsed.description as string;
  } else {
    normalizations.push({
      path: 'description',
      kind: 'defaulted_missing_field',
      defaultValue: '',
      reason: 'validateScenario defaults omitted description to ""',
    });
  }

  if (hasOwn(parsed, 'era')) {
    explicit.era = parsed.era as string;
  } else {
    normalizations.push({
      path: 'era',
      kind: 'defaulted_missing_field',
      defaultValue: 'Custom',
      reason: 'validateScenario defaults omitted era to "Custom"',
    });
  }

  if (hasOwn(parsed, 'assumptions')) {
    explicit.assumptions = structuredClone(parsed.assumptions as SimulationAssumptions);
  } else {
    normalizations.push({
      path: 'assumptions',
      kind: 'defaulted_missing_field',
      defaultValue: { ...DEFAULT_ASSUMPTIONS },
      reason: 'migrateScenario populates DEFAULT_ASSUMPTIONS when omitted',
    });
  }

  if (hasOwn(parsed, 'historicalNote')) {
    explicit.historicalNote = structuredClone(parsed.historicalNote as HistoricalNote);
  }

  if (hasOwn(parsed, 'commanders')) {
    const cmd = structuredClone(parsed.commanders as Commanders);
    explicit.commanders = cmd;
    if (cmd.sides[0] === null && cmd.sides[1] === null) {
      normalizations.push({
        path: 'commanders',
        kind: 'omitted_noop_commanders',
        reason: 'validateScenario omits commanders when both sides are null (Original)',
      });
    }
  }

  const summary = computeIndependentSummary(explicit);
  return {
    schemaVersion: 1,
    caseId,
    kind,
    sourceSha256: sha256Buffer(rawBuf),
    sourceByteLength: rawBuf.length,
    expectedOutcome: 'accept',
    description,
    explicitFields: explicit,
    expectedNormalizations: normalizations,
    summary,
  };
}

export function deriveExpectedInvalidRecord(
  caseId: string,
  kind: CompatCaseKind,
  rawBuf: Buffer,
  description: string,
  expectedErrorPatterns: string[],
): ExpectedScenarioRecord {
  return {
    schemaVersion: 1,
    caseId,
    kind,
    sourceSha256: sha256Buffer(rawBuf),
    sourceByteLength: rawBuf.length,
    expectedOutcome: 'reject',
    description,
    expectedNormalizations: [],
    expectedErrorPatterns,
  };
}

function compareExactRecordKeys(
  pathPrefix: string,
  expectedObj: Record<string, unknown>,
  actualObj: Record<string, unknown>,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[],
  diffs: FieldDiff[],
): void {
  const allowed = new Set([...requiredKeys, ...optionalKeys]);
  for (const key of Object.keys(actualObj)) {
    if (!allowed.has(key) && actualObj[key] !== undefined) {
      diffs.push({
        category: 'added_default',
        path: `${pathPrefix}.${key}`,
        message: `Unexpected extra or invented field "${pathPrefix}.${key}"`,
        expected: undefined,
        actual: actualObj[key],
      });
    }
  }

  for (const key of requiredKeys) {
    const fullPath = `${pathPrefix}.${key}`;
    if (!hasOwn(actualObj, key)) {
      diffs.push({
        category: 'lost_field',
        path: fullPath,
        message: `Required field "${fullPath}" was lost`,
        expected: expectedObj[key],
        actual: undefined,
      });
      continue;
    }
    if (!strictScalarEqual(expectedObj[key], actualObj[key])) {
      diffs.push({
        category: 'value_changed',
        path: fullPath,
        message: `Field "${fullPath}" changed from ${JSON.stringify(expectedObj[key])} to ${JSON.stringify(actualObj[key])}`,
        expected: expectedObj[key],
        actual: actualObj[key],
      });
    }
  }

  for (const key of optionalKeys) {
    const fullPath = `${pathPrefix}.${key}`;
    const expHas = hasOwn(expectedObj, key);
    const actHas = hasOwn(actualObj, key);
    if (expHas && !actHas) {
      diffs.push({
        category: 'lost_field',
        path: fullPath,
        message: `Explicit optional field "${fullPath}" (${JSON.stringify(expectedObj[key])}) was lost`,
        expected: expectedObj[key],
        actual: undefined,
      });
    } else if (!expHas && actHas) {
      diffs.push({
        category: 'added_default',
        path: fullPath,
        message: `Omitted optional field "${fullPath}" was unexpectedly defaulted to ${JSON.stringify(actualObj[key])}`,
        expected: undefined,
        actual: actualObj[key],
      });
    } else if (expHas && actHas && !strictScalarEqual(expectedObj[key], actualObj[key])) {
      diffs.push({
        category: 'value_changed',
        path: fullPath,
        message: `Optional field "${fullPath}" changed from ${JSON.stringify(expectedObj[key])} to ${JSON.stringify(actualObj[key])}`,
        expected: expectedObj[key],
        actual: actualObj[key],
      });
    }
  }
}

function compareStringArray(
  path: string,
  expectedArr: readonly string[],
  actualVal: unknown,
  diffs: FieldDiff[],
): void {
  if (!Array.isArray(actualVal)) {
    diffs.push({
      category: 'lost_field',
      path,
      message: `Expected string array at "${path}"`,
      expected: expectedArr,
      actual: actualVal,
    });
    return;
  }
  if (actualVal.length !== expectedArr.length) {
    diffs.push({
      category: 'count_mismatch',
      path,
      message: `Array length at "${path}" changed from ${expectedArr.length} to ${actualVal.length}`,
      expected: expectedArr.length,
      actual: actualVal.length,
    });
    return;
  }
  for (let i = 0; i < expectedArr.length; i++) {
    if (!strictScalarEqual(expectedArr[i], actualVal[i])) {
      diffs.push({
        category: 'value_changed',
        path: `${path}[${i}]`,
        message: `String entry "${path}[${i}]" changed`,
        expected: expectedArr[i],
        actual: actualVal[i],
      });
    }
  }
}

export interface CompareOptions {
  /** Optional raw source bytes to verify against expected.sourceSha256 & sourceByteLength. */
  rawSourceBuffer?: Buffer;
}

/**
 * Compare an adapter/parser outcome against an ExpectedScenarioRecord.
 * Never alters `expected` or the input payload.
 */
export function compareOutcomeAgainstExpected(
  expected: ExpectedScenarioRecord,
  outcome: AdapterResult,
  options: CompareOptions = {},
): CaseComparisonResult {
  const diffs: FieldDiff[] = [];
  const normalizations: FieldDiff[] = [];

  if (options.rawSourceBuffer) {
    const actualSha = sha256Buffer(options.rawSourceBuffer);
    if (
      actualSha !== expected.sourceSha256 ||
      options.rawSourceBuffer.length !== expected.sourceByteLength
    ) {
      diffs.push({
        category: 'source_corrupted',
        path: '$source',
        message: `Source bytes mismatch: expected sha256=${expected.sourceSha256} (${expected.sourceByteLength} B), got sha256=${actualSha} (${options.rawSourceBuffer.length} B)`,
        expected: { sha256: expected.sourceSha256, byteLength: expected.sourceByteLength },
        actual: { sha256: actualSha, byteLength: options.rawSourceBuffer.length },
      });
    }
  }

  // Case 1: Invalid fixture expected to be rejected
  if (expected.expectedOutcome === 'reject') {
    if (outcome.ok) {
      diffs.push({
        category: 'accepted_invalid',
        path: '$root',
        message: `Invalid scenario "${expected.caseId}" was unexpectedly accepted`,
        expected: 'reject',
        actual: 'accept',
      });
    } else if (expected.expectedErrorPatterns && expected.expectedErrorPatterns.length > 0) {
      const joined = (outcome.errors ?? []).join(' | ').toLowerCase();
      const matched = expected.expectedErrorPatterns.some((pat) => joined.includes(pat.toLowerCase()));
      if (!matched) {
        diffs.push({
          category: 'value_changed',
          path: '$errors',
          message: `Rejected "${expected.caseId}" with unexpected error message: ${joined || '(none)'}`,
          expected: expected.expectedErrorPatterns,
          actual: outcome.errors ?? [],
        });
      }
    }
    return {
      caseId: expected.caseId,
      kind: expected.kind,
      expectedOutcome: 'reject',
      actualOutcome: outcome.ok ? 'accept' : 'reject',
      ok: diffs.length === 0,
      diffs,
      normalizations,
      actualErrors: outcome.errors,
    };
  }

  // Case 2: Valid fixture expected to be accepted
  if (!outcome.ok) {
    diffs.push({
      category: 'unexpected_rejection',
      path: '$root',
      message: `Valid scenario "${expected.caseId}" was unexpectedly rejected: ${(outcome.errors ?? []).join('; ')}`,
      expected: 'accept',
      actual: outcome.errors ?? ['rejected without message'],
    });
    return {
      caseId: expected.caseId,
      kind: expected.kind,
      expectedOutcome: 'accept',
      actualOutcome: 'reject',
      ok: false,
      diffs,
      normalizations,
      actualErrors: outcome.errors,
    };
  }

  let actualObj: unknown = outcome.parsedValue;
  if (actualObj === undefined && outcome.exportedJson !== undefined) {
    try {
      actualObj = JSON.parse(outcome.exportedJson);
    } catch (err) {
      diffs.push({
        category: 'value_changed',
        path: '$root',
        message: `Adapter exported invalid JSON: ${(err as Error).message}`,
      });
      return {
        caseId: expected.caseId,
        kind: expected.kind,
        expectedOutcome: 'accept',
        actualOutcome: 'accept',
        ok: false,
        diffs,
        normalizations,
      };
    }
  }

  if (!isPlainRecord(actualObj) || !expected.explicitFields || !expected.summary) {
    diffs.push({
      category: 'value_changed',
      path: '$root',
      message: 'Actual payload is not a JSON object or expected record lacks explicitFields',
    });
    return {
      caseId: expected.caseId,
      kind: expected.kind,
      expectedOutcome: 'accept',
      actualOutcome: 'accept',
      ok: false,
      diffs,
      normalizations,
    };
  }

  const exp = expected.explicitFields;
  const normByPath = new Map<string, ExpectedNormalization>();
  for (const n of expected.expectedNormalizations) {
    normByPath.set(n.path, n);
  }

  const allowedRootKeys = new Set([
    'schemaVersion',
    'id',
    'name',
    'description',
    'era',
    'seed',
    'terrain',
    'armies',
    'formations',
    'assumptions',
    'historicalNote',
    'commanders',
  ]);
  for (const key of Object.keys(actualObj)) {
    if (!allowedRootKeys.has(key) && actualObj[key] !== undefined) {
      diffs.push({
        category: 'added_default',
        path: key,
        message: `Unexpected root key "${key}" added`,
        expected: undefined,
        actual: actualObj[key],
      });
    }
  }

  // Scalar top-level fields with explicit default-vs-authored separation
  const checkTopScalar = (
    key: 'schemaVersion' | 'id' | 'name' | 'description' | 'era' | 'seed',
  ) => {
    const expVal = exp[key];
    const actHas = hasOwn(actualObj, key);
    const actVal = actualObj[key];
    if (expVal !== undefined) {
      if (!actHas) {
        diffs.push({
          category: 'lost_field',
          path: key,
          message: `Explicit root field "${key}" was lost`,
          expected: expVal,
          actual: undefined,
        });
      } else if (!strictScalarEqual(expVal, actVal)) {
        diffs.push({
          category: 'value_changed',
          path: key,
          message: `Root field "${key}" changed from ${JSON.stringify(expVal)} to ${JSON.stringify(actVal)}`,
          expected: expVal,
          actual: actVal,
        });
      }
      return;
    }

    // Field was omitted in source save
    const allowedNorm = normByPath.get(key);
    if (!actHas) return;
    if (allowedNorm && allowedNorm.kind === 'defaulted_missing_field' && strictScalarEqual(allowedNorm.defaultValue, actVal)) {
      normalizations.push({
        category: 'expected_normalization',
        path: key,
        message: allowedNorm.reason,
        expected: undefined,
        actual: actVal,
      });
    } else {
      diffs.push({
        category: 'added_default',
        path: key,
        message: `Omitted field "${key}" received unexpected default ${JSON.stringify(actVal)}`,
        expected: allowedNorm?.defaultValue,
        actual: actVal,
      });
    }
  };

  checkTopScalar('schemaVersion');
  checkTopScalar('id');
  checkTopScalar('name');
  checkTopScalar('description');
  checkTopScalar('era');
  checkTopScalar('seed');

  // Terrain
  if (!isPlainRecord(actualObj.terrain)) {
    diffs.push({
      category: 'lost_field',
      path: 'terrain',
      message: 'Missing terrain object',
      expected: exp.terrain,
      actual: actualObj.terrain,
    });
  } else {
    compareExactRecordKeys(
      'terrain',
      exp.terrain as unknown as Record<string, unknown>,
      actualObj.terrain,
      ['preset', 'size', 'seed', 'hillHeight', 'forestDensity', 'riverWidth', 'fortificationStrength'],
      [],
      diffs,
    );
  }

  // Armies (exact order [0, 1])
  if (!Array.isArray(actualObj.armies) || actualObj.armies.length !== 2) {
    diffs.push({
      category: 'count_mismatch',
      path: 'armies',
      message: `Expected 2 armies, got ${Array.isArray(actualObj.armies) ? actualObj.armies.length : typeof actualObj.armies}`,
      expected: 2,
      actual: Array.isArray(actualObj.armies) ? actualObj.armies.length : actualObj.armies,
    });
  } else {
    for (let i = 0; i < 2; i++) {
      const actArmy = actualObj.armies[i];
      if (!isPlainRecord(actArmy)) {
        diffs.push({
          category: 'lost_field',
          path: `armies[${i}]`,
          message: `armies[${i}] is not an object`,
          expected: exp.armies[i],
          actual: actArmy,
        });
      } else {
        compareExactRecordKeys(
          `armies[${i}]`,
          exp.armies[i] as unknown as Record<string, unknown>,
          actArmy,
          ['id', 'name', 'factionId', 'primaryColor', 'secondaryColor'],
          [],
          diffs,
        );
      }
    }
  }

  // Formations (ordered list + explicit optional fields + independent counts)
  let actualArmy0 = 0;
  let actualArmy1 = 0;
  if (!Array.isArray(actualObj.formations)) {
    diffs.push({
      category: 'lost_field',
      path: 'formations',
      message: 'Missing formations array',
      expected: exp.formations.length,
      actual: actualObj.formations,
    });
  } else {
    const actFormations = actualObj.formations;
    for (const f of actFormations) {
      if (isPlainRecord(f) && typeof f.count === 'number') {
        if (f.armyId === 0) actualArmy0 += f.count;
        else if (f.armyId === 1) actualArmy1 += f.count;
      }
    }

    if (actFormations.length !== exp.formations.length) {
      diffs.push({
        category: 'count_mismatch',
        path: 'formations.length',
        message: `Formation count changed from ${exp.formations.length} to ${actFormations.length}`,
        expected: exp.formations.length,
        actual: actFormations.length,
      });
    } else {
      const expIds = exp.formations.map((f) => f.id);
      const actIds = actFormations.map((f) => (isPlainRecord(f) ? String(f.id) : ''));
      const sameSetDifferentOrder =
        expIds.some((id, idx) => actIds[idx] !== id) &&
        [...expIds].sort().join('\0') === [...actIds].sort().join('\0');
      if (sameSetDifferentOrder) {
        diffs.push({
          category: 'order_changed',
          path: 'formations',
          message: `Formation roster order changed (expected [${expIds.join(', ')}], got [${actIds.join(', ')}])`,
          expected: expIds,
          actual: actIds,
        });
      }

      for (let i = 0; i < exp.formations.length; i++) {
        const expF = exp.formations[i];
        const actF = actFormations[i];
        if (!isPlainRecord(actF)) {
          diffs.push({
            category: 'lost_field',
            path: `formations[${i}]`,
            message: `formations[${i}] is not an object`,
          });
          continue;
        }
        compareExactRecordKeys(
          `formations[${i}]`,
          expF as unknown as Record<string, unknown>,
          actF,
          ['id', 'name', 'armyId', 'unitType', 'count', 'x', 'z', 'facing', 'shape', 'stance'],
          ['pinned', 'model', 'tempo', 'spacing'],
          diffs,
        );
      }
    }

    if (
      actualArmy0 !== expected.summary.army0Agents ||
      actualArmy1 !== expected.summary.army1Agents
    ) {
      diffs.push({
        category: 'count_mismatch',
        path: '$counts',
        message: `Army agent totals changed: expected army0=${expected.summary.army0Agents}, army1=${expected.summary.army1Agents} (total ${expected.summary.totalAgents}); got army0=${actualArmy0}, army1=${actualArmy1} (total ${actualArmy0 + actualArmy1})`,
        expected: {
          army0: expected.summary.army0Agents,
          army1: expected.summary.army1Agents,
          total: expected.summary.totalAgents,
        },
        actual: {
          army0: actualArmy0,
          army1: actualArmy1,
          total: actualArmy0 + actualArmy1,
        },
      });
    }
  }

  // Assumptions
  const expAssump = exp.assumptions;
  const actAssump = actualObj.assumptions;
  const assumpKeys = [
    'moraleImpact',
    'fatigueRate',
    'chargeMultiplier',
    'flankingBonus',
    'arrowLethality',
    'cohesionStrength',
    'terrainSlopeEffect',
    'friendlyFire',
  ] as const;
  if (expAssump !== undefined) {
    if (!isPlainRecord(actAssump)) {
      diffs.push({
        category: 'lost_field',
        path: 'assumptions',
        message: 'Explicit assumptions object was lost',
        expected: expAssump,
        actual: actAssump,
      });
    } else {
      compareExactRecordKeys(
        'assumptions',
        expAssump as unknown as Record<string, unknown>,
        actAssump,
        assumpKeys,
        [],
        diffs,
      );
    }
  } else if (actAssump !== undefined) {
    const allowedNorm = normByPath.get('assumptions');
    if (allowedNorm && allowedNorm.kind === 'defaulted_missing_field' && isPlainRecord(actAssump)) {
      const defaultObj = allowedNorm.defaultValue as Record<string, unknown>;
      const tempDiffs: FieldDiff[] = [];
      compareExactRecordKeys('assumptions', defaultObj, actAssump, assumpKeys, [], tempDiffs);
      if (tempDiffs.length === 0) {
        normalizations.push({
          category: 'expected_normalization',
          path: 'assumptions',
          message: allowedNorm.reason,
          expected: undefined,
          actual: actAssump,
        });
      } else {
        for (const d of tempDiffs) {
          diffs.push({
            ...d,
            category: 'added_default',
            message: `Defaulted assumptions diverged from documented DEFAULT_ASSUMPTIONS: ${d.message}`,
          });
        }
      }
    } else {
      diffs.push({
        category: 'added_default',
        path: 'assumptions',
        message: 'Omitted assumptions received unexpected value',
        expected: undefined,
        actual: actAssump,
      });
    }
  }

  // Historical note
  if (exp.historicalNote === undefined) {
    if (hasOwn(actualObj, 'historicalNote')) {
      diffs.push({
        category: 'added_default',
        path: 'historicalNote',
        message: 'Omitted historicalNote was unexpectedly added',
        expected: undefined,
        actual: actualObj.historicalNote,
      });
    }
  } else if (!isPlainRecord(actualObj.historicalNote)) {
    diffs.push({
      category: 'lost_field',
      path: 'historicalNote',
      message: 'Explicit historicalNote was lost',
      expected: exp.historicalNote,
      actual: actualObj.historicalNote,
    });
  } else {
    const hnActual = actualObj.historicalNote;
    for (const k of Object.keys(hnActual)) {
      if (!['facts', 'disputed', 'reconstruction', 'abstractions'].includes(k)) {
        diffs.push({
          category: 'added_default',
          path: `historicalNote.${k}`,
          message: `Unexpected key historicalNote.${k}`,
          actual: hnActual[k],
        });
      }
    }
    compareStringArray('historicalNote.facts', exp.historicalNote.facts, hnActual.facts, diffs);
    compareStringArray('historicalNote.disputed', exp.historicalNote.disputed, hnActual.disputed, diffs);
    compareStringArray(
      'historicalNote.reconstruction',
      exp.historicalNote.reconstruction,
      hnActual.reconstruction,
      diffs,
    );
    compareStringArray(
      'historicalNote.abstractions',
      exp.historicalNote.abstractions,
      hnActual.abstractions,
      diffs,
    );
  }

  // Commanders (explicitly distinguishes omitted vs [null, null] vs explicit traits including 0)
  const expCmd = exp.commanders;
  const actCmd = actualObj.commanders;
  if (expCmd === undefined) {
    if (hasOwn(actualObj, 'commanders')) {
      diffs.push({
        category: 'added_default',
        path: 'commanders',
        message: 'Omitted commanders was unexpectedly defaulted',
        expected: undefined,
        actual: actCmd,
      });
    }
  } else if (!hasOwn(actualObj, 'commanders')) {
    const allowedNorm = normByPath.get('commanders');
    if (
      allowedNorm &&
      allowedNorm.kind === 'omitted_noop_commanders' &&
      expCmd.sides[0] === null &&
      expCmd.sides[1] === null
    ) {
      normalizations.push({
        category: 'expected_normalization',
        path: 'commanders',
        message: allowedNorm.reason,
        expected: expCmd,
        actual: undefined,
      });
    } else {
      diffs.push({
        category: 'lost_field',
        path: 'commanders',
        message: 'Explicit commanders configuration was dropped',
        expected: expCmd,
        actual: undefined,
      });
    }
  } else if (!isPlainRecord(actCmd)) {
    diffs.push({
      category: 'value_changed',
      path: 'commanders',
      message: 'commanders is not an object',
      expected: expCmd,
      actual: actCmd,
    });
  } else {
    for (const k of Object.keys(actCmd)) {
      if (k !== 'version' && k !== 'sides') {
        diffs.push({
          category: 'added_default',
          path: `commanders.${k}`,
          message: `Unexpected key commanders.${k}`,
          actual: actCmd[k],
        });
      }
    }
    if (!strictScalarEqual(expCmd.version, actCmd.version)) {
      diffs.push({
        category: 'value_changed',
        path: 'commanders.version',
        message: `commanders.version changed from ${expCmd.version} to ${String(actCmd.version)}`,
        expected: expCmd.version,
        actual: actCmd.version,
      });
    }
    if (!Array.isArray(actCmd.sides) || actCmd.sides.length !== 2) {
      diffs.push({
        category: 'value_changed',
        path: 'commanders.sides',
        message: 'commanders.sides must be a 2-element array',
        expected: expCmd.sides,
        actual: actCmd.sides,
      });
    } else {
      for (const side of [0, 1] as const) {
        const expSide = expCmd.sides[side];
        const actSide = actCmd.sides[side];
        const sidePath = `commanders.sides[${side}]`;
        if (expSide === null) {
          if (actSide !== null) {
            diffs.push({
              category: actSide === undefined ? 'lost_field' : 'added_default',
              path: sidePath,
              message: `Original commander side (${sidePath} = null) changed to ${JSON.stringify(actSide)}`,
              expected: null,
              actual: actSide,
            });
          }
        } else if (actSide === null || actSide === undefined) {
          diffs.push({
            category: 'lost_field',
            path: sidePath,
            message: `Active commander at ${sidePath} was dropped`,
            expected: expSide,
            actual: actSide,
          });
        } else if (!isPlainRecord(actSide)) {
          diffs.push({
            category: 'value_changed',
            path: sidePath,
            message: `Commander at ${sidePath} is not an object`,
            expected: expSide,
            actual: actSide,
          });
        } else {
          compareExactRecordKeys(
            sidePath,
            expSide as unknown as Record<string, unknown>,
            actSide,
            ['aggression', 'creativity', 'discipline'],
            [],
            diffs,
          );
        }
      }
    }
  }

  return {
    caseId: expected.caseId,
    kind: expected.kind,
    expectedOutcome: 'accept',
    actualOutcome: 'accept',
    ok: diffs.length === 0,
    diffs,
    normalizations,
    actualCounts: {
      army0: actualArmy0,
      army1: actualArmy1,
      total: actualArmy0 + actualArmy1,
    },
  };
}

export interface LoadedCorpusCase {
  caseId: string;
  kind: CompatCaseKind;
  sourcePath: string;
  rawBuffer: Buffer;
  expected: ExpectedScenarioRecord;
}

export function loadManifest(fixtureRoot = DEFAULT_FIXTURE_ROOT): ScenarioCompatManifest {
  const manifestPath = resolve(fixtureRoot, 'manifest.json');
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as ScenarioCompatManifest;
}

export function loadOfflineCorpusCases(fixtureRoot = DEFAULT_FIXTURE_ROOT): {
  manifest: ScenarioCompatManifest;
  cases: LoadedCorpusCase[];
} {
  const manifest = loadManifest(fixtureRoot);
  const cases: LoadedCorpusCase[] = [];

  for (const entry of manifest.publicEntries) {
    const rawBuffer = readFileSync(resolve(entry.blobPath));
    const expected = JSON.parse(
      readFileSync(resolve(entry.expectedResultPath), 'utf8'),
    ) as ExpectedScenarioRecord;
    cases.push({
      caseId: entry.caseId,
      kind: 'public_release',
      sourcePath: entry.blobPath,
      rawBuffer,
      expected,
    });
  }

  for (const entry of manifest.validFixtures) {
    const rawBuffer = readFileSync(resolve(entry.fixturePath));
    const expected = JSON.parse(
      readFileSync(resolve(entry.expectedResultPath), 'utf8'),
    ) as ExpectedScenarioRecord;
    cases.push({
      caseId: entry.caseId,
      kind: 'original_valid',
      sourcePath: entry.fixturePath,
      rawBuffer,
      expected,
    });
  }

  for (const entry of manifest.invalidFixtures) {
    const rawBuffer = readFileSync(resolve(entry.fixturePath));
    const expected = JSON.parse(
      readFileSync(resolve(entry.expectedResultPath), 'utf8'),
    ) as ExpectedScenarioRecord;
    cases.push({
      caseId: entry.caseId,
      kind: 'original_invalid',
      sourcePath: entry.fixturePath,
      rawBuffer,
      expected,
    });
  }

  return { manifest, cases };
}

/**
 * Run any engine-agnostic ScenarioCompatAdapter against all loaded corpus
 * cases (plus optional extra in-memory cases) without mutating expected files.
 */
export function runAdapterComparison(
  adapter: ScenarioCompatAdapter,
  cases: readonly LoadedCorpusCase[],
): CorpusComparisonReport {
  const results: CaseComparisonResult[] = [];
  let passedCases = 0;
  let normalizationCount = 0;

  for (const item of cases) {
    const outcome = adapter.importAndExport(item.rawBuffer.toString('utf8'), item.caseId);
    const cmp = compareOutcomeAgainstExpected(item.expected, outcome, {
      rawSourceBuffer: item.rawBuffer,
    });
    if (cmp.ok) passedCases++;
    normalizationCount += cmp.normalizations.length;
    results.push(cmp);
  }

  return {
    schemaVersion: 1,
    adapterName: adapter.name,
    ok: passedCases === cases.length,
    totalCases: cases.length,
    passedCases,
    failedCases: cases.length - passedCases,
    normalizationCount,
    results,
  };
}

export function formatHumanReport(report: CorpusComparisonReport): string {
  const lines: string[] = [];
  lines.push(
    `[scenario-compat] adapter=${report.adapterName} status=${report.ok ? 'PASS' : 'FAIL'} (${report.passedCases}/${report.totalCases} passed, ${report.normalizationCount} documented normalizations)`,
  );
  for (const r of report.results) {
    if (!r.ok) {
      lines.push(`  FAIL ${r.caseId} [${r.kind}] expected=${r.expectedOutcome} actual=${r.actualOutcome}`);
      for (const d of r.diffs) {
        lines.push(`    - (${d.category}) ${d.path}: ${d.message}`);
      }
    } else if (r.normalizations.length > 0) {
      lines.push(
        `  PASS ${r.caseId} [${r.kind}] (${r.normalizations.length} expected normalization${r.normalizations.length === 1 ? '' : 's'})`,
      );
      for (const n of r.normalizations) {
        lines.push(`    ~ (${n.category}) ${n.path}: ${n.message}`);
      }
    }
  }
  return lines.join('\n');
}
