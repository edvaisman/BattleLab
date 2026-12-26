export type UnitTypeId =
  | 'light_infantry'
  | 'heavy_infantry'
  | 'spear_phalanx'
  | 'sword_cohort'
  | 'archers'
  | 'cavalry'
  | 'siege_onager'
  | 'egyptian_infantry'
  | 'hittite_infantry'
  | 'han_infantry'
  | 'han_archers'
  | 'modern_light_infantry'
  | 'modern_heavy_infantry';

export type UnitRole = 'melee' | 'polearm' | 'ranged' | 'cavalry' | 'siege';

export type FormationShape = 'line' | 'shieldwall' | 'phalanx' | 'wedge' | 'loose' | 'square' | 'column';

export type TacticalStance =
  | 'advance'
  | 'hold'
  | 'charge'
  | 'flank_left'
  | 'flank_right'
  | 'skirmish'
  | 'bombard';

export type TerrainPreset =
  | 'open_plains'
  | 'rolling_hills'
  | 'river_crossing'
  | 'forested_valley'
  | 'hilltop_fortress';

export type BattlefieldSize = 'small' | 'medium' | 'large';

export type EpistemicCategory = 'empirical' | 'historical_interpretation' | 'game_abstraction';

export type ArmyId = 0 | 1;

export interface UnitVisualStyle {
  helmet: 'galea' | 'corinthian' | 'kettle' | 'conical' | 'hood' | 'plumed' | 'crew' | 'visor';
  kit?: ModelKit;
  shield: 'none' | 'buckler' | 'hoplon' | 'scutum' | 'kite';
  weapon: 'gladius' | 'spear' | 'sarissa' | 'bow' | 'lance' | 'axe' | 'onager' | 'pulse';
  hasCape: boolean;
  isMounted: boolean;
  isSiegeEngine: boolean;
  scale: number;
}

export interface UnitDefinition {
  id: UnitTypeId;
  numericId: number;
  name: string;
  shortName: string;
  era: string;
  role: UnitRole;
  description: string;
  maxHp: number;
  speed: number;
  sprintSpeed: number;
  attack: number;
  armor: number;
  armorPierce: number;
  shieldBlock: number;
  meleeRange: number;
  attackCooldown: number;
  mass: number;
  radius: number;
  chargeBonus: number;
  antiCavalryBonus: number;
  projectileRange: number;
  projectileMinRange: number;
  projectileSpeed: number;
  projectileDamage: number;
  projectileSplash: number;
  projectileWallDamage: number;
  ammo: number;
  baseMorale: number;
  discipline: number;
  fatigueRate: number;
  defaultShape: FormationShape;
  defaultStance: TacticalStance;
  visual: UnitVisualStyle;
}

export interface FactionDefinition {
  id: string;
  name: string;
  era: string;
  primaryColor: string;
  secondaryColor: string;
  shieldColor: string;
  defaultUnit?: UnitTypeId;
  bannerSymbol:
    | 'eagle'
    | 'crescent'
    | 'lambda'
    | 'sun'
    | 'cross'
    | 'horse'
    | 'lotus'
    | 'seal'
    | 'bolt'
    | 'chevrons';
  description: string;
}

export interface FormationTemplate {
  id: FormationShape;
  name: string;
  description: string;
  spacingX: number;
  spacingZ: number;
  aspectRatio: number;
  defenseBonus: number;
  speedMultiplier: number;
  antiCavMultiplier: number;
  cohesionBonus: number;
  isWedge?: boolean;
  isHollowSquare?: boolean;
}

export interface ArmyConfig {
  id: ArmyId;
  name: string;
  factionId: string;
  primaryColor: string;
  secondaryColor: string;
}

export const MODEL_NAMES = {
  auto: 'Match unit or faction',
  procedural: 'Built-in shapes',
  rome: 'Roman cohort',
  athens: 'Athenian hoplite',
  carthage: 'Carthaginian infantry',
  medieval: 'Norse infantry',
  egyptian: 'New Kingdom infantry',
  hittite: 'Hittite infantry',
  han: 'Han infantry',
  han_archer: 'Han archer',
  medieval_archer: 'Medieval archer',
  medieval_foot_guard: 'Medieval foot guard',
  modern_light: 'Light arena suit',
  modern_heavy: 'Heavy arena suit',
} as const;
export type ModelId = keyof typeof MODEL_NAMES;
export type ModelKit = Exclude<ModelId, 'auto' | 'procedural'>;

export interface CommanderTraits {
  aggression: number;
  creativity: number;
  discipline: number;
}

// Null keeps the scenario author's original orders on that side.
export interface Commanders {
  version: 1;
  sides: [CommanderTraits | null, CommanderTraits | null];
}

export interface FormationPlacement {
  /** Optional mission rules, independent of the cosmetic model. */
  drill?: Drill;
  /** Optional game equipment variant, independent of drill or visual model. */
  protection?: 'light' | 'reinforced';
  duty?: Duty;
  rider?: Rider;
  platforms?: number;
  pinned?: boolean;
  model?: ModelId;
  tempo?: number;
  spacing?: number;
  id: string;
  name: string;
  armyId: ArmyId;
  unitType: UnitTypeId;
  count: number;
  x: number;
  z: number;
  facing: number;
  shape: FormationShape;
  stance: TacticalStance;
}

export interface TerrainConfig {
  /** Paired ground, cover and command frontage for the explicit V4 trials. */
  layout?: 'rotation-v1';
  preset: TerrainPreset;
  size: BattlefieldSize;
  seed: number;
  hillHeight: number;
  forestDensity: number;
  riverWidth: number;
  fortificationStrength: number;
}

export interface SimulationAssumptions {
  moraleImpact: number;
  fatigueRate: number;
  chargeMultiplier: number;
  flankingBonus: number;
  arrowLethality: number;
  cohesionStrength: number;
  terrainSlopeEffect: number;
  friendlyFire: boolean;
}

export interface AssumptionMetadata {
  key: keyof Omit<SimulationAssumptions, 'friendlyFire'>;
  label: string;
  category: EpistemicCategory;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  explanation: string;
}

export interface HistoricalNote {
  facts: string[];
  disputed: string[];
  reconstruction: string[];
  abstractions: string[];
}

export type Drill = 'close' | 'flexible' | 'patient' | 'bold' | 'pairs' | 'variable' | 'follow';
export type Duty = 'line' | 'wing' | 'reserve' | 'relief';
export type Rider = 'outrider' | 'warden';
export const SUPPLY_ORDERS = ['supply-west','supply-center','supply-east','supply-south','supply-north'] as const;
/** A standing order for the three contested fronts in Supply Lines.
 * It never becomes a player lock itself. See the dated receipt. */
export const REINFORCE_ORDERS = ['reinforce-west','reinforce-center','reinforce-east'] as const;
export type ReinforceOrder = (typeof REINFORCE_ORDERS)[number];
export function isReinforcement(value: unknown): value is ReinforceOrder {
  return REINFORCE_ORDERS.some(o => o === value);
}
export function supportsReinforcement(m: Mission) {
  return m.supply === 'lines-v1' && m.engine === 'command-v1' && m.commandRules === FIELD_RULES &&
    m.scoring === 'cumulative' && !m.convoyMission;
}
export const PLAZA_ORDERS = ['plaza-a', 'plaza-b', 'plaza-c', 'plaza-d'] as const;
/** Replay IDs are immutable. v1 used file-order schedules outside the Ridge,
 * v2 fixed army order, v3 fixed recovery. v4 adds movement review and relief.
 * v5 records the stationary defence experiment. It remains playable by ID.
 * v6 synchronizes rally decisions. v7 adds moving withdrawal, guard discipline,
 * relief handovers, cavalry cycling and flanking to that synchronized field.
 * v8 retains v7 on dry ground and prevents a shield line from backing into water.
 * PROFILE_RULES is the frozen baseline for existing scenarios and links.
 * Names and historical aliases are presentation only. */
export const PROFILE_RULES = 'profiles-v4';
// Separate motion experiment based on v2. Keep the exact rules for its replays.
export const MOTION_RULES = 'profiles-motion-v1';
// Opt-in v4 derivative. During simultaneous recovery both sides see the
// same active groups for the whole rally step. No stationary v5 response.
export const RALLY_FIELD = 'profiles-v6';
export const FIRST_FIELD = 'profiles-v7';
export const FIELD_RULES = 'profiles-v8';
/** Explicit comparison, based on v8. No existing scenario selects it. */
export const ARCHER_HOLD_RULES = 'profiles-archers-v1';
/** Separate replay identities for the two ways to honor a direct push. */
export const ARCHER_REPEAT_RULES = 'profiles-archers-repeat-v1';
export const ARCHER_ONCE_RULES = 'profiles-archers-once-v1';
export function isArcherTrial(value: unknown) {
  return value === ARCHER_HOLD_RULES || value === ARCHER_REPEAT_RULES || value === ARCHER_ONCE_RULES;
}
export function usesFieldTactics(value: unknown) {
  return value === FIRST_FIELD || value === FIELD_RULES || isArcherTrial(value);
}
export type ProfileRules =
  | 'profiles-v1'
  | 'profiles-v2'
  | 'profiles-v3'
  | typeof PROFILE_RULES
  | 'profiles-v5'
  | typeof RALLY_FIELD
  | typeof FIRST_FIELD
  | typeof FIELD_RULES
  | typeof ARCHER_HOLD_RULES
  | typeof ARCHER_REPEAT_RULES
  | typeof ARCHER_ONCE_RULES
  | typeof MOTION_RULES;
export function isProfileRules(value: unknown): value is ProfileRules {
  return value === 'profiles-v1' || revisedProfileField(value);
}
export function revisedProfileField(value: unknown): value is Exclude<ProfileRules, 'profiles-v1'> {
  return value === 'profiles-v2' || value === MOTION_RULES || usesGuardRecovery(value);
}
export function usesGuardRecovery(value: unknown) {
  return value === 'profiles-v3' || usesLocalRelief(value);
}
export function tracksFormationProgress(value: unknown) {
  return value === MOTION_RULES || usesLocalRelief(value);
}
export function usesLocalRelief(value: unknown) {
  return value === 'profiles-v4' || value === RALLY_FIELD || usesLocalDefence(value);
}
export function usesLocalDefence(value: unknown) {
  return value === 'profiles-v5' || usesFieldTactics(value);
}
export function usesArmyOrder(m?: Mission) {
  return !!m?.scoring || revisedProfileField(m?.commandRules);
}

export const PROFILE_MODES = [
  'balanced-v1', 'daring-v1', 'disciplined-v1', 'maneuvering-v1', 'economical-v1',
] as const;
export type ProfileMode = (typeof PROFILE_MODES)[number];
export function isProfile(mode: unknown): mode is ProfileMode {
  return typeof mode === 'string' && PROFILE_MODES.some((p) => mode === p);
}
/** Distinct opt-in policies. Each uses the versioned neutral menu. */
export const NEON_MODES = ['neon-45-v1', 'neon-45-v2', 'neon-113-v2'] as const;
export type NeonMode = (typeof NEON_MODES)[number];
export const neonLabels: Record<NeonMode,string> = {
  'neon-45-v1': 'Neon 45K',
  'neon-45-v2': 'Neon 45K II',
  'neon-113-v2': 'Neon 113K',
};
export function isNeon(mode: unknown): mode is NeonMode {
  return typeof mode === 'string' && NEON_MODES.some((id) => mode === id);
}
/** The first model sets army policy. The second serves every field commander
 * with one private memory per slot. These two assignments are opt-in only. */
export const MIXED_MODES = ['mix-pair-113-v1', 'mix-113-pair-v1'] as const;
export type MixedMode = (typeof MIXED_MODES)[number];
/** Separate identity for the first extended self-play round. The version
 * identifies the two sets of weights, including in saved games. */
export const SELF_PLAY = 'neon-selfplay-v1' as const;
export type NeonTeam = NeonMode | MixedMode | typeof SELF_PLAY;
export const neonTeamLabels: Record<NeonTeam, string> = {
  ...neonLabels,
  [SELF_PLAY]: 'Neon self-play',
  'mix-pair-113-v1': 'Original HQ · 113K field',
  'mix-113-pair-v1': '113K HQ · original field',
};
export function isMixed(mode: unknown): mode is MixedMode {
  return typeof mode === 'string' && MIXED_MODES.some((id) => mode === id);
}
export function isNeonTeam(mode: unknown): mode is NeonTeam {
  return mode === SELF_PLAY || isNeon(mode) || isMixed(mode);
}
export const GENERAL_MODES = [
  'legacy', 'full-board', 'fair', 'neural-v1', 'command-rules', 'neural-v2', ...PROFILE_MODES, ...NEON_MODES, ...MIXED_MODES, SELF_PLAY,
] as const;
export type GeneralMode = (typeof GENERAL_MODES)[number];
/** Player crossing orders are legal only on versioned river missions. */
export const CROSSING_ORDERS = ['cross-west','cross-bridge','cross-east'] as const;
export type CrossingOrder = (typeof CROSSING_ORDERS)[number];
export const CROSSINGS = {
  'cross-west': { id:'west_ford', label:'West ford' },
  'cross-bridge': { id:'central_bridge', label:'Bridge' },
  'cross-east': { id:'east_ford', label:'East ford' },
} as const;
export function isCrossingOrder(order:unknown): order is CrossingOrder {
  return typeof order==='string' && Object.hasOwn(CROSSINGS,order);
}
/** Record a standing instruction on the dated player tape. It never
 * functions as an active formation lock until the signal actually arrives. */
export const COVER_ORDERS = ['after-cover-west','after-cover-bridge','after-cover-east'] as const;
export type CoverOrder = (typeof COVER_ORDERS)[number];
export const COVER_ROUTE = {
  'after-cover-west': 'cross-west',
  'after-cover-bridge': 'cross-bridge',
  'after-cover-east': 'cross-east',
} as const satisfies Record<CoverOrder,CrossingOrder>;
export const AFTER_COVER = {
  'cross-west':'after-cover-west',
  'cross-bridge':'after-cover-bridge',
  'cross-east':'after-cover-east',
} as const satisfies Record<CrossingOrder,CoverOrder>;
export function isCoverOrder(order:unknown): order is CoverOrder {
  return typeof order==='string' && Object.hasOwn(COVER_ROUTE,order);
}
/** A single instruction for the next field review. The selected formation
 * identifies its existing commander. No person or unit is manually locked. */
export const FIELD_REQUESTS = ['ask-near','ask-drive','ask-combine','ask-spread','ask-rotate','ask-continue'] as const;
export type FieldRequest = (typeof FIELD_REQUESTS)[number];
export const fieldRequest = {
  'ask-near': { tactic:'near', label:'Hold the near edge' },
  'ask-drive': { tactic:'drive', label:'Press forward' },
  'ask-combine': { tactic:'combine', label:'Coordinate by equipment' },
  'ask-spread': { tactic:'spread', label:'Widen the line' },
  'ask-rotate': { tactic:'rotate', label:'Arrange relief' },
  'ask-continue': { tactic:'continue', label:'Keep the current orders' },
} as const satisfies Record<FieldRequest,{tactic:string; label:string}>;
export function isFieldRequest(order: unknown): order is FieldRequest {
  return typeof order === 'string' && Object.hasOwn(fieldRequest, order);
}
export function acceptsFieldRequests(m: Mission, side: ArmyId) {
  const mode = m.generals?.[side];
  return m.engine === 'command-v1' && m.commandRules === FIELD_RULES && m.scoring === 'cumulative' &&
    !m.convoyMission && (isProfile(mode) || isNeonTeam(mode) || mode === 'neural-v2' || mode === 'command-rules');
}
/** Ordinary field reassignment waits for twenty seconds from the last
 * assignment. The initial deployment and incoming transfers are exceptions. */
export const FIELD_ASSIGNMENT_TICKS = 400;
/** The command system has one review five seconds after the previous one. */
export function requestReview(deliveredTick: number) {
  return 20 + 100 * Math.ceil((deliveredTick - 20) / 100);
}
export const DIRECTIVES = ['hold', 'join', 'return', 'leave', 'release', ...PLAZA_ORDERS, ...SUPPLY_ORDERS, ...CROSSING_ORDERS, ...COVER_ORDERS, ...FIELD_REQUESTS, ...REINFORCE_ORDERS] as const;
export type Directive = (typeof DIRECTIVES)[number];
export interface RecordedDirective {
  tick: number;
  group: string;
  order: Directive;
}
/** Only the latest delivered instruction for this guard can fire.
 * Never inspect future orders, including future edits in a replay.
 * A normal command on the signal tick takes priority. */
export function coverInstruction(m: Mission, group:string, delivered:number, throughTick:number) {
  if (!m.traffic || !m.convoyMission?.rearGuardGroupIds.includes(group)) return;
  for (let i=Math.min(delivered,m.orders.length)-1; i>=0; --i) {
    const o=m.orders[i];
    if (o.tick>throughTick || o.group!==group) continue;
    if (isCoverOrder(o.order)) return COVER_ROUTE[o.order];
    return;
  }
}
/** Optional rules revision. Absence always means the released V2.1 game. */
export interface Mission {
  version: 3;
  revision?: number;
  authored?: string;
  requires?: import('./capabilities.js').Capability[];
  policy: 1;
  /** Omitted for the original engineering fixture. */
  engine?: 'command-v1';
  /** Opt in both sides to the same version of field execution. */
  commandRules?: ProfileRules;
  /** Optional per-side army general mode (defaults to legacy commander). */
  generals?: [GeneralMode, GeneralMode];
  kind: 'control' | 'hold' | 'passage' | 'plazas' | 'withdraw' | 'escort' | 'reinforce' | 'occupation' | 'deathmatch';
  seconds: number;
  /** Two-sided contests share paired scheduling under either clock.
   * Missing means the original scheduling and continuous lead. */
  scoring?: 'cumulative' | 'continuous';
  /** Five fixed scoring sites and a published change of rates every minute. */
  supply?: 'lines-v1';
  /** Ordered friendly traffic, local sight and safe retreat on physical river crossings. */
  traffic?: 'columns-v1';
  convoyMission?: import('./v4/convoyLive.js').ConvoyLiveMissionConfig;
  sustain: number;
  x: number;
  z: number;
  radius: number;
  stock: number;
  opening: 'contest' | 'single' | 'open' | 'double' | 'sealed' | 'switch';
  district: boolean;
  /** Regular streets remove the original one-sided narrowing. */
  streets?: 'regular';
  /** Optional second connected grid at twice the number of blocks. */
  expanded?: boolean;
  orders: RecordedDirective[];
}

export interface ScenarioV1 {
  mission?: Mission;
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  era: string;
  seed: number;
  terrain: TerrainConfig;
  armies: [ArmyConfig, ArmyConfig];
  formations: FormationPlacement[];
  assumptions: SimulationAssumptions;
  historicalNote?: HistoricalNote;
  commanders?: Commanders;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}
