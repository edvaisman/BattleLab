import {
  BATTLEFIELD_DIMENSIONS,
  DEFAULT_ASSUMPTIONS,
  FACTION_CATALOG,
  FORMATION_TEMPLATES,
  TERRAIN_PRESET_LABELS,
  UNIT_CATALOG,
  supportsModel,
} from './catalog.js';
import { isCapability, capabilityCheck, compatibleRevision, type Capability } from './capabilities.js';
import { validConvoy } from './v4/convoyValidation.js';
import { canAccumulate } from './missions.js';
import { isReinforcement, supportsReinforcement, acceptsFieldRequests, isFieldRequest, requestReview, isCoverOrder, isCrossingOrder, DIRECTIVES, GENERAL_MODES, FIELD_RULES, isNeonTeam, isProfile, isProfileRules, MODEL_NAMES, type GeneralMode, type ModelId } from './types.js';
import type {
  ArmyConfig,
  Commanders,
  BattlefieldSize,
  FormationPlacement,
  FormationShape,
  Mission,
  RecordedDirective,
  ScenarioV1,
  SimulationAssumptions,
  TacticalStance,
  TerrainConfig,
  TerrainPreset,
  UnitTypeId,
  ValidationResult,
} from './types.js';

export const MAX_JSON_BYTES = 262_144; // 256 KiB guard against oversized untrusted files
export const MAX_TOTAL_AGENTS = 30_000;
export const MAX_FORMATIONS = 80;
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

function hasKey(catalog: object, id: unknown): boolean {
  return typeof id === 'string' && Object.hasOwn(catalog, id);
}

// Never call user-supplied toString/valueOf properties while reporting a type error.
function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  return String(value).slice(0, 120);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)
  );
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

function asInteger(v: unknown, min: number, max: number, path: string, errors: string[]): number {
  if (!Number.isSafeInteger(v)) errors.push(`"${path}" must be an integer`);
  return asFiniteNumber(v, min, max, path, errors);
}

function option<const T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  errors: string[],
): T {
  if (typeof value === 'string' && allowed.includes(value as T)) return value as T;
  errors.push('Unknown ' + path);
  return allowed[0];
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

function asString(v: unknown, maxLen: number, path: string, errors: string[]): string {
  if (typeof v !== 'string' || v.trim().length === 0) {
    errors.push(`"${path}" must be a non-empty string`);
    return '';
  }
  if (CONTROL_CHAR_RE.test(v)) {
    errors.push(`"${path}" must not contain control characters`);
    return '';
  }
  if (v.length > maxLen) {
    errors.push(`"${path}" exceeds max length ${maxLen}`);
    return v.slice(0, maxLen);
  }
  return v;
}

const SCENARIO_KEYS = new Set([
  'mission',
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

const TERRAIN_KEYS = new Set([
  'layout',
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
  'drill',
  'protection',
  'duty',
  'rider',
  'platforms',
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
  'pinned',
  'model',
  'tempo',
  'spacing',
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
    errors.push(`Unsupported schemaVersion "${describe(input.schemaVersion)}"; expected 1`);
  }

  const id = asString(input.id, 80, 'scenario.id', errors);
  if (hasKey(Object.prototype, id) || FORBIDDEN_KEYS.has(id)) errors.push('Reserved scenario id');
  const name = asString(input.name, 120, 'scenario.name', errors);
  if (
    input.description !== undefined &&
    (typeof input.description !== 'string' || input.description.length > 800)
  )
    errors.push('Invalid scenario description');
  if (
    input.era !== undefined &&
    (typeof input.era !== 'string' || !input.era.trim() || input.era.length > 100)
  )
    errors.push('Invalid era');
  const description = typeof input.description === 'string' ? input.description.slice(0, 800) : '';
  const era = typeof input.era === 'string' && input.era.length > 0 ? input.era.slice(0, 100) : 'Custom';
  const seed = asInteger(input.seed, 0, 2_147_483_647, 'scenario.seed', errors);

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
    if (!hasKey(TERRAIN_PRESET_LABELS, preset)) {
      errors.push(`Invalid terrain preset "${describe(preset)}"`);
    }
    const size = input.terrain.size as BattlefieldSize;
    if (!VALID_SIZES.has(size)) {
      errors.push(`Invalid terrain size "${describe(size)}"`);
    }
    if (input.terrain.layout !== undefined &&
        (input.terrain.layout !== 'rotation-v1' || (size !== 'large' && size !== 'medium') || preset === 'hilltop_fortress' ||
          Number(input.terrain.fortificationStrength) > 0.1)) {
      errors.push('Rotated layouts require a medium or large field without fortifications');
    }
    terrain = {
      ...(input.terrain.layout === 'rotation-v1' && { layout: 'rotation-v1' as const }),
      preset: hasKey(TERRAIN_PRESET_LABELS, preset) ? preset : 'open_plains',
      size: VALID_SIZES.has(size) ? size : 'medium',
      seed: asInteger(input.terrain.seed, 0, 2_147_483_647, 'terrain.seed', errors),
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
      const factionId =
        typeof a.factionId === 'string' && hasKey(FACTION_CATALOG, a.factionId)
          ? a.factionId
          : 'roman_republic';
      if (typeof a.factionId !== 'string' || !hasKey(FACTION_CATALOG, a.factionId)) {
        errors.push(`Invalid factionId "${describe(a.factionId)}" at armies[${idx}]`);
      }
      const primaryColor =
        typeof a.primaryColor === 'string' && HEX_COLOR_RE.test(a.primaryColor) ? a.primaryColor : '#a62626';
      const secondaryColor =
        typeof a.secondaryColor === 'string' && HEX_COLOR_RE.test(a.secondaryColor)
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
      if (hasKey(Object.prototype, fId) || FORBIDDEN_KEYS.has(fId)) errors.push('Reserved formation id');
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
      if (!hasKey(UNIT_CATALOG, unitType)) {
        errors.push(`Invalid unitType "${describe(unitType)}" at formations[${i}]`);
      }
      const maxForUnit = unitType === 'siege_onager' ? 40 : 4000;
      const count = asInteger(f.count, 1, maxForUnit, `formations[${i}].count`, errors);
      totalAgents += count;
      const x = asFiniteNumber(f.x, -halfW, halfW, `formations[${i}].x`, errors);
      const z = asFiniteNumber(f.z, -halfD, halfD, `formations[${i}].z`, errors);
      const facing = asFiniteNumber(f.facing, -Math.PI * 4, Math.PI * 4, `formations[${i}].facing`, errors);
      const shape = f.shape as FormationShape;
      if (!hasKey(FORMATION_TEMPLATES, shape)) {
        errors.push(`Invalid formation shape "${describe(shape)}" at formations[${i}]`);
      }
      const stance = f.stance as TacticalStance;
      if (!VALID_STANCES.has(stance)) {
        errors.push(`Invalid tactical stance "${describe(stance)}" at formations[${i}]`);
      }
      const variant: Partial<FormationPlacement> = {};
      if ([f.drill, f.duty, f.rider, f.platforms].some((v) => v !== undefined) && !input.mission)
        errors.push('Group options require V3 mission rules');
      if (f.protection !== undefined) {
        if (!isPlainObject(input.mission) || input.mission.engine !== 'command-v1')
          errors.push('Protection requires the command rules');
        variant.protection = option(f.protection, ['light', 'reinforced'], 'protection', errors);
      }
      if (f.drill !== undefined)
        variant.drill = option(
          f.drill,
          ['close', 'flexible', 'patient', 'bold', 'pairs', 'variable', 'follow'],
          'drill',
          errors,
        );
      if (
        f.drill === 'variable' &&
        ((shape !== 'line' && shape !== 'square') ||
          unitType === 'cavalry' ||
          unitType === 'siege_onager' ||
          f.platforms ||
          count < 16)
      )
        errors.push(
          'Line and square requires at least 16 foot members in a line or square without platforms.',
        );
      if (f.duty !== undefined)
        variant.duty = option(f.duty, ['line', 'wing', 'reserve', 'relief'], 'duty', errors);
      if (f.rider !== undefined) {
        if (unitType !== 'cavalry') errors.push('Rider options require a mounted unit');
        variant.rider = option(f.rider, ['outrider', 'warden'], 'rider', errors);
      }
      if (f.platforms !== undefined) {
        if (unitType === 'cavalry' || unitType === 'siege_onager' || count < 4)
          errors.push('Platforms require groups of at least four foot members');
        variant.platforms = asInteger(
          f.platforms,
          1,
          Math.min(16, Math.floor(count / 4)),
          'platforms',
          errors,
        );
      }
      if (f.pinned !== undefined) {
        if (typeof f.pinned !== 'boolean') errors.push('Formation pin must be a boolean');
        else variant.pinned = f.pinned;
      }
      if (f.model !== undefined) {
        if (!hasKey(MODEL_NAMES, f.model)) errors.push('Unknown visual model');
        else if (hasKey(UNIT_CATALOG, unitType) && !supportsModel(unitType, f.model as ModelId)) {
          errors.push('Incompatible visual model. Choose Match unit or faction for this role.');
        } else variant.model = f.model as ModelId;
      }
      if (f.tempo !== undefined) variant.tempo = asFiniteNumber(f.tempo, 0.75, 1.25, 'tempo', errors);
      if (f.spacing !== undefined) variant.spacing = asFiniteNumber(f.spacing, 0.9, 1.5, 'spacing', errors);
      formations.push({
        ...variant,
        id: fId,
        name: fName,
        armyId,
        unitType: hasKey(UNIT_CATALOG, unitType) ? unitType : 'light_infantry',
        count,
        x,
        z,
        facing,
        shape: hasKey(FORMATION_TEMPLATES, shape) ? shape : 'line',
        stance: VALID_STANCES.has(stance) ? stance : 'advance',
      });
    }
  }

  for (const army of [0, 1]) {
    if (!formations.some((f) => f.armyId === army)) errors.push('Each army needs at least one formation');
  }

  if (totalAgents > MAX_TOTAL_AGENTS) {
    errors.push(`Total agents (${totalAgents}) exceeds scenario safety limit (${MAX_TOTAL_AGENTS})`);
  }

  // Assumptions
  let assumptions: SimulationAssumptions = { ...DEFAULT_ASSUMPTIONS };
  if (!isPlainObject(input.assumptions)) {
    errors.push('scenario.assumptions must be an object');
  } else {
    checkAllowedKeys(input.assumptions, ASSUMPTION_KEYS, 'scenario.assumptions', errors);
    if (typeof input.assumptions.friendlyFire !== 'boolean') errors.push('friendlyFire must be a boolean');
    assumptions = {
      moraleImpact: asFiniteNumber(
        input.assumptions.moraleImpact,
        0.2,
        2.5,
        'assumptions.moraleImpact',
        errors,
      ),
      fatigueRate: asFiniteNumber(input.assumptions.fatigueRate, 0.0, 2.5, 'assumptions.fatigueRate', errors),
      chargeMultiplier: asFiniteNumber(
        input.assumptions.chargeMultiplier,
        0.5,
        4.0,
        'assumptions.chargeMultiplier',
        errors,
      ),
      flankingBonus: asFiniteNumber(
        input.assumptions.flankingBonus,
        1.0,
        2.5,
        'assumptions.flankingBonus',
        errors,
      ),
      arrowLethality: asFiniteNumber(
        input.assumptions.arrowLethality,
        0.2,
        2.5,
        'assumptions.arrowLethality',
        errors,
      ),
      cohesionStrength: asFiniteNumber(
        input.assumptions.cohesionStrength,
        0.2,
        2.5,
        'assumptions.cohesionStrength',
        errors,
      ),
      terrainSlopeEffect: asFiniteNumber(
        input.assumptions.terrainSlopeEffect,
        0.0,
        2.5,
        'assumptions.terrainSlopeEffect',
        errors,
      ),
      friendlyFire: input.assumptions.friendlyFire === true,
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
  if (input.mission !== undefined) {
    const m = input.mission;
    if (!isPlainObject(m) || m.version !== 3 || m.policy !== 1)
      return { ok: false, errors: ['Unsupported mission or decision policy'] };
    checkAllowedKeys(
      m,
      new Set([
        'version',
        'policy',
        'engine',
        'generals',
        'commandRules',
        'revision',
        'authored',
        'requires',
        'kind',
        'seconds',
        'scoring',
        'supply',
        'traffic',
        'convoyMission',
        'sustain',
        'x',
        'z',
        'radius',
        'stock',
        'opening',
        'district',
        'streets',
        'expanded',
        'orders',
      ]),
      'mission',
      errors,
    );
    if (m.engine !== undefined && m.engine !== 'command-v1') errors.push('Unknown mission engine');
    if (m.commandRules !== undefined && (!isProfileRules(m.commandRules) || m.engine !== 'command-v1'))
      errors.push('Unknown command rules or missing command engine');
    if (Array.isArray(m.generals) && m.generals.some(isProfile) && !isProfileRules(m.commandRules))
      errors.push('These General profiles require versioned command field rules');
    if (Array.isArray(m.generals) && m.generals.some(isNeonTeam) && m.commandRules !== FIELD_RULES)
      errors.push('Neon requires field rules ' + FIELD_RULES);
    if (m.generals !== undefined) {
      if (m.engine !== 'command-v1') errors.push('Army generals require command rules');
      if (
        !Array.isArray(m.generals) ||
        m.generals.length !== 2 ||
        !GENERAL_MODES.includes(m.generals[0] as never) ||
        !GENERAL_MODES.includes(m.generals[1] as never)
      ) {
        errors.push('Expected two valid mission general modes');
      }
    }
    if (m.revision !== undefined && !compatibleRevision(m.revision))
      errors.push('Unsupported mission rules revision');
    if (
      m.authored !== undefined &&
      (typeof m.authored !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(m.authored) ||
        !Number.isFinite(Date.parse(m.authored)) ||
        new Date(m.authored).toISOString().slice(0, 10) !== m.authored)
    )
      errors.push('Expected an authored date in YYYY-MM-DD format');
    const requested: Capability[] = [];
    if (m.requires !== undefined) {
      if (!Array.isArray(m.requires) || m.requires.length > 32)
        errors.push('Expected a short capability list');
      else
        for (const key of m.requires) {
          if (!isCapability(key)) {
            errors.push(
              'Unsupported mission capability ' + (typeof key === 'string' ? key.slice(0, 48) : ''),
            );
            continue;
          }
          if (requested.includes(key)) errors.push('Duplicate mission capability ' + key);
          else requested.push(key);
        }
    }
    const seconds = asInteger(m.seconds, 10, 1800, 'mission.seconds', errors);
    const radius = asFiniteNumber(
      m.radius,
      3,
      Math.min(110, halfW - 24, halfD - 24),
      'mission.radius',
      errors,
    );
    const orders: RecordedDirective[] = [];
    if (!Array.isArray(m.orders) || m.orders.length > 512) errors.push('Expected at most 512 dated orders');
    else
      for (const raw of m.orders) {
        if (!isPlainObject(raw)) {
          errors.push('Invalid mission order');
          break;
        }
        checkAllowedKeys(raw, new Set(['tick', 'group', 'order']), 'mission.orders', errors);
        const tick = asInteger(
          raw.tick,
          Math.max(1, orders.at(-1)?.tick ?? 1),
          m.kind === 'deathmatch' ? 0x7fffffff : seconds * 20,
          'order.tick',
          errors,
        );
        const group = asString(raw.group, 64, 'order.group', errors);
        if (!seenIds.has(group)) errors.push('Order must refer to an existing formation');
        orders.push({
          tick,
          group,
          order: option(raw.order, DIRECTIVES, 'order', errors),
        });
      }
    if (typeof m.district !== 'boolean') errors.push('Expected a district switch');
    if (m.streets !== undefined && (!m.district || m.streets !== 'regular'))
      errors.push('Regular streets require a district');
    if (
      m.expanded !== undefined &&
      (typeof m.expanded !== 'boolean' || !m.district || terrain.size !== 'large')
    )
      errors.push('Expanded streets require a large district');
    if (
      m.district &&
      (terrain.preset !== 'open_plains' ||
        terrain.fortificationStrength > 0.1 ||
        terrain.riverWidth > 0.05 ||
        terrain.size === 'small')
    )
      errors.push('Districts require a medium or large open plain without a wall or river');
    const mission: Mission = {
      version: 3,
      policy: 1,
      ...(m.engine === 'command-v1' ? { engine: m.engine } : {}),
      ...(isProfileRules(m.commandRules) ? { commandRules: m.commandRules } : {}),
      ...(Array.isArray(m.generals) && m.generals.length === 2 && GENERAL_MODES.includes(m.generals[0] as never) && GENERAL_MODES.includes(m.generals[1] as never) ? { generals: [m.generals[0] as GeneralMode, m.generals[1] as GeneralMode] as [GeneralMode, GeneralMode] } : {}),
      ...(compatibleRevision(m.revision) ? { revision: m.revision } : {}),
      ...(typeof m.authored === 'string' ? { authored: m.authored } : {}),
      ...(m.requires === undefined ? {} : { requires: requested }),
      kind: option(
        m.kind,
        ['control', 'hold', 'passage', 'plazas', 'withdraw', 'escort', 'reinforce', 'occupation', 'deathmatch'],
        'mission.kind',
        errors,
      ),
      seconds,
      ...(m.scoring === 'cumulative' || m.scoring === 'continuous' ? { scoring: m.scoring } : {}),
      ...(m.supply === 'lines-v1' ? { supply: m.supply } : {}),
      ...(m.traffic === 'columns-v1' ? { traffic: m.traffic } : {}),
      sustain: asInteger(
        m.sustain, 1, m.scoring === 'cumulative' && (m.kind === 'plazas' || m.supply === 'lines-v1') ? 4 * seconds : seconds,
        'mission.sustain', errors,
      ),
      x: asFiniteNumber(m.x, -halfW + radius, halfW - radius, 'mission.x', errors),
      z: asFiniteNumber(m.z, -halfD + radius, halfD - radius, 'mission.z', errors),
      radius,
      stock: asInteger(m.stock, 0, 200, 'mission.stock', errors),
      opening: option(
        m.opening,
        ['contest', 'single', 'open', 'double', 'sealed', 'switch'],
        'mission.opening',
        errors,
      ),
      district: m.district === true,
      ...(m.streets === 'regular' ? { streets: m.streets } : {}),
      ...(m.expanded === undefined ? {} : { expanded: m.expanded === true }),
      orders,
    };
    if (m.convoyMission !== undefined) {
      if (validConvoy(m.convoyMission, mission, formations, halfW, halfD)) {
        mission.convoyMission = structuredClone(m.convoyMission);
      } else errors.push('Invalid convoy, roster, corridor or deadline');
    }
    for (const o of orders) if (isFieldRequest(o.order)) {
      const unit = formations.find(f => f.id === o.group);
      if (!unit || !acceptsFieldRequests(mission, unit.armyId) ||
          o.tick <= 20 || requestReview(o.tick) > mission.seconds * 20)
        errors.push('A commander request needs an active field team and an upcoming review');
    }
    for (const [i, o] of orders.entries()) if (isReinforcement(o.order)) {
      if (!supportsReinforcement(mission) || o.tick >= mission.seconds * 20)
        errors.push('Reinforcements require current Supply Lines rules and time to respond');
      if (orders.slice(0, i).some(p => p.tick === o.tick && p.group === o.group))
        errors.push('A new reinforcement plan cannot overtake another order at the same tick');
    }
    if (orders.some(o => isCoverOrder(o.order) &&
        (!mission.traffic || !mission.convoyMission?.rearGuardGroupIds.includes(o.group))))
      errors.push('An after-cover route needs an assigned convoy rear guard');
    if (!mission.traffic && orders.some(o => isCrossingOrder(o.order)))
      errors.push('Crossing orders require a river traffic mission');
    if (m.traffic !== undefined && (m.traffic !== 'columns-v1' || mission.engine !== 'command-v1' ||
        terrain.preset !== 'river_crossing' || terrain.fortificationStrength > 0.1 || mission.district))
      errors.push('Column traffic requires a command mission on an unfortified river');
    if (m.supply !== undefined && (
      mission.supply !== 'lines-v1' || mission.kind !== 'control' || mission.district ||
      mission.scoring !== 'cumulative' || mission.engine !== 'command-v1' ||
      mission.x !== 0 || mission.z !== 0 || mission.radius !== 42 || terrain.size !== 'large'
    )) errors.push('Supply Lines requires cumulative command control on a large open field centered at 0, 0 with a radius of 42');
    if (!mission.supply && orders.some(o => o.order.startsWith('supply-')))
      errors.push('Supply orders require Supply Lines');
    if (m.scoring !== undefined && (!mission.scoring || !canAccumulate(mission.kind) || !mission.engine))
      errors.push('Select a supported scoring rule for a command game with a circle or four squares');
    if (
      mission.kind === 'plazas' &&
      (!mission.district || mission.x !== 0 || mission.z !== 0 || mission.radius > 24)
    )
      errors.push('Four squares require a district centered on 0, 0 and a radius up to 24');
    if (mission.kind === 'deathmatch' && !mission.engine)
      errors.push('Last side standing requires the command engine');
    if (mission.kind === 'occupation') {
      if (!mission.engine || !mission.district || mission.x || mission.z || mission.radius !== 60)
        errors.push(
          'Town occupation needs the command engine and the district grid centered at 0, 0 with 60-unit half wards',
        );
      if (formations.filter((f) => !f.armyId && f.count >= 3).length < 3)
        errors.push('Provide three visiting groups of at least three people to occupy three wards');
      if (!formations.some((f) => f.armyId === 1 && f.count >= 3))
        errors.push('Provide a defending group of at least three people');
    }
    if (
      mission.kind !== 'plazas' &&
      mission.kind !== 'occupation' &&
      orders.some((o) => o.order.startsWith('plaza-'))
    )
      errors.push('Area orders require a four-square or town mission');
    const visitors = formations.filter((f) => f.armyId === 0);
    if (
      mission.kind === 'escort' &&
      (!visitors.some((f) => f.platforms) || visitors.reduce((n, f) => n + f.count, 0) < 5)
    )
      errors.push('An escort needs a visiting cart and at least five visitors');
    if (mission.kind === 'reinforce' && (!visitors.some((f) => f.duty === 'reserve') || visitors.length < 2))
      errors.push('Reinforcement needs a visiting reserve and at least one other visiting group');
    if (mission.opening !== 'contest' && terrain.preset !== 'hilltop_fortress')
      errors.push('Gate options require the hilltop');
    if (errors.length) return { ok: false, errors };
    for (const check of capabilityCheck({ terrain, formations, mission }, requested))
      if (check.level === 'missing' || check.level === 'unsupported') errors.push(check.detail);
    if (errors.length) return { ok: false, errors };
    result.mission = mission;
  }

  if (input.commanders !== undefined) {
    const source = input.commanders;
    if (
      !isPlainObject(source) ||
      source.version !== 1 ||
      !Array.isArray(source.sides) ||
      source.sides.length !== 2
    )
      return { ok: false, errors: ['Expected version 1 commanders for both armies'] };
    checkAllowedKeys(source, new Set(['version', 'sides']), 'commanders', errors);
    const sides: Commanders['sides'] = [null, null];
    for (const side of [0, 1] as const) {
      const traits = source.sides[side];
      if (traits === null) continue;
      const path = 'commanders.sides[' + side + ']';
      if (!isPlainObject(traits)) {
        errors.push('Invalid commander at ' + path);
        continue;
      }
      checkAllowedKeys(traits, new Set(['aggression', 'creativity', 'discipline']), path, errors);
      sides[side] = {
        aggression: asInteger(traits.aggression, 0, 100, path + '.aggression', errors),
        creativity: asInteger(traits.creativity, 0, 100, path + '.creativity', errors),
        discipline: asInteger(traits.discipline, 0, 100, path + '.discipline', errors),
      };
    }
    if (errors.length) return { ok: false, errors };
    if (sides[0] || sides[1]) result.commanders = { version: 1, sides };
  }

  if (input.historicalNote !== undefined && !isPlainObject(input.historicalNote)) {
    return { ok: false, errors: ['Invalid historical note'] };
  }
  if (isPlainObject(input.historicalNote)) {
    const hn = input.historicalNote;
    const keys = new Set(['facts', 'disputed', 'reconstruction', 'abstractions']);
    checkAllowedKeys(hn, keys, 'historicalNote', errors);
    for (const key of keys) {
      const list = hn[key];
      if (
        !Array.isArray(list) ||
        list.length > 12 ||
        list.some((item) => typeof item !== 'string' || item.length > 1024)
      ) {
        errors.push('Invalid historical note ' + key);
      }
    }
    if (errors.length) return { ok: false, errors };
    const strArr = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 12) : [];
    result.historicalNote = {
      facts: strArr(hn.facts),
      disputed: strArr(hn.disputed),
      reconstruction: strArr(hn.reconstruction),
      abstractions: strArr(hn.abstractions),
    };
  }

  // Migration can add defaults. Ensure every accepted editor state can be reimported.
  if (new TextEncoder().encode(JSON.stringify(result)).length > MAX_JSON_BYTES)
    return { ok: false, errors: ['Scenario exceeds 256 KiB after applying defaults'] };
  return { ok: true, value: result, errors: [] };
}

export function parseScenarioJson(rawText: string): ValidationResult<ScenarioV1> {
  if (rawText.length > MAX_JSON_BYTES || new TextEncoder().encode(rawText).length > MAX_JSON_BYTES) {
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
  const pretty = JSON.stringify(scenario, null, 2);
  if (new TextEncoder().encode(pretty).length <= MAX_JSON_BYTES) return pretty;
  return JSON.stringify(scenario);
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
