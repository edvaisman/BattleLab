import { it, expect } from 'vitest';
import { createMission, serializeScenario, MAX_JSON_BYTES, getPresetById } from '@battlelab/scenario-schema';
import { readPastedMission } from '../apps/web/src/transfer.js';

it('keeps an earlier courtyard, its generals and later orders when transferring between browsers', () => {
  const s = createMission('grand');
  s.mission!.revision = 4;
  s.name = 'Courtyard · mixed settings';
  s.mission!.orders = [{ tick: 44, group: s.formations[2].id, order: 'hold' }];
  const imported = readPastedMission(serializeScenario(s));
  expect(imported).toEqual(s);
  expect(imported).not.toBe(s);
});

it('rejects pasted telemetry, local snapshots, unknown revisions and oversized input', () => {
  const s = createMission('court');
  for (const x of [
    JSON.stringify({ setup: s, score: {} }),
    JSON.stringify({ snapshot: {}, scenario: s }),
    ' '.repeat(MAX_JSON_BYTES) + '{}',
    '€'.repeat(MAX_JSON_BYTES / 2),
    JSON.stringify({ ...s, mission: { ...s.mission, revision: 12345 } }),
    JSON.stringify(getPresetById('siege_10k')),
  ])
    expect(() => readPastedMission(x)).toThrow();
});
