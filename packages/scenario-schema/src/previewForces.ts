/** Provisional encounter data for the review build. The importer for PR #133
 * can replace this module without touching the simulation or launcher. */
import { createMission } from './missions.js';
import type { FormationPlacement, ScenarioV1 } from './types.js';

const layout = [
  ['West spears', -62, 100],
  ['Center spears', 0, 100],
  ['East spears', 62, 100],
  ['Reserve spears', 0, 171],
  ['West bows', -40, 132],
  ['East bows', 40, 132],
  ['West horse archers', -121, 97],
  ['East horse archers', 121, 97],
  ['Heavy cavalry', -102, 164],
  ['Reserve cavalry', 101, 164],
] as const;

function mixedForce(seed: number, crossing: boolean): ScenarioV1 {
  const s = createMission('ridge');
  s.seed = seed;
  s.id = crossing ? 'v3_mixed_crossing' : 'v3_contested_ridge';
  s.name = crossing ? 'Mixed Crossing' : 'The Contested Ridge';
  s.description =
    'Two equal armies compete for the circle. Each holds back 200 shield bearers and 100 heavy cavalry. Score one point per second of control.';
  s.era = 'Fictional exercise';
  s.historicalNote = {
    facts: [],
    disputed: [],
    reconstruction: ['Matching fictional forces on a shared command field.'],
    abstractions: ['The names are playful aliases. Orders, timing, movement and equipment determine play.'],
  };
  if (crossing) Object.assign(s.terrain, { preset: 'river_crossing', hillHeight: 0, riverWidth: 0.5 });
  // Keep the original 300 s Ridge horizon. Three 40 s approach windows,
  // 120 s of control and 60 s for reports, recovery and a second approach.
  Object.assign(s.mission!, {
    kind: 'control',
    scoring: 'cumulative',
    x: 0,
    z: 0,
    radius: 65,
    sustain: 120,
    seconds: 300,
    engine: 'command-v1',
    commandRules: 'profiles-v1',
    generals: ['daring-v1', 'disciplined-v1'],
  });
  s.formations = [];
  for (const side of [0, 1] as const) {
    const army = s.armies[side];
    army.name = side ? 'Indigo' : 'Vermilion';
    army.factionId = 'high_medieval';
    for (const [i, [label, x, z]] of layout.entries()) {
      const foot = i < 4,
        horse = i >= 6,
        heavy = i >= 8;
      const f: FormationPlacement = {
        id: 'side' + side + '_' + (i + 1),
        armyId: side,
        name: army.name + ' · ' + label,
        x,
        z: side ? -z : z,
        facing: side ? 0 : Math.PI,
        unitType: foot ? 'spear_phalanx' : horse ? 'cavalry' : 'archers',
        count: foot ? 200 : horse ? 100 : 150,
        shape: foot ? 'shieldwall' : 'line',
        spacing: 1.16,
        stance: 'advance',
        drill: foot ? 'close' : 'flexible',
        duty: i === 3 || i === 9 ? 'reserve' : horse ? 'wing' : 'line',
        ...(horse ? { rider: heavy ? 'warden' : 'outrider' } : {}),
      };
      s.formations.push(f);
    }
  }
  return s;
}
export function contestedRidge(seed = 18100000) {
  return mixedForce(seed, false);
}
export function mixedCrossing(seed = 18110000) {
  return mixedForce(seed, true);
}
