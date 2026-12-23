import {
  FIELD_RULES,
  profileBoards,
  profileGame,
  canAccumulate,
  controlTarget,
  createMission,
  getPresetById,
  isMissionId,
  missionCards,
  missionVariant,
  MISSION_NAMES,
  RULES_REVISION,
  SCENARIO_PRESETS,
  validateScenario,
  type ArmyId,
  type FormationPlacement,
  type Mission,
  type ScenarioV1,
  type UnitTypeId,
} from '@battlelab/scenario-schema';
import { blockAt, districtBlocks } from '@battlelab/terrain';
import { archerTrial, fieldRelease } from './storageKey.js';
import { extraGame, extraGames } from './extraGames.js';

/** The short menu is deliberately independent of registry size. Every item
 * in the archive and every quick pick resolves through the same loader. */
export const supplyPreview = fieldRelease && !archerTrial && import.meta.env?.VITE_COMMAND_DESK === '1';
export const firstBoard = supplyPreview ? 'v4_convoy_live_150' : fieldRelease ? 'v4_wooded_valley' : 'v3_contested_ridge';
export const quickPicks = supplyPreview
  ? (['v4_convoy_live_150','v4_convoy_live_1500','v4_supply_lines','v4_paired_ridge','v4_wooded_valley'] as const)
  : fieldRelease
  ? (['v4_wooded_valley', 'v4_open_steppe', 'v3_contested_ridge', 'v3_mixed_crossing', 'v3_district'] as const)
  : ['v3_contested_ridge', 'v3_bellstone', 'v3_grand', 'v3_ridge', 'v3_district'] as const;
export const catalog = [
  ...profileBoards.map(c=>({...c,section:'BattleLab'})),
  ...missionCards.map((c) => ({ id: 'v3_' + c.id, name: c.name, section: 'BattleLab', detail: c.era })),
  ...[...extraGames.values()].map((c) => ({
    id: c.id,
    name: c.name,
    section: 'Collection',
    detail:
      MISSION_NAMES[c.mission.kind as Mission['kind']] +
      ' · ' +
      c.formations.reduce((n, f) => n + f.count, 0).toLocaleString('en-US'),
  })),
  ...SCENARIO_PRESETS.map((c) => ({
    id: c.id,
    name: c.name,
    section: 'Classic',
    detail: c.era + ' · ' + c.formations.reduce((n, f) => n + f.count, 0).toLocaleString('en-US'),
  })),
];
/** A fresh menu choice uses the same defaults as Go. Direct links, imports
 * and recovery read the exact authored setup through their own decoders. */
export function loadGame(id: string) {
  const authored = profileGame(id);
  if (authored) {
    // Fresh menu games use this release. Old links, replay files and recovered
    // games have their own decoders and retain the rules they were made with.
    if (fieldRelease) authored.mission!.commandRules = FIELD_RULES;
    return authored;
  }
  const key = id.slice(3);
  const game =
    id.startsWith('v3_') && isMissionId(key)
      ? createMission(key, key === 'bellstone' ? { townRiders: 250 } : { matched: true })
      : (extraGame(id, 'matched') ?? getPresetById(id) ?? undefined);
  if (game?.mission && game.mission.revision === RULES_REVISION) {
    game.mission.engine = 'command-v1';
    prepareContest(game.mission);
    game.mission.generals ??= ['fair', 'fair'];
    prepareStartingSpace(game);
  }
  return game;
}

/** Only fresh, symmetric control games opt into points. JSON, checkpoints,
 * authored stress runs and old reference links keep their chosen clocks. */
export function prepareContest(m: Mission) {
  if (m.convoyMission || m.supply || m.engine !== 'command-v1' || !canAccumulate(m.kind) || m.orders.length) return;
  m.scoring = 'cumulative';
  m.sustain = controlTarget(m.kind, m.seconds);
}

/** Only new starts and explicitly tagged menu links use this layout. Do
 * not move edited formations, historical imports or saved checkpoints.
 * Seeded position variation needs slack in the three close-packed shapes.
 * For a district anchor inside a building, use the adjoining cross street. */
export function prepareStartingSpace(game: ScenarioV1) {
  const blocks = game.mission?.district ? districtBlocks(game.mission.expanded, game.mission.streets) : [];
  for (const f of game.formations) {
    if (f.shape === 'shieldwall' || f.shape === 'phalanx' || f.shape === 'square')
      f.spacing = Math.max(f.spacing ?? 1, 1.15);
    const block = blockAt(blocks, f.x, f.z, 0);
    if (block) {
      const side = Math.sign(f.z - block.z) || Math.sign(-block.z);
      f.z = block.z + side * block.halfZ * 2;
    }
  }
}

/** Explicit opt-in for older setups and comparison fixtures. Never invoked
 * by import, checkpoint recovery, or shared links. Keep timed orders intact. */
export function currentRulesCopy(source: ScenarioV1) {
  const game = missionVariant(source);
  const m = game.mission!;
  game.name = game.name.slice(0, 100) + ' · Rules 3.' + RULES_REVISION;
  m.engine = 'command-v1';
  m.revision = RULES_REVISION;
  m.generals ??= ['fair', 'fair'];
  const result = validateScenario(game);
  if (!result.ok || !result.value) throw new Error(result.errors.join(' '));
  return result.value;
}

export const boards = [
  { id: 'v3_bellstone', name: 'Bellstone', detail: 'Town streets', scenario: 'Bellstone Watch' },
  { id: 'neon_salt_plain_standard', name: 'Salt Plain', detail: 'Open ground', scenario: 'Salt Plain' },
  {
    id: 'neon_stonebridge_fair_bridge',
    name: 'Stonebridge',
    detail: 'River crossing',
    scenario: 'Stonebridge Fair',
  },
  {
    id: 'neon_long_orchard_wooded',
    name: 'Long Orchard',
    detail: 'Wooded valley',
    scenario: 'The Long Orchard',
  },
  {
    id: 'neon_windmill_ridge_hill',
    name: 'Windmill Ridge',
    detail: 'Rolling hills',
    scenario: 'Windmill Ridge',
  },
  { id: 'neon_old_courthouse_open', name: 'Old Courthouse', detail: 'Open gate', scenario: 'Old Courthouse' },
  { id: 'v3_grand', name: 'Hilltop Fortress', detail: 'Enclosed keep · 10k', scenario: 'Grand Siege' },
  { id: 'v3_district', name: 'Market District', detail: 'City blocks', scenario: 'Four squares' },
  { id: 'v3_ridge', name: 'The Ridge', detail: 'High ground · 5k', scenario: 'The Ridge' },
  ...profileBoards,
] as const;
export type Board = (typeof boards)[number];
export type GameMode = 'authored' | Mission['kind'];

interface Roster {
  name: string;
  faction: string;
  units: [UnitTypeId, UnitTypeId, UnitTypeId, UnitTypeId];
  count: number;
}
export const rosters: Record<string, Roster> = {
  marines: {
    name: 'Marine platoon',
    faction: 'cobalt_club',
    count: 40,
    units: [
      'modern_light_infantry',
      'modern_light_infantry',
      'modern_light_infantry',
      'modern_light_infantry',
    ],
  },
  riders: {
    name: 'Mongol riders',
    faction: 'steppe_nomads',
    count: 100,
    units: ['cavalry', 'cavalry', 'cavalry', 'cavalry'],
  },
  guard: {
    name: 'Medieval guard',
    faction: 'high_medieval',
    count: 40,
    units: ['archers', 'heavy_infantry', 'heavy_infantry', 'archers'],
  },
  roman: {
    name: 'Roman cohorts',
    faction: 'roman_republic',
    count: 40,
    units: ['light_infantry', 'sword_cohort', 'sword_cohort', 'light_infantry'],
  },
  han: {
    name: 'Han companies',
    faction: 'han_dynasty',
    count: 40,
    units: ['han_archers', 'han_infantry', 'han_infantry', 'han_archers'],
  },
  egypt: {
    name: 'New Kingdom',
    faction: 'new_kingdom',
    count: 40,
    units: ['egyptian_infantry', 'egyptian_infantry', 'egyptian_infantry', 'egyptian_infantry'],
  },
};
export type Sides = [string, string];

export function boardTemplate(board: Board) {
  return loadGame(board.id)!;
}
export function sideCount(s: ScenarioV1, side: ArmyId) {
  return s.formations.reduce((n, f) => n + (f.armyId === side ? f.count : 0), 0);
}
export function sideOptions(base: ScenarioV1, side: ArmyId) {
  const values = new Map<string, string>();
  const label = (name: string, n: number) => name + ' · ' + n.toLocaleString('en-US');
  values.set('default', label(base.armies[side].name, sideCount(base, side)));
  if (base.id === 'v3_bellstone' && side === 0) values.set('host', label('Mongol host', 1000));
  for (const [id, roster] of Object.entries(rosters)) {
    const name = label(roster.name, roster.count);
    if (name !== values.get('default')) values.set(id, name);
  }
  return values;
}

function replaceSide(game: ScenarioV1, side: ArmyId, key: string) {
  const roster = rosters[key];
  if (!roster) throw new Error('Unknown roster');
  const army = game.armies[side];
  army.factionId = roster.faction;
  army.name = roster.name;
  const town = game.mission!.district;
  const fort = game.terrain.preset === 'hilltop_fortress';
  // Four small parties fit the same roads and the same courtyard on every
  // listed board. Keep each side's colors and the authored opposing setup.
  const groups = roster.units.map(
    (unitType, i): FormationPlacement => ({
      id: 'custom_' + side + '_' + i,
      name: key === 'marines' ? ['Ash', 'Birch', 'Cedar', 'Elm'][i] + ' squad' : roster.name + ' ' + (i + 1),
      armyId: side,
      unitType,
      count: roster.count / 4,
      x: town ? [-120, -60, 60, 120][i] : (i - 1.5) * (key === 'riders' ? 26 : 18),
      z: (side ? -1 : 1) * (town ? (side ? 60 : 120) : fort ? 74 : 80),
      facing: side ? 0 : Math.PI,
      shape: 'line',
      stance: 'advance',
      drill: key === 'marines' ? 'pairs' : 'flexible',
      duty: i === 3 ? 'reserve' : 'line',
      ...(key === 'riders' ? { rider: i < 2 ? 'outrider' : 'warden' } : {}),
    }),
  );
  game.formations = [...game.formations.filter((f) => f.armyId !== side), ...groups];
}

export function modeOptions(board: Board, game: ScenarioV1) {
  const m = game.mission!;
  const result = new Map<GameMode, string>([
    ['deathmatch', 'None · Last side standing'],
    ['authored', m.convoyMission ? 'Escort the convoy' : board.scenario + ' · ' + MISSION_NAMES[m.kind]],
  ]);
  const convoy = m.convoyMission;
  if (convoy && ![...convoy.wagonGroupIds, ...convoy.rearGuardGroupIds].every(
    id => game.formations.some(f => f.armyId === convoy.escortArmyId && f.id === id && f.z > convoy.corridor.zMax)
  )) result.delete('authored');
  const add = (kind: Mission['kind']) => {
    if (kind !== m.kind || (kind === 'control' && convoy)) result.set(kind, MISSION_NAMES[kind]);
  };
  if (m.district) {
    add('plazas');
    if (game.formations.filter((f) => !f.armyId && f.count >= 3).length >= 3) add('occupation');
  }
  add('control');
  add('hold');
  add('passage');
  if (game.formations.some((f) => !f.armyId && f.platforms)) add('escort');
  if (game.formations.some((f) => !f.armyId && f.duty === 'reserve')) add('reinforce');
  add('withdraw');
  return result;
}
export function setupSides(board: Board, choices: Sides) {
  const game =
    choices[0] === 'host' && board.id === 'v3_bellstone' ? createMission('bellstone') : boardTemplate(board);
  for (const side of [0, 1] as const) {
    const key = choices[side];
    if (key !== 'default' && !(key === 'host' && side === 0 && board.id === 'v3_bellstone'))
      replaceSide(game, side, key);
  }
  if (game.armies[0].name === game.armies[1].name) {
    game.armies[0].name += ' A';
    game.armies[1].name += ' B';
  }
  return game;
}

function matchText(game: ScenarioV1, board: Board, kind: Mission['kind']) {
  return {
    name: board.name + ' · ' + MISSION_NAMES[kind],
    description:
      game.armies.map((a) => a.name).join(' vs ') +
      ' at ' +
      board.name +
      '. ' +
      (kind === 'deathmatch'
        ? 'The last side with active members wins. No time limit.'
        : MISSION_NAMES[kind] + '.'),
  };
}

/** Update generated text only. An author can override either field independently. */
export function changeSetupGoal(game: ScenarioV1, kind: Mission['kind']) {
  const mission = game.mission!;
  const board = boards.find((b) => game.id === 'custom_' + b.id);
  if (board && kind !== mission.kind) {
    const previous = matchText(game, board, mission.kind);
    const current = matchText(game, board, kind);
    if (game.name === previous.name) game.name = current.name;
    if (game.description === previous.description) game.description = current.description;
  }
  if (mission.supply && kind !== mission.kind) {
    delete mission.supply;
    mission.sustain = Math.min(mission.sustain, mission.seconds);
  }
  if (kind !== mission.kind) delete mission.convoyMission;
  mission.kind = kind;
  if (!canAccumulate(kind)) delete mission.scoring;
}

export function newGame(board: Board, choices: Sides, mode: GameMode): ScenarioV1 {
  const game = setupSides(board, choices);
  if (!modeOptions(board, game).has(mode)) throw new Error('This roster cannot play that scenario.');
  const m = game.mission!;
  m.engine = 'command-v1';
  // New games use army command with delayed reports, including the default
  // rosters in optional scenarios. Imports and reference games bypass newGame.
  m.generals ??= ['fair', 'fair'];
  m.revision = RULES_REVISION;
  if (mode !== 'authored' || choices.some((c) => c !== 'default' && c !== 'host')) {
    delete game.historicalNote;
    delete m.requires;
    m.orders = [];
    m.authored = '2026-12-16';
    if (mode !== 'authored') {
      if (m.scoring) {
        delete m.scoring;
        m.sustain = 20;
      }
      if (m.supply) {
        delete m.supply;
        m.sustain = 20;
      }
      delete m.convoyMission;
      m.kind = mode;
      if (mode === 'deathmatch') Object.assign(m, { seconds: 1800, sustain: 1, x: 0, z: 0, radius: 36 });
      else if (mode === 'occupation') Object.assign(m, { seconds: 360, sustain: 60, x: 0, z: 0, radius: 60 });
      else if (mode === 'plazas') Object.assign(m, { seconds: 360, sustain: 30, x: 0, z: 0, radius: 20 });
      else if (m.district) Object.assign(m, { x: 0, z: 0, radius: 32, sustain: 20 });
      prepareContest(m);
    }
    game.id = 'custom_' + board.id;
    game.era = 'Custom matchup';
    Object.assign(game, matchText(game, board, m.kind));
  }
  if(!m.commandRules || mode!=='authored' || choices.some(c=>c!=='default')) prepareStartingSpace(game);
  const checked = validateScenario(game);
  if (!checked.ok || !checked.value) throw Error(checked.errors.join(' '));
  return checked.value;
}
