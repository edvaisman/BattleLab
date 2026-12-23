import {
  createMission,
  setConvoyOpening,
  originalTown,
  getPresetById,
  missionVariant,
  COMMAND_STYLES,
  GENERAL_MODES,
  FIELD_RULES,
  isNeonTeam,
  isProfile,
  isProfileRules,
  PROFILE_RULES,
  profileGame,
  profileBoards,
  RULES_REVISION,
  type GeneralMode,
  commanderName,
  compatibleRevision,
  comparisonId,
  createComparison,
  isMissionId,
  ladderSizes,
  townSizes,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  MAX_JSON_BYTES,
  type ScenarioV1,
  type MissionOptions,
  type Opponent,
  type MissionId,
} from '@battlelab/scenario-schema';

import { comparisonFor, extraGame } from './extraGames.js';
import { prepareContest, prepareStartingSpace } from './battleSetup.js';

export const opponents = {
  mounted: 'Riders',
  classical: 'Classical',
  medieval: 'Medieval',
  line: 'Junction groups',
  modern: 'District teams',
  peer: 'Peer group of 40',
} satisfies Record<Opponent, string>;

export function presetOptions(s: ScenarioV1): MissionOptions {
  const count = s.formations.reduce((n, f) => n + f.count, 0);
  if (s.id === 'v3_bellstone')
    return { townRiders: s.formations.reduce((n, f) => n + (f.armyId === 0 ? f.count : 0), 0) };
  if (s.id === 'v3_district')
    return {
      large: count === 4000,
      district: count === 112 ? 'village' : s.mission?.expanded ? 'expanded' : undefined,
    };
  if (s.id !== 'v3_relay')
    return {
      large: count > ({ v3_crossroads: 4000, v3_gate: 4500, v3_ridge: 5000 } as Record<string, number>)[s.id],
      bridge: s.id === 'v3_gate' && s.terrain.preset === 'river_crossing',
      outriders: s.id === 'v3_ridge' && s.formations.some((f) => f.rider === 'outrider'),
    };
  const others = s.formations.filter((f) => !f.armyId);
  const size = others.reduce((n, f) => n + f.count, 0);
  const opponent =
    size === 40
      ? 'peer'
      : ((
          {
            cavalry: 'mounted',
            spear_phalanx: 'classical',
            heavy_infantry: 'medieval',
            han_archers: 'line',
            modern_light_infantry: 'modern',
          } as Record<string, Opponent>
        )[others[0]?.unitType] ?? 'mounted');
  return { opponent, opponents: ladderSizes.find((n) => n === size) ?? 250 };
}

export function presetId(s: ScenarioV1): MissionId | null {
  const id = comparisonId(s) ? s.id.split('_')[1] : s.id.slice(3);
  return s.mission && s.id.startsWith('v3_') && isMissionId(id) ? id : null;
}

function readPreset(url: URL, defaultMission: boolean): ScenarioV1 | undefined {
  const game = readReference(url, defaultMission);
  if (url.searchParams.has('contest')) {
    if (url.searchParams.get('contest') !== 'points' || !game?.mission)
      throw new Error('Unknown contest rules');
    if (!game.mission.commandRules) prepareContest(game.mission);
    if (!game.mission.scoring) throw new Error('This scenario does not support control points');
  }
  if (url.searchParams.get('layout') === 'spaced') {
    if (game?.mission?.engine !== 'command-v1' || game.mission.revision !== RULES_REVISION)
      throw new Error('This starting layout requires current command rules');
    prepareStartingSpace(game);
  }
  const challenge = url.searchParams.get('crossing');
  if (challenge !== null) {
    if(!game) throw new Error('A convoy challenge needs a mission');
    setConvoyOpening(game,challenge);
  }
  const field = url.searchParams.get('field');
  if (field !== null) {
    if (game?.mission?.engine !== 'command-v1' || !isProfileRules(field)) throw new Error('Unknown field rules');
    game.mission.commandRules = field;
  }
  const modes = url.searchParams.get('generals');
  if (modes === null) return game;
  const parts = modes.split('.');
  const valid = (v: string): v is GeneralMode => GENERAL_MODES.some((mode) => mode === v);
  if (game?.mission?.engine !== 'command-v1' || parts.length !== 2 || !valid(parts[0]) || !valid(parts[1]))
    throw new Error('Expected two general modes for a command game');
  game.mission.generals = [parts[0], parts[1]];
  if (parts.some(isNeonTeam) && (field !== FIELD_RULES || game.mission.commandRules !== FIELD_RULES))
    throw new Error('A Neon link needs its original field rules');
  if (parts.some(isProfile)) game.mission.commandRules ??= PROFILE_RULES;
  return game;
}

function readReference(url: URL, defaultMission: boolean): ScenarioV1 | undefined {
  const q = url.searchParams;
  const id = q.get('mission') ?? (defaultMission ? 'court' : null);
  if (!id || id === 'legacy') return undefined;
  if (profileBoards.some(b=>b.id===id)) {
    const seed=q.has('seed') ? Number(q.get('seed')) : undefined;
    if(seed!==undefined&&(!Number.isSafeInteger(seed)||seed<0||seed>2147483647)) throw new Error('Invalid seed');
    const town = originalTown(id,seed);
    if (q.get('layout') === 'town-v2' && !town) throw Error('Town deployment requires Compact Town');
    if (town && q.get('layout') !== 'town-v2') {
      const original = validateScenario(town);
      if (!original.ok || !original.value) throw Error('Invalid original deployment');
      return original.value;
    }
    return profileGame(id,seed);
  }
  if (!isMissionId(id) && id !== 'siege_10k') {
    const game = extraGame(id, q.get('contest') === 'points' ? 'matched' : 'reference');
    if (!game) throw new Error('Unrecognized mission link');
    return game;
  }
  const opponent = q.get('opponent') ?? 'mounted';
  const n = Number(q.get('size') ?? 250);
  if (!Object.hasOwn(opponents, opponent) || !ladderSizes.some((k) => k === n))
    throw new Error('Unknown ladder variant');
  const custom = q.get('case');
  // The public eight-minute roster converted via Scenario is distinct
  // from the 12-minute courtyard card, even with the same commanders.
  const s =
    id === 'siege_10k'
      ? missionVariant(getPresetById(id)!)
      : custom !== null
        ? createComparison(id, custom)
        : createMission(id, {
            matched: q.get('contest') === 'points',
            large: q.get('large') === '1',
            bridge: q.get('bridge') === '1',
            outriders: q.get('outriders') === '1',
            district:
              q.get('district') === 'expanded'
                ? 'expanded'
                : q.get('district') === 'village'
                  ? 'village'
                  : undefined,
            opponent: opponent as Opponent,
            opponents: n,
            townRiders: q.has('size') ? n : undefined,
          });
  if (q.has('engine')) {
    if (q.get('engine') !== 'command') throw new Error('Unknown mission engine');
    s.mission!.engine = 'command-v1';
  }
  if (q.has('seed')) {
    const seed = Number(q.get('seed'));
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw new Error('Invalid seed');
    s.seed = seed;
  }
  if (url.hash.startsWith('#setup=')) {
    const source = url.hash.slice('#setup='.length);
    if (!compatibleRevision(Number(source)) || String(Number(source)) !== source)
      throw new Error('Unknown setup revision');
    s.mission!.revision = Number(source);
  }
  if (url.hash.startsWith('#styles=')) {
    const parts = url.hash.slice('#styles='.length).split('.');
    const revision = Number(parts[2]);
    if (parts.length !== 3 || !compatibleRevision(revision) || String(revision) !== parts[2])
      throw new Error('Unknown setup revision');
    const traits = (name: string) => {
      if (name === 'Original') return null;
      if (!Object.hasOwn(COMMAND_STYLES, name)) throw new Error('Unknown general style');
      return { ...COMMAND_STYLES[name as keyof typeof COMMAND_STYLES] };
    };
    s.commanders = { version: 1, sides: [traits(parts[0]), traits(parts[1])] };
    s.mission!.revision = revision;
  }
  return s;
}

// A custom game travels in a URL fragment only after an explicit copy action.
// No scenario contents are sent to the static host or an external link service.
const prefix = '#battle=';
const maxLength = 12000;
export async function readLaunch(url: URL, defaultMission = false) {
  if (!url.hash.startsWith(prefix)) return readPreset(url, defaultMission);
  if (url.hash.length > maxLength) throw new Error('Long link. Import the JSON file instead.');
  const bin = atob(url.hash.slice(prefix.length).replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const out = new Uint8Array(MAX_JSON_BYTES);
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if (part.value.length > out.length - size) {
      await reader.cancel();
      throw new Error('Scenario too large');
    }
    out.set(part.value, size);
    size += part.value.length;
  }
  const parsed = parseScenarioJson(new TextDecoder('utf-8', { fatal: true }).decode(out.subarray(0, size)));
  if (!parsed.value?.mission || !parsed.ok) throw new Error('Invalid shared scenario');
  return parsed.value;
}

export function presetLink(base: string, s: ScenarioV1) {
  const root = new URL(base);
  root.search = root.hash = '';
  const extra = extraGame(s.id);
  const modes = s.mission?.generals;
  if (s.mission?.commandRules) root.searchParams.set('field',s.mission.commandRules);
  if (s.mission?.scoring === 'cumulative') root.searchParams.set('contest', 'points');
  // The editor validates before rendering and the menu appends the modes
  // after loading. Compare canonical forms on both paths. Insertion order
  // alone cannot make a reference setup custom.
  const normalized = validateScenario(s);
  if (!normalized.ok || !normalized.value) return null;
  const expected = JSON.stringify(normalized.value);
  const matches = () => {
    // An editor can change the goal while keeping the source ID. Such
    // setups need a full portable link if the source cannot take this rule.
    let reference: ScenarioV1 | undefined;
    try {
      reference = readPreset(root, false);
    } catch {
      return false;
    }
    if (!reference) return false;
    if (JSON.stringify(validateScenario(reference).value) === expected) return true;
    if (reference.mission?.engine !== 'command-v1' || reference.mission.revision !== RULES_REVISION)
      return false;
    prepareStartingSpace(reference);
    if (JSON.stringify(validateScenario(reference).value) !== expected) return false;
    root.searchParams.set('layout', 'spaced');
    return true;
  };
  if (profileBoards.some(b=>b.id===s.id)) {
    root.searchParams.set('mission',s.id);
    root.searchParams.set('seed',String(s.seed));
    if(modes)root.searchParams.set('generals',modes.join('.'));
    if (s.id==='v4_compact_town' || s.id==='v4_compact_town_assault') {
      root.searchParams.set('layout','town-v2');
      if(matches())return root.href;
      root.searchParams.delete('layout');
    }
    if(s.mission?.convoyMission && s.mission.orders.length){
      // A compact link is safe only if it reproduces the entire order tape.
      const candidates = s.id==='v4_convoy_live_1500' ? ['guard-hq','guard-east','guard-west','signal-east','signal-west','signal-bridge'] : ['bridge','east'];
      for(const opening of candidates){
        root.searchParams.set('crossing',opening);
        if(matches())return root.href;
      }
      return null;
    }
    return matches() ? root.href : null;
  }
  if (extra) {
    root.searchParams.set('mission', s.id);
    if (modes) root.searchParams.set('generals', modes.join('.'));
    return matches() ? root.href : null;
  }
  const id = s.mission && s.id === 'siege_10k' ? 'siege_10k' : presetId(s);
  if (!id) return null;
  root.searchParams.set('mission', id);
  if (s.mission?.engine) root.searchParams.set('engine', 'command');
  if (modes) root.searchParams.set('generals', modes.join('.'));
  const custom = comparisonId(s);
  if (custom) root.searchParams.set('case', custom);
  const { large, opponent, opponents, district, bridge, outriders, townRiders } = custom
    ? ({} as MissionOptions)
    : presetOptions(s);
  if (bridge) root.searchParams.set('bridge', '1');
  if (outriders) root.searchParams.set('outriders', '1');
  if (district) root.searchParams.set('district', district);
  if (large) root.searchParams.set('large', '1');
  if (id === 'bellstone') {
    if (!townRiders || !townSizes.some((n) => n === townRiders)) return null;
    if (townRiders !== 1000) root.searchParams.set('size', String(townRiders));
  }
  if (id === 'relay') {
    if (opponent !== 'mounted' && opponent) root.searchParams.set('opponent', opponent);
    if (opponents && opponents !== 250 && opponent !== 'peer')
      root.searchParams.set('size', String(opponents));
  }
  if (s.seed !== 1000001) root.searchParams.set('seed', String(s.seed));
  if (matches()) return root.href;
  // A preset with just two named styles is common. Keep this link short
  // and private to the fragment. Never drop edits, a revision or an order
  // just to use a shorter URL. Compare the exact decoded scenario.
  if (!s.commanders && compatibleRevision(s.mission?.revision)) {
    root.hash = '#setup=' + s.mission.revision;
    if (matches()) return root.href;
  }
  if (s.commanders && compatibleRevision(s.mission?.revision)) {
    const names = s.commanders.sides.map(commanderName);
    if (!names.includes('Custom')) {
      root.hash = '#styles=' + names.join('.') + '.' + s.mission.revision;
      if (matches()) return root.href;
    }
  }
  return null;
}

/** A paired setup changes the comparison variable and keeps the same two
 * controllers. Other edits would make the short reference misleading. */
export function pairedLink(base: string, s: ScenarioV1) {
  const pair = comparisonFor(s.id);
  if (!pair) return;
  const link = presetLink(base, s);
  if (!link) return;
  const target = new URL(link);
  target.searchParams.set('mission', pair.game.id);
  return { href: target.href, label: pair.label };
}

export async function missionLink(base: string, s: ScenarioV1): Promise<string> {
  const short = presetLink(base, s);
  if (short) return short;
  const root = new URL(base);
  root.search = root.hash = '';
  const json = JSON.stringify(JSON.parse(serializeScenario(s)));
  const packed = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  const data = new Uint8Array(await new Response(packed).arrayBuffer());
  if (data.length > 9000) throw new Error('Use a JSON replay for this setup.');
  root.hash =
    prefix +
    btoa(String.fromCharCode(...data))
      .replaceAll('+', '-')
      .replaceAll('/', '_');
  if (root.href.length > maxLength) throw new Error('Use a JSON replay for this setup.');
  return root.href;
}
