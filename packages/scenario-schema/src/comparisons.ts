import { createMission, isMissionId, type MissionId } from './missions.js';
import type { Directive, RecordedDirective, ScenarioV1 } from './types.js';

/** These are ordinary saved games. Neither the rules nor the planner sees the
 * card key. Selecting a comparison resets the roster to the documented size. */
export const comparisons = [
  ['grand', 'commanders', 'Edited generals'],
  ['crossroads', 'drills', 'Swap formation drills'],
  ['crossroads', 'valley', 'Rolling terrain'],
  ['crossroads', 'side', 'One wing offset'],
  ['ridge', 'diagonal', 'Angled approach'],
  ['ridge', 'stay', 'Returning visitors · hold'],
  ['ridge', 'follow', 'Returning visitors · follow'],
  ['junction', 'riders', 'Riders without carts'],
  ['junction', 'carts', 'Carts without riders'],
  ['gate', 'traffic', 'Fortress · return traffic'],
  ['gate', 'river', 'River · return traffic'],
  ['district', 'foot', 'Without vehicles'],
  ['district', 'traffic', '20-minute street test'],
] as const;
export type Comparison = (typeof comparisons)[number][1];
export const hasComparison = (card: MissionId, key: string): key is Comparison =>
  comparisons.some(([c, k]) => c === card && k === key);
export function comparisonId(s: ScenarioV1) {
  const [prefix, card, key, extra] = s.id.split('_');
  if (prefix === 'v3' && isMissionId(card) && extra === undefined && hasComparison(card, key)) return key;
}
export function createComparison(card: MissionId, key: string) {
  if (!hasComparison(card, key)) throw new RangeError('Unknown scenario comparison');
  const s =
    card === 'district' && key === 'traffic'
      ? districtStress()
      : createMission(card, { bridge: key === 'river' });
  s.id = 'v3_' + card + '_' + key;
  const m = s.mission!,
    visitors = s.formations.filter((f) => f.armyId === 0);
  if (key === 'commanders') {
    s.commanders = {
      version: 1,
      sides: [
        { aggression: 100, creativity: 100, discipline: 50 },
        { aggression: 45, creativity: 25, discipline: 95 },
      ],
    };
    s.description =
      'Grand Siege with the two edited commander styles. The armies and seeds match the original.';
  } else if (key === 'drills') {
    for (const f of s.formations) f.drill = f.armyId === 0 ? 'close' : 'flexible';
    s.description =
      'The same people, assignments and starting slots with the two drills exchanged. Compare how often each side tries to regroup.';
  } else if (key === 'valley') {
    Object.assign(s.terrain, { preset: 'rolling_hills', hillHeight: 0.32 });
    s.description = 'The same groups and objective on a shallow central valley with two low rises.';
  } else if (key === 'side') {
    Object.assign(visitors[7], { x: 182, z: -48, facing: -Math.PI / 2 });
    s.description = 'The rightmost visiting group starts off to the side. Both teams keep their reserves.';
  } else if (key === 'diagonal') {
    for (const f of visitors) {
      // Rotate the entire visiting deployment about its own center.
      const x = f.x,
        z = f.z - 143;
      f.x = 0.96 * x + 0.28 * z;
      f.z = 143 - 0.28 * x + 0.96 * z;
      f.facing += Math.atan2(0.28, 0.96);
    }
    s.description =
      'Rotate the entire visiting deployment as a block while keeping both rosters and the crest fixed.';
  } else if (key === 'stay' || key === 'follow') {
    for (const f of s.formations) {
      if (f.armyId === 1) f.drill = key === 'stay' ? 'close' : 'follow';
      else if (f.unitType === 'heavy_infantry') m.orders.push({ tick: 840, group: f.id, order: 'return' });
    }
    s.description =
      'At 42 seconds the visiting foot line turns back. The hill guard ' +
      (key === 'stay' ? 'keeps its assigned ground.' : 'may follow a visibly receding banner.');
  } else if (key === 'riders' || key === 'carts') {
    for (const f of s.formations) {
      if (key === 'riders' && f.platforms) {
        delete f.platforms;
        f.unitType = 'heavy_infantry';
        f.name = 'Foot reserve ' + f.id;
      } else if (key === 'carts' && f.rider) {
        delete f.rider;
        f.unitType = 'sword_cohort';
      }
    }
    s.description =
      'The same headcount at the junction with ' +
      (key === 'riders'
        ? 'the cart crews replaced by foot groups.'
        : 'the mounted wings replaced by foot groups.');
  } else if (card === 'gate') {
    m.opening = key === 'river' ? 'contest' : 'single';
    m.seconds = 360;
    m.sustain = 180;
    for (const i of [2, 3]) m.orders.push({ tick: 1440, group: visitors[i].id, order: 'leave' });
    if (key === 'traffic') s.description = 'One entrance remains open.';
    s.description +=
      ' Two central groups are ordered to leave after 72 seconds. Track their exit while the other groups continue.';
  } else if (key === 'foot') {
    for (const f of s.formations) delete f.platforms;
    s.description = 'The same people and street layout. All crew members travel on foot.';
  }
  if (key !== 'traffic' || card !== 'district')
    s.name += ' · ' + comparisons.find(([c, k]) => c === card && k === key)![2];
  return s;
}

/** One world, ninety seconds of late movement and no reinforcements created.
 * Every later group is an original, vulnerable person already on the board. */
export function districtStress() {
  const s = createMission('district'),
    m = s.mission!;
  s.name = 'Market district · 20 minute traffic test';
  s.description =
    'Several groups keep their starting places until released by a dated order. Switch squares, transfer finite tokens, test returns and bring in late relief.';
  m.seconds = m.sustain = 1200;
  const commands: RecordedDirective[] = [];
  for (const a of [0, 1] as const) {
    const side = s.formations.filter((f) => f.armyId === a);
    const send = (i: number, t: number, order: Directive) =>
      commands.push({ tick: Math.max(1, t * 20), group: side[i].id, order });
    // The last two groups on each side retain their independent release logic.
    // Keep a relief group in the same traffic as each early arrival.
    side[0].duty = 'relief';
    side[2].duty = 'relief';
    for (let i = 0; i < side.length - 2; i++) {
      if (i >= 4) send(i, 0, 'hold');
      else send(i, 0, i % 2 ? 'plaza-b' : 'plaza-c');
    }
    send(0, 20, 'plaza-b');
    send(3, 34, 'plaza-c');
    for (let i = 0; i < 4; i++) send(i, 70, 'release');
    for (let i = 4; i < side.length - 2; i++) {
      const wave = (i - 4) % 5;
      const t = [130, 305, 550, 810, 1090][wave] + 3 * Math.floor((i - 4) / 5);
      const square = (['plaza-d', 'plaza-a', 'plaza-b', 'plaza-c'] as const)[(i + wave) % 4];
      send(i, t, square);
      if (wave === 4) {
        send(i, t + 24, square === 'plaza-b' ? 'plaza-c' : 'plaza-b');
        send(i, t + 60, 'leave');
      } else {
        send(i, t + 82, 'return');
        send(i, t + 154, 'release');
      }
    }
  }
  m.orders = commands.sort((a, b) => a.tick - b.tick);
  return s;
}
