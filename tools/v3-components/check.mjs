import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, webkit } from 'playwright';
import { build, preview } from 'vite';
import { decisions } from './decisions.mjs';
import { navigation } from './navigation.mjs';
const root = import.meta.dirname;
const base = { configFile: false, root, base: './', logLevel: 'error', worker: { format: 'es' } };
const toolchain = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf-8')).packages;
const versions = Object.fromEntries(
  Object.entries(toolchain)
    .slice(1)
    .map(([path, pkg]) => [path.slice(13), pkg.version]),
);
const files = {};
for (const file of [
  'check.mjs',
  'worker.mjs',
  'index.html',
  'decisions.mjs',
  'navigation.mjs',
  'package-lock.json',
  '../../packages/simulation-core/src/rng.ts',
  '../../packages/terrain/src/navigation.ts',
])
  files[file] = createHash('sha256')
    .update(await readFile(resolve(root, file)))
    .digest('hex');

const node = { decisions: decisions(), navigation: await navigation() };
function results(report) {
  assert(!report.error, report.error);
  for (const row of report.decisions) {
    const s = row.stats;
    if (row.name === 'yuka') assert.equal(s.uidRandomCalls, 0);
    if (row.name === 'mistreevous') assert(s.uidRandomCalls > 0 && s.changes > 0);
    if (row.coalesce) assert(s.maxDue <= row.count && s.maxWait <= 11 && s.merged > 0);
    if (row.count <= 80) assert.equal(s.maxWait, 0);
  }
  return {
    decisions: report.decisions.map(({ stats, hash }) => ({ stats, hash })),
    navigation: report.navigation.rows.map(({ kind, gap, n, reported, arrived, solidCrossing }) => ({
      kind,
      gap,
      n,
      reported,
      arrived,
      solidCrossing,
    })),
  };
}
const sizes = {};
for (const [key, contents] of Object.entries({
  yuka: "export { Think,GoalEvaluator } from 'yuka';",
  mistreevous: "export { State,BehaviourTree } from 'mistreevous';",
  recast:
    "export { init,NavMeshQuery } from 'recast-navigation'; export { generateSoloNavMesh } from 'recast-navigation/generators';",
  grid: "export { NavigationGrid } from '../../packages/terrain/src/navigation.ts';",
})) {
  const id = resolve(root, 'virtual.mjs');
  const { output } = await build({
    ...base,
    plugins: [
      { name: 'entry', resolveId: (s) => (s === id ? id : null), load: (s) => (s === id ? contents : null) },
    ],
    build: {
      target: 'es2022',
      write: false,
      minify: 'esbuild',
      rollupOptions: {
        input: id,
        preserveEntrySignatures: 'strict',
        output: { format: 'es', inlineDynamicImports: true },
      },
    },
  });
  const bundle = Buffer.from(output.map((o) => o.code ?? o.source).join('\n'));
  sizes[key] = { bytes: bundle.length, gzip: gzipSync(bundle).length };
}
await build({ ...base, build: { target: 'es2022' } });
const server = await preview({ ...base, preview: { host: '127.0.0.1', port: 4182, strictPort: true } });
async function check(engine, executablePath) {
  const browser = await engine.launch({ executablePath });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (!r.url().startsWith('http://127.0.0.1:4182/')) errors.push(r.url());
    });
    await page.goto('http://127.0.0.1:4182/');
    const worker = await page.evaluate(() =>
      Promise.race([
        window.result,
        new Promise((r) => setTimeout(() => r({ error: 'Worker timeout' }), 40000)),
      ]),
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(results(worker), results(node));
    return { browserVersion: browser.version(), ...worker };
  } finally {
    await browser.close();
  }
}
try {
  const worker = await check(chromium, process.env.CHROMIUM_PATH);
  const webkitWorker = await check(webkit, process.env.WEBKIT_PATH);
  const out = {
    engine: 'BattleLab V2.1.0 99b0f9d',
    nodeVersion: process.version,
    versions,
    files,
    sizes,
    node,
    worker,
    webkitWorker,
  };
  console.table(sizes);
  console.table(
    worker.decisions.map((r) => ({
      name: r.name,
      count: r.count,
      bounded: r.coalesce,
      hash: r.hash,
      backlog: r.stats.maxPending,
      wait: r.stats.maxWait,
      ms: r.workMs,
    })),
  );
  console.table(worker.navigation.rows);
  if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(out, null, 2) + '\n');
  console.log(
    'Node, Chromium and WebKit Worker actions, interrupts, queue stats and route classifications matched.',
  );
} finally {
  await server.close();
}
