import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getPresetById,
  missionVariant,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { matchedSpace } from '../tools/v3-panel/paired-space.js';

const dir = 'benchmarks/v3/diagnostics/space';
const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'));
const seeds = [1000001, 1000002, 1000003, 1000004, 1000011, 1000012, 1000013, 1000014];

describe('courtyard movement evidence', () => {
  it.each(seeds)('keeps both runs on the same public setup, seed %i', (seed) => {
    const scene = missionVariant(getPresetById('siege_10k')!);
    scene.seed = seed;
    scene.mission!.revision = 7;
    const hash = createHash('sha256')
      .update(serializeScenario(validateScenario(scene).value!))
      .digest('hex');
    const record = read(String(seed));
    expect(record.scenarioHash).toBe(hash);
    expect(record.runs.map((r: { revision: number }) => r.revision)).toEqual([8, 9]);
    expect(record.runs[0].hash).not.toBe(record.runs[1].hash);
    for (const r of record.runs) {
      expect(r.hash).toMatch(/^[a-f0-9]{64}$/);
      expect(r.specialists.length).toBeGreaterThan(0);
      for (const g of r.specialists) {
        expect(g.spent).toBeGreaterThan(0);
        expect(g.close).toBe(0);
      }
    }
    for (const [side, pair] of (record.teams as ReturnType<typeof matchedSpace>[]).entries()) {
      for (const window of [pair.matched, pair.approach, pair.later]) {
        expect(window[0].seconds).toBe(window[1].seconds);
        expect(window[0].members).toBe(window[1].members);
      }
      for (const [i, a] of pair.matched.entries()) {
        expect(a.seconds).toBe(pair.approach[i].seconds + pair.later[i].seconds);
        expect(a.members).toBe(pair.approach[i].members + pair.later[i].members);
        expect(a.members).toBeLessThanOrEqual(pair.all[i].members);
        expect(pair.all[i].seconds).toBe(record.runs[i].ordinary[side].samples);
        expect(pair.reform[i].members).toBeLessThanOrEqual(pair.all[i].members);
        const sums = {
          members: 0,
          seconds: 0,
          reforms: 0,
          durable: 0,
          timeout: 0,
          inner: 0,
          arrived: 0,
          formed: 0,
          samples: 0,
        };
        for (const g of record.groups) {
          if (g.side !== side) continue;
          const matched = g.matched[i],
            game = g.game[i];
          sums.members += matched.members;
          sums.seconds += matched.seconds;
          for (const label of [
            'reforms',
            'durable',
            'timeout',
            'inner',
            'arrived',
            'formed',
            'samples',
          ] as const)
            sums[label] += game[label];
        }
        const r = record.runs[i].ordinary[side];
        expect(sums).toEqual({
          members: a.members,
          seconds: a.seconds,
          reforms: r.orders,
          durable: r.durable,
          timeout: r.timeouts,
          inner: r.inner,
          arrived: r.arrived,
          formed: r.formed,
          samples: r.samples,
        });
      }
    }
  });

  it('matches every regroup ending and rejects a changed occupant in the close-up viewer', async () => {
    const root = mkdtempSync(join(tmpdir(), 'battlelab-returns-'));
    try {
      const input = join(root, 'places.json');
      const run = () =>
        promisify(execFile)(process.execPath, [
          'tools/v3-panel/place-view.mjs',
          input,
          join(root, 'returns.html'),
        ]);
      const record = read('places9');
      const first = record.samples[0];
      expect(first.neighbor[0]).toBe(-2);
      first.neighbor[0] = first.group;
      writeFileSync(input, JSON.stringify(record));
      await expect(run()).rejects.toThrow();
      first.neighbor[0] = -2;
      writeFileSync(input, JSON.stringify(record));
      await run();
      const html = readFileSync(join(root, 'returns.html'), 'utf8');
      const data = JSON.parse(html.split('id="data">')[1].split('</script>')[0]);
      expect(data.samples).toHaveLength(38);
      expect(data.samples.reduce((n: number, s: { n: number }) => n + s.n, 0)).toBe(12586);
      expect(data).toEqual(record);
      expect(html).not.toContain('__PLACE_SAMPLES__');
      expect(html).not.toContain('<script src');
      for (const [finished, expected] of [
        [false, [9, 3424, 1549, 271, 656, 231, 391]],
        [true, [25, 7188, 2507, 440, 864, 603, 600]],
      ] as const) {
        const counts = [0, 0, 0, 0, 0, 0, 0];
        for (const s of record.samples) {
          if (s.finished !== finished) continue;
          expect(s.tick + 1).toBe(s.attemptEnd);
          const { same, ally, other, clear } = s.tally;
          [1, s.n, s.beyond, same, ally, other, clear].forEach((n, i) => (counts[i] += n));
        }
        expect(counts).toEqual(expected);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('distinguishes crossing back from completing a departure on identical orders', () => {
    for (const suffix of ['', '-extended']) {
      const early = read('initial-traffic' + suffix);
      const fixed = read('gate-traffic' + suffix);
      expect(early.input).toBe(fixed.input);
      expect(fixed.failed).toEqual([]);
      expect(early.failed).toEqual(suffix ? ['return order unfinished'] : []);
      for (const [index, run] of [early, fixed].entries()) {
        const orders = run.result.motion.transit.filter(({ id }: { id: string }) =>
          ['side0_3', 'side0_4'].includes(id),
        );
        expect(orders).toHaveLength(2);
        const total = (key: string) => orders.reduce((a: number, t: Record<string, number>) => a + t[key], 0);
        const back = index === 0 ? 414 : 500;
        expect(total('insideOnce')).toBe(500);
        expect(total('back')).toBe(back);
        expect(total('completed')).toBe(suffix ? back : 0);
        expect(total('departing')).toBe(suffix ? 500 - back : 500);
      }
    }
    for (const control of ['gate-sealed', 'gate-switch', 'gate-river', 'gate-river-extended', 'village'])
      expect(read(control).failed).toEqual([]);
    expect(read('gate-sealed').result.outcome.arrived[0]).toBe(0);
  });

  it('binds the group recording, the individual comparison and the resumed game to the same final state', () => {
    const result = read('classic9');
    const compared = read('matched');
    const pair = read('1000001');
    const controls = read('contrast');
    const longer = read('contrast9');
    expect(result.verifiedRestore).toBe(true);
    expect(compared.seconds).toBe(480);
    const base = read('../intent/classic8');
    for (const [i, r] of [base, result].entries()) {
      expect(r.summary.scenarioHash).toBe(pair.scenarioHash);
      expect(r.summary.digest).toBe(compared.runs[i].digest);
      expect(r.summary.digest).toBe(pair.runs[i].digest);
      expect(r.summary.ordinary).toEqual(pair.runs[i].ordinary);
      expect(r.pictures.at(-1).tick).toBe(r.summary.tick);
      expect(r.summary.failures).toEqual({});
    }
    expect(longer.summary.scenarioHash).toBe(controls.scenarioHash);
    expect(longer.summary.digest).toBe(controls.runs[1].digest);
    expect(controls.scenarioHash).not.toBe(pair.scenarioHash);
    const browser = read('browser');
    expect(browser.map((r: { name: string }) => r.name)).toEqual(['chromium', 'webkit']);
    for (const b of browser) {
      expect(b.errors).toEqual([]);
      expect(b.courtyardQueue && b.classicSiege && b.contrast && b.local).toBe(true);
    }
    const runs = read('continuation');
    expect(runs.map((r: { name: string }) => r.name)).toEqual(['chromium', 'webkit']);
    for (const r of runs) {
      expect(r.restored).toBe(r.checkpoint);
      expect(r.replayTick).toBe(result.summary.tick);
      expect(r.digest).toBe(result.summary.digest);
      expect(r.inside).toEqual(result.pictures.at(-1).inside);
      expect(r.present).toEqual(result.pictures.at(-1).present);
    }
  });
});
