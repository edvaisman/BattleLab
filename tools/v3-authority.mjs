import { preview, build, loadConfigFromFile } from 'vite';
import { chromium, webkit } from 'playwright';
import { readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const worker = (await readdir('apps/web/dist/assets')).find((x) => /^playback.worker-.*\.js$/.test(x));
assert.ok(worker, 'build first');
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, 'apps/web/vite.config.ts');
const bundle = await build({
  configFile: false,
  resolve: loaded.config.resolve,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: resolve('tools/v3-lab/browser-authority.ts'), name: 'authorityTest', formats: ['iife'] },
    target: 'es2022',
  },
});
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { host: '127.0.0.1', port: 4196, strictPort: true },
});
const url = 'http://127.0.0.1:4196/BattleLab/',
  results = [];
try {
  for (const name of process.argv.includes('--webkit-only') ? ['webkit'] : ['chromium', 'webkit']) {
    const b = await (name === 'webkit'
      ? webkit.launch({ executablePath: process.env.WEBKIT_PATH })
      : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
    try {
      const p = await b.newPage();
      await p.route(url + 'clock.html', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Clock checks</title>' }),
      );
      const errors = [];
      p.on('pageerror', (e) => {
        console.error(e);
        errors.push(e.message);
      });
      p.on('console', (m) => console.log(name, m.text()));
      p.on('requestfailed', (r) => console.log(name, r.url(), r.failure()));
      await p.goto(url + 'clock.html');
      await p.bringToFront();
      await p.evaluate(() => {
        document.body.textContent = 'Clock checks in progress';
      });
      await p.addScriptTag({ content: (Array.isArray(bundle) ? bundle[0] : bundle).output[0].code });
      const runs = await p.evaluate(
        async (worker) =>
          Promise.race([
            window.authorityTest.testAuthority(worker),
            new Promise((_, fail) => setTimeout(() => fail(Error('Worker test timed out')), 240000)),
          ]),
        url + 'assets/' + worker,
      );
      assert.deepEqual(errors, []);
      const result = { name, version: b.version(), worker, runs };
      console.log(JSON.stringify(result));
      results.push(result);
    } finally {
      await b.close();
    }
  }
  if (process.env.V3_AUTHORITY)
    await writeFile(process.env.V3_AUTHORITY, JSON.stringify(results, null, 2) + '\n');
} finally {
  await server.close();
}
