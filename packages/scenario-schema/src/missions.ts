import { challengeRows } from './ladder.js';
import { CARD_DATE, RULES_REVISION } from './capabilities.js';
import { DEFAULT_ASSUMPTIONS } from './catalog.js';
import { getPresetById } from './presets.js';
import type { ArmyId, Drill, FormationPlacement, Mission, ScenarioV1, UnitTypeId } from './types.js';

export const DRILLS: Record<Drill, string> = {
  close: 'Keep ranks',
  follow: 'Follow a moving banner',
  flexible: 'Adapt',
  patient: 'Wait for support',
  bold: 'Press on',
  pairs: 'Work in pairs',
  variable: 'Line and square',
};
export const MISSION_NAMES: Record<Mission['kind'], string> = {
  hold: 'Defend the banner',
  control: 'Control the circle',
  passage: 'Reach the exit',
  plazas: 'Control the squares',
  occupation: 'Defend the town',
  deathmatch: 'Last side standing',
  escort: 'Escort the cart',
  reinforce: 'Bring in reserves',
  withdraw: 'Leave the field',
};
export const canAccumulate = (kind: Mission['kind']) => kind === 'control' || kind === 'plazas';
export const controlTarget = (kind: Mission['kind'], seconds: number) =>
  Math.min(120, seconds) * (kind === 'plazas' ? 4 : 1);

export function controlRule(m: Pick<Mission, 'kind' | 'sustain' | 'supply' | 'convoyMission'>) {
  if (m.convoyMission) {
    const c = m.convoyMission;
    return 'Get ' + c.requiredClearedGroups + ' supply columns across the river. Keep the rear guard on the near bank for ' +
      c.rearGuardHoldMinTicks / 20 + ' seconds after they cross. Then get a majority of each surviving group past the exit. Raiders win on delay or interception.';
  }
  if (m.supply) return 'Hold your depot and any front to earn 50% more points. Center pays most first, both flanks at 60s, center again at 120s. First to ' + m.sustain + ' wins. At time, the higher score wins.';
  const award = m.kind === 'plazas' ? 'Each square earns its side 1 point per second.' : 'Control the circle to earn 1 point per second.';
  return award + ' First to ' + m.sustain + ' wins. At time, the higher score wins.';
}

export function missionDefaults(s: ScenarioV1): Mission {
  const fort = s.terrain.preset === 'hilltop_fortress';
  const large = s.terrain.size === 'large';
  return {
    version: 3,
    revision: RULES_REVISION,
    authored: CARD_DATE,
    policy: 1,
    kind: fort ? 'hold' : 'control',
    seconds: fort ? 480 : 300,
    sustain: 20,
    x: 0,
    z: fort ? (large ? -92 : -56) : 0,
    radius: fort ? (large ? 66 : 30) : large ? 70 : 40,
    stock: 100,
    opening: 'contest',
    district: false,
    orders: [],
  };
}
export function missionVariant(source: ScenarioV1): ScenarioV1 {
  const s = structuredClone(source);
  s.mission ??= missionDefaults(s);
  return s;
}

export const missionCards = [
  {
    id: 'court',
    name: 'The courtyard',
    era: 'Mixed · 48 people',
    text: 'Follow four small groups per side. The visitors need to open the gate, enter and hold the gold circle.',
  },
  {
    id: 'grand',
    name: 'Grand Siege',
    era: 'Fortress · 10,000',
    text: 'The original Grand Siege armies play for the courtyard. Watch the gate, the queues and the continuous capture clock.',
  },
  {
    id: 'ridge',
    name: 'The ridge',
    era: '11th century · 5,000',
    text: 'A compact line meets foot groups and mounted wardens. Compare recovery on the slope.',
  },
  {
    id: 'crossroads',
    name: 'Republic and league',
    era: '2nd century BCE · 4,000',
    text: 'Two different formation traditions contest the central marker. Compare their spacing and response to a split.',
  },
  {
    id: 'junction',
    name: 'The junction',
    era: 'Early 1800s · 8,000',
    text: 'Lines, squares, relay teams and riders share the approaches to a junction. The crewed relay is an abstract game piece.',
  },
  {
    id: 'gate',
    name: 'Two approaches',
    era: 'Fortress · 4,500',
    text: 'One entrance starts open. Pressure on the gate strip can open a second route for later groups.',
  },
  {
    id: 'district',
    name: 'Market district',
    era: 'Fictional · 2,000',
    text: 'Teams and 60 transports navigate a connected street grid. Crews are included in the headcount.',
  },
  {
    id: 'relay',
    name: 'Forty at the banner',
    era: 'Cross-era · 290',
    text: 'A fixed 40-person arena team faces 250 riders. The objective is a timed hold and both sides have finite tokens.',
  },
  {
    id: 'bellstone',
    name: 'Bellstone Watch',
    era: 'Town defence · 1,040',
    text: 'Four Marine squads defend the streets against Mongol riders. The riders must occupy three wards at once and keep the defenders out.',
  },
] as const;
export type MissionId = (typeof missionCards)[number]['id'];
export const isMissionId = (key: unknown): key is MissionId => missionCards.some((c) => c.id === key);
export const townSizes = [100, 250, 1000] as const;
export const ladderSizes = [100, 250, 500, 1000, 2000, 4000, 8000] as const;
export type Opponent = 'mounted' | 'classical' | 'medieval' | 'line' | 'modern' | 'peer';
export interface MissionOptions {
  /** Symmetric rosters for the field contest. Keep the original stress fixture available. */
  matched?: boolean;
  large?: boolean;
  bridge?: boolean;
  outriders?: boolean;
  district?: 'village' | 'expanded';
  opponents?: number;
  townRiders?: number;
  opponent?: Opponent;
}

function setup(id: MissionId): ScenarioV1 & { mission: Mission } {
  const card = missionCards.find((c) => c.id === id)!;
  const fort = id === 'gate' || id === 'court';
  const s: ScenarioV1 = {
    id: 'v3_' + id,
    schemaVersion: 1,
    name: card.name,
    era: card.era,
    description: card.text,
    seed: 1000001,
    armies: [
      {
        id: 0,
        name: 'Vermilion',
        factionId: 'roman_republic',
        primaryColor: '#c44634',
        secondaryColor: '#ffe2a8',
      },
      {
        id: 1,
        name: 'Indigo',
        factionId: 'classical_greece',
        primaryColor: '#2754a2',
        secondaryColor: '#c2e8fd',
      },
    ],
    terrain: {
      preset: fort ? 'hilltop_fortress' : id === 'ridge' ? 'rolling_hills' : 'open_plains',
      size: id === 'court' ? 'small' : 'large',
      seed: 10000,
      hillHeight: id === 'ridge' ? 0.65 : fort ? 0.43 : 0,
      forestDensity: 0,
      riverWidth: 0,
      fortificationStrength: fort ? 1 : 0,
    },
    assumptions: { ...DEFAULT_ASSUMPTIONS },
    formations: [],
    historicalNote: {
      facts: [],
      disputed: ['The response to unfamiliar groups is uncertain.'],
      reconstruction: ['The roster, spacing and starting positions are synthetic.'],
      abstractions: [
        'The uniforms illustrate roles. Tags, energy, recovery, vehicles and the objective clock are fictional game rules.',
      ],
    },
  };
  return { ...s, mission: missionDefaults(s) };
}

export function createMission(id: MissionId, options: MissionOptions = {}): ScenarioV1 {
  if (id === 'grand') {
    const original = missionVariant(getPresetById('siege_10k')!);
    original.id = 'v3_grand';
    original.name = 'Grand Siege · Courtyard';
    original.description = missionCards.find((c) => c.id === id)!.text;
    original.mission!.seconds = 720;
    return original;
  }
  const s = setup(id),
    m = s.mission,
    large = !!options.large;
  const side = (a: ArmyId, name: string, faction: string) =>
    Object.assign(s.armies[a], { name, factionId: faction });
  const counts = [0, 0];
  function add(
    a: ArmyId,
    type: UnitTypeId,
    count: number,
    x: number,
    z: number,
    extra: Partial<FormationPlacement> = {},
  ) {
    const n = ++counts[a];
    const f: FormationPlacement = {
      id: 'side' + a + '_' + n,
      name: s.armies[a].name + ' ' + n,
      armyId: a,
      unitType: type,
      count,
      x,
      z,
      facing: a === 0 ? Math.PI : 0,
      shape: 'line',
      stance: 'advance',
      duty: 'line',
      ...extra,
    };
    s.formations.push(f);
    return f;
  }
  const spread = (index: number, n: number, pitch: number) => (index - (n - 1) / 2) * pitch;
  if (id === 'bellstone') {
    const riders = options.townRiders ?? 1000;
    if (!townSizes.some((n) => n === riders)) throw new RangeError('Unknown town roster');
    if (riders !== 1000) {
      s.name += ' · ' + riders + ' riders';
    }
    side(0, 'Mongol riders', 'steppe_nomads');
    side(1, 'Marine platoon', 'cobalt_club');
    Object.assign(m, {
      kind: 'occupation',
      engine: 'command-v1',
      district: true,
      seconds: 360,
      sustain: 60,
      x: 0,
      z: 0,
      radius: 60,
      authored: '2026-12-16',
    });
    for (const [i, name] of ['Ash', 'Birch', 'Cedar', 'Elm'].entries()) {
      add(1, 'modern_light_infantry', 10, i % 2 ? 60 : -60, i < 2 ? -14 : -88, {
        name: name + ' squad',
        drill: 'pairs',
        stance: 'hold',
      });
    }
    // Keep the 70/30 rider mix in independently assignable groups. Two
    // start on the roads. The others move on the commander's orders.
    const approaches = [-60, 60, -120, 120, -180, 180];
    for (let i = 0; i < 10; i++) {
      add(
        0,
        'cavalry',
        riders / 10,
        approaches[i % approaches.length],
        166 + Math.floor(i / approaches.length) * 38,
        {
          name: 'Riders ' + (i + 1),
          shape: i < 7 ? 'line' : 'column',
          rider: i < 7 ? 'outrider' : 'warden',
          duty: i < 2 ? 'line' : 'reserve',
        },
      );
    }
    s.historicalNote = {
      facts: [],
      disputed: [],
      reconstruction: ['A fictional town and two teams from different eras.'],
      abstractions: ['Squad sizes, movement, scoring and finite marker effects are game rules.'],
    };
  } else if (id === 'court') {
    side(0, 'Visitors', 'roman_republic');
    side(1, 'Keepers', 'high_medieval');
    Object.assign(m, { seconds: 180, sustain: 12, radius: 23 });
    for (const a of [0, 1] as const) {
      const z = a === 0 ? 39 : -56;
      add(a, 'sword_cohort', 6, 0, z, { shape: 'shieldwall', drill: 'close', name: 'Banner guard' });
      add(a, 'cavalry', 6, -17, z, { rider: 'outrider', duty: 'wing', name: 'Outriders' });
      add(a, 'cavalry', 6, 17, z, { rider: 'warden', duty: 'wing', name: 'Wardens' });
      add(a, 'han_archers', 6, 0, z + (a === 0 ? 18 : -17), { duty: 'reserve', name: 'Relay reserve' });
    }
  } else if (id === 'crossroads') {
    Object.assign(m, { radius: 52, sustain: 50 });
    side(0, 'Republic', 'roman_republic');
    side(1, 'League', 'classical_greece');
    s.historicalNote!.facts.push(
      'Polybius, Histories 18.28–32, contrasts two ancient formation systems and their dependence on terrain.',
    );
    for (const a of [0, 1] as const)
      for (let i = 0; i < (large ? 20 : 10); i++) {
        const lane = i % 8;
        add(
          a,
          a === 0 ? 'sword_cohort' : 'spear_phalanx',
          200,
          spread(lane, 8, 51),
          (a === 0 ? 1 : -1) * (90 + Math.floor(i / 8) * 50),
          {
            shape: a === 0 ? 'line' : 'phalanx',
            drill: a === 0 ? 'flexible' : 'close',
            duty: i >= (large ? 16 : 8) ? 'reserve' : lane === 0 || lane === 7 ? 'wing' : 'line',
          },
        );
      }
  } else if (id === 'ridge') {
    // The hill guard already occupies the crest at deployment. A symmetric
    // control timer would award the crest before the visitors can arrive.
    Object.assign(m, { kind: 'hold', z: -62, radius: 78, sustain: 42 });
    if (options.outriders) {
      s.name += ' · Outriders';
      s.description =
        'Compare the same number of visitors with two groups of foot runners replaced by mounted couriers who circle and withdraw.';
    }
    side(0, 'Ridge visitors', 'high_medieval');
    side(1, 'Hill guard', 'early_norse');
    s.historicalNote!.facts.push(
      'English Heritage describes a formed line on high ground at Hastings in 1066.',
    );
    for (let row = 0; row < (large ? 2 : 1); row++) {
      for (let i = 0; i < 6; i++) {
        const x = spread(i, 6, 77),
          z = row * 165;
        add(0, 'heavy_infantry', 200, x, 88 + z, { shape: 'line', duty: i === 5 ? 'reserve' : 'line' });
        if (options.outriders && (i === 1 || i === 4))
          add(0, 'cavalry', 200, x, 127 + z, { duty: 'wing', rider: 'outrider' });
        else add(0, 'archers', 200, x, 127 + z, { duty: i === 0 ? 'relief' : 'line' });
        add(0, 'cavalry', 100, x, 166 + z, { rider: 'warden', shape: 'column', duty: 'wing' });
      }
      for (let i = 0; i < 10; i++)
        add(1, 'heavy_infantry', 200, spread(i % 8, 8, 56), -42 - 55 * Math.floor(i / 8) - 110 * row, {
          shape: 'shieldwall',
          drill: 'close',
          duty: i >= 8 ? 'reserve' : 'line',
          stance: i < 8 ? 'hold' : 'advance',
        });
    }
  } else if (id === 'junction') {
    m.radius = 80;
    for (const a of [0, 1] as const) {
      const sign = a === 0 ? 1 : -1;
      for (let i = 0; i < 16; i++) {
        const x = spread(i % 8, 8, 67);
        add(a, i % 4 === 0 ? 'archers' : 'sword_cohort', 210, x, sign * (94 + Math.floor(i / 8) * 48), {
          shape: i % 5 === 0 ? 'square' : 'line',
          ...(i % 4 ? { drill: 'variable' as const } : {}),
          duty: i >= 14 ? 'reserve' : 'line',
        });
      }
      for (let i = 0; i < 6; i++)
        add(a, 'cavalry', 100, spread(i, 6, 73), sign * 204, {
          rider: 'warden',
          duty: 'wing',
          shape: 'column',
        });
      for (let i = 0; i < 2; i++)
        add(a, 'han_archers', 20, spread(i, 2, 64), sign * 247, {
          platforms: 5,
          duty: 'relief',
          name: 'Signal crews ' + (i + 1),
        });
    }
  } else if (id === 'gate') {
    side(0, 'Visitors', 'high_medieval');
    side(1, 'Keepers', 'early_norse');
    m.opening = 'open';
    if (options.bridge) {
      s.name = 'Three crossings';
      s.description =
        'Foot groups, riders and small carts can use the central bridge or the two shallow fords. Deep water blocks every group. Reach the banner on the far bank.';
      Object.assign(s.terrain, {
        preset: 'river_crossing',
        hillHeight: 0,
        riverWidth: 0.5,
        fortificationStrength: 0,
      });
      Object.assign(m, { opening: 'contest', z: -112 });
    }
    for (let i = 0; i < (large ? 24 : 12); i++) {
      const lane = i % 6,
        x = spread(lane, 6, 62);
      const rider = options.bridge && lane === 1;
      const carts = options.bridge && lane === 3;
      add(
        0,
        rider ? 'cavalry' : i % 3 === 1 ? 'archers' : 'sword_cohort',
        250,
        x,
        68 + 50 * Math.floor(i / 6),
        {
          ...(rider ? { rider: 'warden' as const } : carts ? { platforms: 4 } : {}),
          duty: i % 6 === 5 ? 'reserve' : i % 6 === 0 ? 'relief' : 'line',
        },
      );
      add(1, 'heavy_infantry', 125, x, -75 - 41 * Math.floor(i / 6), {
        shape: 'shieldwall',
        drill: 'close',
        duty: i % 6 === 4 ? 'reserve' : 'line',
      });
    }
  } else if (id === 'district') {
    side(0, 'Lumen', 'lumen_club');
    side(1, 'Cobalt', 'cobalt_club');
    Object.assign(m, { district: true, radius: 47, seconds: 420 });
    const village = options.district === 'village',
      expanded = options.district === 'expanded';
    if (expanded) m.expanded = true;
    if (!village) {
      Object.assign(m, { kind: 'plazas', radius: 20 });
      if (options.matched) m.streets = 'regular';
    }
    const scale = large || expanded ? 2 : 1;
    const lanes = expanded ? 9 : 7;
    if (village) {
      s.name = 'Village relay';
      s.description = 'A local 48 versus 64 exercise with three crewed game pieces.';
      m.radius = 29;
    } else if (scale === 2) {
      s.name += expanded ? ' · Wider streetscape' : ' · More traffic';
      s.description =
        'Eighty groups and 120 crewed transports share ' +
        (expanded ? '48' : '24') +
        ' blocks. All crews and passengers count in the roster.';
    }
    for (const a of [0, 1] as const) {
      const n = village ? (a === 0 ? 3 : 4) : (options.matched ? 20 : a === 0 ? 24 : 16) * scale;
      for (let i = 0; i < n; i++)
        add(
          a,
          i % 3 === 0 ? 'modern_heavy_infantry' : 'modern_light_infantry',
          village ? 16 : 50,
          [0, -60, 60, -120, 120, -180, 180, -240, 240][i % lanes],
          (a === 0 ? 1 : -1) * ((expanded ? 204 : 144) + 29 * Math.floor(i / lanes)),
          {
            shape: 'column',
            drill: 'pairs',
            ...(village ? (i < 1 + a ? { platforms: 1 } : {}) : { platforms: i % 2 === 0 ? 2 : 1 }),
            duty:
              i === n - 1
                ? 'reserve'
                : !village && i >= n - Math.ceil(n * 0.2)
                  ? i % 2
                    ? 'reserve'
                    : 'relief'
                  : i % lanes >= lanes - 2
                    ? 'wing'
                    : 'line',
          },
        );
    }
  } else {
    side(0, 'Challengers', 'steppe_nomads');
    side(1, 'Forty', 'cobalt_club');
    Object.assign(m, { kind: 'hold', seconds: 1200, radius: 35, z: -80, sustain: 30 });
    const peer = options.opponent === 'peer',
      n = peer ? 40 : (options.opponents ?? 250);
    if (!peer && !ladderSizes.some((v) => v === n)) throw new RangeError('Unsupported ladder count');
    for (let i = 0; i < 4; i++)
      add(1, 'modern_light_infantry', 10, spread(i, 4, 13), -80, { drill: 'pairs', stance: 'hold' });
    if (peer) {
      for (let i = 0; i < 4; i++)
        add(0, 'modern_light_infantry', 10, spread(i, 4, 13), 80, { drill: 'pairs' });
    } else {
      const style = options.opponent && options.opponent !== 'peer' ? options.opponent : 'mounted';
      const rows = challengeRows(style, n);
      const titles = {
        classical: 'League blocks',
        mounted: 'Mounted clubs',
        medieval: 'Ridge groups',
        line: 'Junction groups',
        modern: 'District teams',
      };
      const factions = {
        classical: 'classical_greece',
        mounted: 'steppe_nomads',
        medieval: 'high_medieval',
        line: 'roman_republic',
        modern: 'cobalt_club',
      };
      side(0, titles[style], factions[style]);
      for (const [i, entry] of rows.entries()) {
        const { unitType, count, ...extra } = entry;
        const column = [0, -1, 1, -2, 2, -3, 3, 4][i % 8];
        add(0, unitType, count, column * 68, 20 + 45 * Math.floor(i / 8), extra);
      }
      s.historicalNote!.reconstruction.push(
        'Challengers use a stated mix of game roles. Counts over 1,000 append rows of eight groups to the same board.',
      );
    }
    s.name = 'Forty at the banner · ' + n;
    s.description =
      'A fixed 40-person arena team faces ' +
      n +
      ' challengers. The hold lasts up to 20 simulated minutes with finite markers. ' +
      s.armies[0].name +
      ' bring ' +
      s.formations.reduce((count, f) => count + (f.platforms ?? 0), 0) +
      ' staffed carts.';
  }
  s.era =
    s.era.split(' · ')[0] +
    ' · ' +
    s.formations.reduce((sum, f) => sum + f.count, 0).toLocaleString('en-US') +
    ' people';
  return s;
}
