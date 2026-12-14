import {
  BATTLEFIELD_DIMENSIONS,
  DEFAULT_ASSUMPTIONS,
  FACTION_CATALOG,
  FORMATION_TEMPLATES,
  TERRAIN_PRESET_LABELS,
  UNIT_CATALOG,
} from './catalog.js';
import type {
  ArmyConfig,
  BattlefieldSize,
  FormationPlacement,
  FormationShape,
  ScenarioV1,
  SimulationAssumptions,
  TacticalStance,
  TerrainConfig,
  TerrainPreset,
  UnitTypeId,
  ValidationResult,
} from './types.js';

const MAX_JSON_BYTES = 262_144; // 256 KiB guard against oversized untrusted files
const MAX_TOTAL_AGENTS = 25_000;
const MAX_FORMATIONS = 80;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const VALID_STANCES = new Set<TacticalStance>([
  'advance',
  'hold',
  'charge',
  'flank_left',
  'flank_right',
  'skirmish',
  'bombard',
]);

const VALID_SIZES = new Set<BattlefieldSize>(['small', 'medium', 'large']);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  errors: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key) || !allowed.has(key)) {
      errors.push(`Unknown or forbidden key "${path}.${key}"`);
    }
  }
}

function asFiniteNumber(v: unknown, min: number, max: number, path: string, errors: string[]): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    errors.push(`"${path}" must be a finite number`);
    return min;
  }
  if (v < min || v > max) {
    errors.push(`"${path}" (${v}) out of allowed range [${min}, ${max}]`);
    return Math.max(min, Math.min(max, v));
  }
  return v;
}

function asString(v: unknown, maxLen: number, path: string, errors: string[]): string {
  if (typeof v !== 'string' || v.trim().length === 0) {
    errors.push(`"${path}" must be a non-empty string`);
    return '';
  }
  if (v.length > maxLen) {
    errors.push(`"${path}" exceeds max length ${maxLen}`);
    return v.slice(0, maxLen);
  }
  return v;
}

const SCENARIO_KEYS = new Set([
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
]);

const TERRAIN_KEYS = new Set([
  'preset',
  'size',
  'seed',
  'hillHeight',
  'forestDensity',
  'riverWidth',
  'fortificationStrength',
]);

const ARMY_KEYS = new Set(['id', 'name', 'factionId', 'primaryColor', 'secondaryColor']);

const FORMATION_KEYS = new Set([
  'id',
  'name',
  'armyId',
  'unitType',
  'count',
  'x',
  'z',
  'facing',
  'shape',
  'stance',
]);

const ASSUMPTION_KEYS = new Set([
  'moraleImpact',
  'fatigueRate',
  'chargeMultiplier',
  'flankingBonus',
  'arrowLethality',
  'cohesionStrength',
  'terrainSlopeEffect',
  'friendlyFire',
]);

/**
 * Migrate legacy or partial scenario payloads forward to ScenarioV1 before strict validation.
 */
export function migrateScenario(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const copy: Record<string, unknown> = { ...raw };
  if (copy.schemaVersion === undefined) {
    copy.schemaVersion = 1;
  }
  if (copy.assumptions === undefined) {
    copy.assumptions = { ...DEFAULT_ASSUMPTIONS };
  }
  return copy;
}

export function validateScenario(rawInput: unknown): ValidationResult<ScenarioV1> {
  const errors: string[] = [];
  const input = migrateScenario(rawInput);

  if (!isPlainObject(input)) {
    return { ok: false, errors: ['Scenario root must be a JSON object'] };
  }

  checkAllowedKeys(input, SCENARIO_KEYS, 'scenario', errors);

  if (input.schemaVersion !== 1) {
    errors.push(`Unsupported schemaVersion "${String(input.schemaVersion)}"; expected 1`);
  }

  const id = asString(input.id, 80, 'scenario.id', errors);
  const name = asString(input.name, 120, 'scenario.name', errors);
  const description = typeof input.description === 'string' ? input.description.slice(0, 800) : '';
  const era = typeof input.era === 'string' && input.era.length > 0 ? input.era.slice(0, 100) : 'Custom';
  const seed = Math.floor(asFiniteNumber(input.seed, 0, 2_147_483_647, 'scenario.seed', errors));

  // Terrain
  let terrain: TerrainConfig = {
    preset: 'open_plains',
    size: 'medium',
    seed: 1,
    hillHeight: 0.3,
    forestDensity: 0.2,
    riverWidth: 0,
    fortificationStrength: 0,
  };
  if (!isPlainObject(input.terrain)) {
    errors.push('scenario.terrain must be an object');
  } else {
    checkAllowedKeys(input.terrain, TERRAIN_KEYS, 'scenario.terrain', errors);
    const preset = input.terrain.preset as TerrainPreset;
    if (!(preset in TERRAIN_PRESET_LABELS)) {
      errors.push(`Invalid terrain preset "${String(preset)}"`);
    }
    const size = input.terrain.size as BattlefieldSize;
    if (!VALID_SIZES.has(size)) {
      errors.push(`Invalid terrain size "${String(size)}"`);
    }
    terrain = {
      preset: preset in TERRAIN_PRESET_LABELS ? preset : 'open_plains',
      size: VALID_SIZES.has(size) ? size : 'medium',
      seed: Math.floor(asFiniteNumber(input.terrain.seed, 0, 2_147_483_647, 'terrain.seed', errors)),
      hillHeight: asFiniteNumber(input.terrain.hillHeight, 0, 1, 'terrain.hillHeight', errors),
      forestDensity: asFiniteNumber(input.terrain.forestDensity, 0, 1, 'terrain.forestDensity', errors),
      riverWidth: asFiniteNumber(input.terrain.riverWidth, 0, 1, 'terrain.riverWidth', errors),
      fortificationStrength: asFiniteNumber(
        input.terrain.fortificationStrength,
        0,
        1,
        'terrain.fortificationStrength',
        errors,
      ),
    };
  }

  // Armies
  const armies: ArmyConfig[] = [];
  if (!Array.isArray(input.armies) || input.armies.length !== 2) {
    errors.push('scenario.armies must contain exactly 2 army entries');
  } else {
    for (let idx = 0; idx < 2; idx++) {
      const a = input.armies[idx];
      if (!isPlainObject(a)) {
        errors.push(`scenario.armies[${idx}] must be an object`);
        continue;
      }
      checkAllowedKeys(a, ARMY_KEYS, `scenario.armies[${idx}]`, errors);
      if (a.id !== idx) {
        errors.push(`scenario.armies[${idx}].id must equal ${idx}`);
      }
      const aName = asString(a.name, 80, `armies[${idx}].name`, errors);
      const factionId = typeof a.factionId === 'string' && a.factionId in FACTION_CATALOG
        ? a.factionId
        : 'roman_republic';
      if (typeof a.factionId !== 'string' || !(a.factionId in FACTION_CATALOG)) {
        errors.push(`Invalid factionId "${String(a.factionId)}" at armies[${idx}]`);
      }
      const primaryColor = typeof a.primaryColor === 'string' && HEX_COLOR_RE.test(a.primaryColor)
        ? a.primaryColor
        : '#a62626';
      const secondaryColor = typeof a.secondaryColor === 'string' && HEX_COLOR_RE.test(a.secondaryColor)
        ? a.secondaryColor
        : '#d4af37';
      if (typeof a.primaryColor !== 'string' || !HEX_COLOR_RE.test(a.primaryColor)) {
        errors.push(`Invalid hex primaryColor at armies[${idx}]`);
      }
      if (typeof a.secondaryColor !== 'string' || !HEX_COLOR_RE.test(a.secondaryColor)) {
        errors.push(`Invalid hex secondaryColor at armies[${idx}]`);
      }
      armies.push({
        id: idx as 0 | 1,
        name: aName,
        factionId,
        primaryColor,
        secondaryColor,
      });
    }
  }

  // Formations
  const dims = BATTLEFIELD_DIMENSIONS[terrain.size];
  const halfW = dims.width * 0.48;
  const halfD = dims.depth * 0.48;
  const formations: FormationPlacement[] = [];
  const seenIds = new Set<string>();
  let totalAgents = 0;

  if (!Array.isArray(input.formations) || input.formations.length === 0) {
    errors.push('scenario.formations must be a non-empty array');
  } else {
    if (input.formations.length > MAX_FORMATIONS) {
      errors.push(`scenario.formations exceeds maximum of ${MAX_FORMATIONS}`);
    }
    for (let i = 0; i < Math.min(input.formations.length, MAX_FORMATIONS); i++) {
      const f = input.formations[i];
      if (!isPlainObject(f)) {
        errors.push(`formations[${i}] must be an object`);
        continue;
      }
      checkAllowedKeys(f, FORMATION_KEYS, `formations[${i}]`, errors);
      const fId = asString(f.id, 64, `formations[${i}].id`, errors);
      if (seenIds.has(fId)) {
        errors.push(`Duplicate formation id "${fId}"`);
      }
      seenIds.add(fId);
      const fName = asString(f.name, 80, `formations[${i}].name`, errors);
      const armyId = f.armyId === 0 || f.armyId === 1 ? f.armyId : 0;
      if (f.armyId !== 0 && f.armyId !== 1) {
        errors.push(`formations[${i}].armyId must be 0 or 1`);
      }
      const unitType = f.unitType as UnitTypeId;
      if (!(unitType in UNIT_CATALOG)) {
        errors.push(`Invalid unitType "${String(unitType)}" at formations[${i}]`);
      }
      const maxForUnit = unitType === 'siege_onager' ? 40 : 4000;
      const count = Math.floor(asFiniteNumber(f.count, 1, maxForUnit, `formations[${i}].count`, errors));
      totalAgents += count;
      const x = asFiniteNumber(f.x, -halfW, halfW, `formations[${i}].x`, errors);
      const z = asFiniteNumber(f.z, -halfD, halfD, `formations[${i}].z`, errors);
      const facing = asFiniteNumber(f.facing, -Math.PI * 4, Math.PI * 4, `formations[${i}].facing`, errors);
      const shape = f.shape as FormationShape;
      if (!(shape in FORMATION_TEMPLATES)) {
        errors.push(`Invalid formation shape "${String(shape)}" at formations[${i}]`);
      }
      const stance = f.stance as TacticalStance;
      if (!VALID_STANCES.has(stance)) {
        errors.push(`Invalid tactical stance "${String(stance)}" at formations[${i}]`);
      }
      formations.push({
        id: fId,
        name: fName,
        armyId,
        unitType: unitType in UNIT_CATALOG ? unitType : 'light_infantry',
        count,
        x,
        z,
        facing,
        shape: shape in FORMATION_TEMPLATES ? shape : 'line',
        stance: VALID_STANCES.has(stance) ? stance : 'advance',
      });
    }
  }

  if (totalAgents > MAX_TOTAL_AGENTS) {
    errors.push(`Total agents (${totalAgents}) exceeds V1 safety limit (${MAX_TOTAL_AGENTS})`);
  }

  // Assumptions
  let assumptions: SimulationAssumptions = { ...DEFAULT_ASSUMPTIONS };
  if (!isPlainObject(input.assumptions)) {
    errors.push('scenario.assumptions must be an object');
  } else {
    checkAllowedKeys(input.assumptions, ASSUMPTION_KEYS, 'scenario.assumptions', errors);
    assumptions = {
      moraleImpact: asFiniteNumber(input.assumptions.moraleImpact ?? 1, 0.2, 2.5, 'assumptions.moraleImpact', errors),
      fatigueRate: asFiniteNumber(input.assumptions.fatigueRate ?? 1, 0.0, 2.5, 'assumptions.fatigueRate', errors),
      chargeMultiplier: asFiniteNumber(input.assumptions.chargeMultiplier ?? 2.5, 0.5, 4.0, 'assumptions.chargeMultiplier', errors),
      flankingBonus: asFiniteNumber(input.assumptions.flankingBonus ?? 1.5, 1.0, 2.5, 'assumptions.flankingBonus', errors),
      arrowLethality: asFiniteNumber(input.assumptions.arrowLethality ?? 1, 0.2, 2.5, 'assumptions.arrowLethality', errors),
      cohesionStrength: asFiniteNumber(input.assumptions.cohesionStrength ?? 1, 0.2, 2.5, 'assumptions.cohesionStrength', errors),
      terrainSlopeEffect: asFiniteNumber(input.assumptions.terrainSlopeEffect ?? 1, 0.0, 2.5, 'assumptions.terrainSlopeEffect', errors),
      friendlyFire: Boolean(input.assumptions.friendlyFire),
    };
  }

  if (errors.length > 0 || armies.length !== 2) {
    return { ok: false, errors };
  }

  const result: ScenarioV1 = {
    schemaVersion: 1,
    id,
    name,
    description,
    era,
    seed,
    terrain,
    armies: [armies[0], armies[1]],
    formations,
    assumptions,
  };

  if (isPlainObject(input.historicalNote)) {
    const hn = input.historicalNote;
    const strArr = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 12) : [];
    result.historicalNote = {
      facts: strArr(hn.facts),
      disputed: strArr(hn.disputed),
      reconstruction: strArr(hn.reconstruction),
      abstractions: strArr(hn.abstractions),
    };
  }

  return { ok: true, value: result, errors: [] };
}

export function parseScenarioJson(rawText: string): ValidationResult<ScenarioV1> {
  if (rawText.length > MAX_JSON_BYTES) {
    return { ok: false, errors: [`Scenario JSON exceeds ${MAX_JSON_BYTES} byte safety limit`] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return { ok: false, errors: [`Invalid JSON: ${(err as Error).message}`] };
  }
  return validateScenario(parsed);
}

export function serializeScenario(scenario: ScenarioV1): string {
  return JSON.stringify(scenario, null, 2);
}

export function countScenarioAgents(scenario: ScenarioV1): { total: number; army0: number; army1: number } {
  let army0 = 0;
  let army1 = 0;
  for (const f of scenario.formations) {
    if (f.armyId === 0) army0 += f.count;
    else army1 += f.count;
  }
  return { total: army0 + army1, army0, army1 };
}
