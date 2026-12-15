import { expect, it } from 'vitest';
import { Recorder, reviewHTML } from '@battlelab/analytics';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { matchTapes, readTape } from '../tools/v3-panel/matched.js';

const template = '<script type="application/json" id="record">__BATTLELAB_OBSERVATION_V1__</script>';
function recording(end = 41) {
  const scene = createMission('court');
  scene.name = '</script><script>throw Error()</script>';
  const w = new BattleSimulation(scene, false),
    rec = new Recorder(w);
  while (w.tick < end) {
    w.step();
    rec.capture(w);
  }
  return reviewHTML(template, rec.export(w));
}
it('pairs matching seconds and groups, dropping either withdrawal, either absence and the longer tail', () => {
  const a = readTape(recording()),
    b = readTape(recording(60));
  expect(a.name).toContain('</script>');
  b.frames[2].buffer[7] = b.intents.indexOf('Withdraw');
  a.frames[4].buffer[3] = 0;
  const result = matchTapes(a, b);
  expect(result.seconds).toBe(2);
  expect(result.samples).toBe(2 * (a.groups.length - 1));
  expect(result.byGroup[0]).toMatchObject({
    samples: 0,
    left: { meanError: null },
    right: { meanError: null },
  });
  expect(result.left).toEqual(result.right);
});

it('brackets rounding ambiguity at both physical thresholds', () => {
  const a = readTape(recording()),
    b = readTape(recording());
  for (const t of [2, 4]) {
    a.frames[t].buffer[4] = 650;
    a.frames[t].buffer[10] = 63;
    b.frames[t].buffer[4] = 651;
    b.frames[t].buffer[10] = 64;
  }
  const row = matchTapes(a, b).byGroup[0];
  expect(row.left).toEqual({ meanError: 3.9375, definite: 0, assembled: 2, possible: 2 });
  expect(row.right).toEqual({ meanError: 4, definite: 0, assembled: 0, possible: 2 });
});

it('rejects malformed time series and mismatched layouts or opening frames', () => {
  const html = recording(),
    a = readTape(html),
    b = readTape(html);
  expect(() => readTape(html + html)).toThrow();
  const corrupt = structuredClone(b);
  corrupt.frames[1].tick++;
  expect(() => readTape(reviewHTML(template, corrupt))).toThrow(/sample/);
  b.groups[0].name += '!';
  expect(() => matchTapes(a, b)).toThrow(/Different initial/);
  b.groups[0].name = a.groups[0].name;
  b.frames[0].buffer[1]++;
  expect(() => matchTapes(a, b)).toThrow(/Different starting/);
});
