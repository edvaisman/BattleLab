import { createMission, ladderSizes, type ScenarioV1 } from '@battlelab/scenario-schema';
import { checked } from './command-fixture.js';

export const squadNames = ['Ash', 'Birch', 'Cedar', 'Elm'] as const;
export type OpponentCount = (typeof ladderSizes)[number] | 40;
export type Variant = 'square' | 'open' | 'clearing' | 'grove' | 'flexible' | 'arrival' | 'arrival-flexible';
export const referenceCases = [
  [1000, 'square'],
  [1000, 'open'],
  [1000, 'flexible'],
  [250, 'arrival'],
  [250, 'arrival-flexible'],
  [40, 'square'],
  [40, 'open'],
  [40, 'clearing'],
  [40, 'grove'],
] as const;
const starts = [
  [-26, 0],
  [-6, -19],
  [6, -19],
  [26, 0],
] as const;
const columns = [-30, 30, -90, 90, -150, 150, -210, 210] as const;

/** An authored board on the existing street grid. All variants use the
 * original relay roster, game profiles, stock and victory condition. */
export function bellstone(count: OpponentCount = 1000, variant: Variant = 'square'): ScenarioV1 {
  const peer = count === 40;
  const s = createMission('relay', peer ? { opponent: 'peer' } : { opponent: 'mounted', opponents: count });
  const m = s.mission!;
  // This tool reproduces the archived Bellstone comparison and its nine
  // published JSON files. Fresh games use the current revision via newGame.
  m.revision = 11;
  const arrival = variant.startsWith('arrival');
  const woodland = variant === 'grove' || variant === 'clearing';
  if (woodland) {
    // The default terrain seed leaves the square empty even at high density.
    // Choose by geometry alone, then use the same seed in the cleared control.
    s.terrain.seed = 10010;
    s.terrain.forestDensity = variant === 'grove' ? 0.8 : 0;
  }
  const board = {
    square: 'Square',
    open: 'Open field',
    grove: 'Bell grove',
    clearing: 'Clearing',
    flexible: 'Flexible',
    arrival: 'Arrival in pairs',
    'arrival-flexible': 'Flexible arrival',
  }[variant];
  s.id = 'bellstone_' + variant.replace('-', '_') + '_' + count;
  s.name = 'Bellstone Watch · ' + board + ' · ' + (peer ? 'Peer' : count);
  s.era = 'Fictional crossover · ' + (count + 40) + ' people';
  s.armies[0].name = peer ? 'Visiting platoon' : 'Mongol riders';
  if (peer) s.armies[0].factionId = s.armies[1].factionId;
  s.armies[1].name = 'Marine platoon';
  s.description =
    'Four squads of ten ' +
    (arrival ? 'move into' : 'defend') +
    ' the bell square against ' +
    count +
    (peer ? ' visiting peers.' : ' Mongol riders.') +
    ' Visitors need 30 seconds of continuous control. The Marine platoon wins by holding at the 20-minute deadline or securing the square after all visitors leave. A draw is possible.';
  s.historicalNote = {
    facts: [],
    disputed: [],
    reconstruction: ['A fictional town, four ten-person squads and synthetic visiting groups.'],
    abstractions: [
      'The cast uses stock game models. Pulses, mounted markers, supplies and timing are game rules.',
      'The side names imply no historical encounter, equipment accuracy or real-world prediction.',
    ],
  };
  Object.assign(m, {
    engine: 'command-v1',
    authored: '2026-12-16',
    x: 0,
    z: 0,
    district: !woodland && variant !== 'open',
  });

  let home = 0,
    away = 0;
  for (const f of s.formations) {
    if (f.armyId === 1) {
      const [x, z] = starts[home];
      Object.assign(f, {
        x,
        z: z - (arrival ? 60 : 0),
        name: squadNames[home++] + ' squad',
      });
      if (variant.endsWith('flexible')) f.drill = 'flexible';
      continue;
    }
    // The 24 blocks end at z=105. Place the incoming groups well clear of
    // the town, keeping earlier rows fixed when another thousand join.
    // Long outer columns alternate between two files on each side.
    const row = Math.floor(away / columns.length);
    const x = columns[away % columns.length];
    f.x = Math.abs(x) === 210 && row % 2 ? x + Math.sign(x) * 60 : x;
    f.z = 140 + 29 * row;
    f.name = peer ? 'Visitor ' + (away + 1) : 'Riders ' + (away + 1);
    away++;
  }
  return checked(s);
}
