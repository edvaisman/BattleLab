import { it, expect } from 'vitest';
import { variation } from '../tools/command-chain/variations.js';

it('ignores a rename but records an equipment change and actual motion separately', () => {
  const label = variation(17460000, 0, 'label', 'command-rules', 121);
  expect(label.first).toEqual({});
  expect(label.digests[0]).toEqual(label.digests[1]);
  expect(label.changes[0].name).not.toEqual(label.changes[1].name);
  expect(label.choices).toBe(2);
  const equipped = variation(17460000, 0, 'equipment', 'command-rules', 121);
  expect(equipped.changes.map((x) => x.role)).toEqual(['team', 'guard']);
  expect(equipped.changes.map((x) => x.gear.volley)).toEqual(['pulse', 'none']);
  expect(equipped.changes.map((x) => x.drill)).toEqual(['pairs', 'pairs']);
  expect(equipped.first.motion).toBe(1);
  expect(equipped.first.combat).toBeUndefined();
  expect(equipped.digests[0]).not.toEqual(equipped.digests[1]);
});
it('tests pace and armor without changing troop type, and drill without changing gear', () => {
  const {
    changes: [light, reinforced],
  } = variation(17460001, 1, 'protection', 'command-rules', 21);
  expect(light.type).toEqual(reinforced.type);
  expect(light.gear.armor).toBeLessThan(reinforced.gear.armor);
  expect(light.gear.pace).toBeGreaterThan(reinforced.gear.pace);
  const {
    changes: [pairs, bold],
  } = variation(17460001, 1, 'drill', 'command-rules', 21);
  expect(pairs.gear).toEqual(bold.gear);
  expect(pairs.drill).not.toEqual(bold.drill);
});
