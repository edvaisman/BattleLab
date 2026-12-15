import {
  createMission,
  ladderSizes,
  type Directive,
  type RecordedDirective,
  type MissionId,
  type ScenarioV1,
  type MissionOptions,
} from '@battlelab/scenario-schema';

export interface Fixture {
  id: string;
  series: 'court' | 'family' | 'stress' | 'ladder' | 'controls' | 'grand';
  scene: ScenarioV1;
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

export function fixtures() {
  const list: Fixture[] = [];
  const add = (series: Fixture['series'], id: string, preset: MissionId, opts?: MissionOptions) => {
    const scene = createMission(preset, opts);
    list.push({ series, id, scene });
    return scene;
  };
  for (let i = 0; i < 32; i++) {
    for (const opening of ['contest', 'open', 'sealed'] as const) {
      if (i >= 4 && opening === 'sealed') continue;
      const seed = 320901 + i;
      const s = add('court', 'court-' + seed + '-' + opening, 'court');
      s.seed = seed;
      // Keep the number of available routes equal once the gate opens.
      s.mission!.opening = opening === 'open' ? 'single' : opening;
    }
  }
  // Named headcounts are preserved. The directly comparable variations change
  // only the posted admission policy or commander fields.
  for (const edited of [false, true])
    for (const opening of ['contest', 'double', 'sealed'] as const) {
      const s = add('grand', 'grand-' + (edited ? 'edited' : 'original') + '-' + opening, 'grand');
      if (edited)
        s.commanders = {
          version: 1,
          sides: [
            { aggression: 100, creativity: 100, discipline: 50 },
            { aggression: 45, creativity: 25, discipline: 95 },
          ],
        };
      s.mission!.opening = opening;
    }
  for (const p of ['crossroads', 'ridge', 'junction', 'gate', 'district'] as const) {
    add('family', p, p);
    if (p !== 'junction') add('family', p + '-large', p, { large: true });
  }
  add('family', 'district-expanded', 'district', { district: 'expanded' });
  add('family', 'village', 'district', { district: 'village' });
  const onFoot = add('controls', 'district-foot', 'district');
  for (const f of onFoot.formations) delete f.platforms;
  for (const opening of ['sealed', 'single', 'switch', 'double', 'contest'] as const)
    add('controls', 'gate-' + opening, 'gate').mission!.opening = opening;
  add('controls', 'gate-bridge', 'gate', { bridge: true });
  add('controls', 'ridge-mounted', 'ridge', { outriders: true });
  const empty = add('controls', 'ridge-empty', 'ridge');
  empty.mission!.stock = 0;
  list.push({ id: 'district-stress', series: 'stress', scene: districtStress() });
  add('ladder', 'peer', 'relay', { opponent: 'peer' });
  for (const opponent of ['mounted', 'classical', 'medieval', 'line', 'modern'] as const)
    for (const n of ladderSizes) add('ladder', opponent + '-' + n, 'relay', { opponent, opponents: n });
  return list;
}
