import { build, loadConfigFromFile } from 'vite';
import { chromium, webkit } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { samples } from './v3-lab/portability.ts';
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, 'apps/web/vite.config.ts');
const built = await build({
  configFile: false,
  resolve: loaded.config.resolve,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: resolve('tools/v3-lab/portability.ts'), name: 'portability', formats: ['iife'] },
    target: 'es2022',
  },
});
const code = (Array.isArray(built) ? built[0] : built).output[0].code;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const detail = process.argv.includes('--details');
const full = process.argv.includes('--long');
const tests = [
  { id: 'court', ticks: [0, 1, 5, 20, 100, 612, 843, 1620], cut: 843, detail },
  { id: 'ridge', ticks: [0, 6, full ? 600 : 40] },
  { id: 'district', ticks: [0, 1, 40, full ? 800 : 100], cut: 40 },
  { id: 'grand', ticks: [0, 10, 40, full ? 1000 : 80], cut: 40 },
  { id: 'gate', ticks: [0, 10, full ? 400 : 40] },
];
const runs = [],
  failures = [];
function first(a, b, k = '', diff = []) {
  if (a === b || diff.length === 5) return diff;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') diff.push([k, a, b]);
  else for (const key of Object.keys(a)) first(a[key], b[key], k + '.' + key, diff);
  return diff;
}
const bases = new Map();
function compare(runtime, fixture, name, reference, points) {
  if (points.length !== reference.length) throw Error('missing probes');
  for (const [i, x] of points.entries()) {
    const r = reference[i];
    if (r.digest === x.digest && r.tick === x.tick) continue;
    const fields = Object.keys(r.layers).filter((k) => x.layers[k] !== r.layers[k]);
    const example = first(r.snapshot, x.snapshot);
    failures.push({ runtime, fixture, name, tick: x.tick, fields, example });
    console.error(
      'different',
      fixture,
      name,
      x.tick,
      fields.join(','),
      JSON.stringify(example).slice(0, 450),
    );
    if (!detail) break;
  }
}
const stamps = (points) => points.map(({ tick, digest, markerCount }) => ({ tick, digest, markerCount }));
for (const name of ['node', 'chromium', 'webkit']) {
  const b =
    name === 'node'
      ? null
      : await (name === 'webkit'
          ? webkit.launch({ executablePath: process.env.WEBKIT_PATH })
          : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
  try {
    const p = b && (await b.newPage());
    if (p) await p.addScriptTag({ content: code });
    const out = { name, version: b ? b.version() : process.version, probes: {} };
    for (const test of tests) {
      const run = async (packet = '') =>
        p
          ? p.evaluate(({ test, packet }) => window.portability.samples(test, packet), { test, packet })
          : samples(test, packet);
      const r = await run(),
        key = test.id;
      if (name === 'node') bases.set(key, r);
      const ref = bases.get(key);
      const result = (out.probes[key] = { direct: stamps(r.points) });
      console.log(name, key, r.points.map((x) => x.digest.slice(-6)).join(','));
      compare(name, key, 'direct', ref.points, r.points);
      if (test.cut) {
        if (!ref.packet) throw Error('missing checkpoint');
        const replay = await run(ref.packet);
        compare(
          name,
          key,
          'from Node',
          ref.points.filter((x) => x.tick >= test.cut),
          replay.points,
        );
        result.fromNode = stamps(replay.points);
        result.packetSha256 = sha(ref.packet);
        if (b) {
          const back = samples(test, r.packet);
          compare(
            name,
            key,
            'back to Node',
            r.points.filter((x) => x.tick >= test.cut),
            back.points,
          );
          result.toNode = stamps(back.points);
        }
      }
    }
    runs.push(out);
  } finally {
    if (b) await b.close();
  }
}
const evidence = { bundle: sha(code), full, tests, runs, failures };
if (process.env.V3_PORTABLE)
  await writeFile(process.env.V3_PORTABLE, JSON.stringify(evidence, null, 2) + '\n');
if (failures.length) throw Error(failures.length + ' runtime differences');
