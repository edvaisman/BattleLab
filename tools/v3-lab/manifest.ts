import {
  createMission,
  ladderSizes,
  comparisons,
  createComparison,
  type MissionId,
  type ScenarioV1,
  type MissionOptions,
} from '@battlelab/scenario-schema';

export interface Fixture {
  id: string;
  series:
    | 'development'
    | 'court'
    | 'family'
    | 'stress'
    | 'ladder'
    | 'controls'
    | 'grand'
    | 'screen'
    | 'context';
  scene: ScenarioV1;
}

export function fixtures() {
  const list: Fixture[] = [];
  const add = (series: Fixture['series'], id: string, preset: MissionId, opts?: MissionOptions) => {
    const scene = createMission(preset, opts);
    list.push({ series, id, scene });
    return scene;
  };
  for (const base of [320901, 330901])
    for (let i = 0; i < 32; i++) {
      for (const opening of ['contest', 'open', 'sealed'] as const) {
        if (i >= 4 && opening === 'sealed') continue;
        const seed = base + i;
        const s = add(base === 320901 ? 'development' : 'court', 'court-' + seed + '-' + opening, 'court');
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
  for (const [card, key] of comparisons) {
    if (card === 'grand') continue;
    const stress = card === 'district' && key === 'traffic';
    const scene = createComparison(card, key);
    list.push({
      series: stress ? 'stress' : 'controls',
      id: stress ? 'district-stress' : card + '-' + key,
      scene,
    });
  }
  for (const opening of ['sealed', 'single', 'switch', 'double', 'contest'] as const)
    add('controls', 'gate-' + opening, 'gate').mission!.opening = opening;
  // Retain the 12-minute scored game and a separate longer diagnostic for
  // retiring heavy pieces that first leave near the original deadline.
  add('controls', 'grand-egress', 'grand').mission!.seconds = 1800;
  // Preserve the scored 360 s cards. Also leave enough time for the
  // returnees to walk the remaining length of the entire map.
  for (const key of ['traffic', 'river'] as const) {
    const scene = createComparison('gate', key);
    Object.assign(scene.mission!, { seconds: 520, sustain: 440 });
    list.push({ id: 'gate-' + key + '-extended', series: 'controls', scene });
  }
  add('controls', 'gate-bridge', 'gate', { bridge: true });
  add('controls', 'ridge-mounted', 'ridge', { outriders: true });
  const empty = add('controls', 'ridge-empty', 'ridge');
  empty.mission!.stock = 0;
  add('ladder', 'peer', 'relay', { opponent: 'peer' });
  for (const opponent of ['mounted', 'classical', 'medieval', 'line', 'modern'] as const)
    for (const n of ladderSizes) {
      const id = opponent + '-' + n;
      add('ladder', id, 'relay', { opponent, opponents: n });
      for (const seed of [363011, 363012, 363013])
        add('screen', id + '-' + seed, 'relay', { opponent, opponents: n }).seed = seed;
    }
  const broken = add('context', 'mounted-250-hills', 'relay');
  Object.assign(broken.terrain, { preset: 'rolling_hills', hillHeight: 0.5, forestDensity: 0.45 });
  add('context', 'mounted-250-stock', 'relay').mission!.stock = 25;
  const journey = add('context', 'mounted-250-passage', 'relay');
  journey.mission!.kind = 'passage';
  return list;
}
