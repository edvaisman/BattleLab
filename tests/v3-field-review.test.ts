import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  getPresetById,
  missionVariant,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';

const dir = 'benchmarks/v3/diagnostics/intent/review';
const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'));

describe('recorded rule 8 observations', () => {
  it('binds the same public setup to both sides of each seed comparison', () => {
    for (const seed of [1000002, 1000003, 1000004]) {
      const scene = missionVariant(getPresetById('siege_10k')!);
      scene.seed = seed;
      scene.mission!.revision = 7;
      const hash = createHash('sha256')
        .update(serializeScenario(validateScenario(scene).value!))
        .digest('hex');
      for (const revision of [7, 8]) {
        const r = read('r' + revision + '-' + seed);
        expect(r.summary.scenarioHash).toEqual(hash);
        expect(r.summary.revision).toBe(revision);
        expect(r.summary.failures).toEqual({});
        expect(r.summary.tick).toEqual(r.pictures.at(-1).tick);
        expect(r.summary.totals.orders).toBe(r.attempts.length);
      }
    }
  });

  it('checks a replacement Worker from both browsers against the recorded outcome', () => {
    const d = read('../classic8');
    const runs = read('continuation');
    expect(runs.map((r: { name: string }) => r.name)).toEqual(['chromium', 'webkit']);
    for (const r of runs) {
      expect(r.checkpoint).toBe(r.restored);
      expect(r.digest).toBe(d.summary.digest);
      expect(r.inside).toEqual(d.pictures.at(-1).inside);
      expect(r.present).toEqual(d.pictures.at(-1).present);
      expect(r.replayTick).toBe(d.summary.tick);
    }
  });

  it('accepts all 33 endings and four stills and rejects duplicate places and wrong times', async () => {
    const d = mkdtempSync(join(tmpdir(), 'battlelab-places-'));
    try {
      const run = async (input: unknown) => {
        writeFileSync(join(d, 'input.json'), JSON.stringify(input));
        return (
          await promisify(execFile)(process.execPath, [
            'tools/v3-panel/place-view.mjs',
            join(d, 'input.json'),
            join(d, 'view.html'),
          ])
        ).stdout;
      };
      const duplicate = read('places');
      duplicate.samples[0].raw[1][1] = duplicate.samples[0].raw[0][1];
      await expect(run(duplicate)).rejects.toThrow();
      const shifted = read('places');
      shifted.samples[0].tick += 1;
      await expect(run(shifted)).rejects.toThrow();
      await run(read('places'));
      const html = readFileSync(join(d, 'view.html'), 'utf8');
      const data = JSON.parse(html.split('id="data">')[1].split('</script>')[0]);
      expect(data.samples.length).toBe(37);
      expect(data.samples.reduce((n: number, s: { n: number }) => n + s.n, 0)).toBe(9485);
      expect(data).toEqual(read('places'));
      expect(html).not.toContain('__PLACE_SAMPLES__');
      expect(html).not.toContain('<script src');
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
