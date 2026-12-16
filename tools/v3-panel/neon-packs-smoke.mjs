// Automated integration of the optional art packs with the unmodified Worker.
// Run after pnpm v3:build. No external navigation or screenshot comparison.
import { strict as assert } from 'node:assert';
import { readFile, readdir } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const app = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4202, strictPort: true },
});
const url = 'http://127.0.0.1:4202/';
async function run(engine) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    p.setDefaultTimeout(90000);
    const errors = [];
    let guard = false;
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error' || /using built-in geometry|shader error/i.test(m.text()))
        errors.push(m.text());
    });
    p.on('response', (r) => {
      if (r.url().endsWith('/medieval_foot_guard.glb') && r.ok()) guard = true;
      if (!r.ok() && r.status() !== 304) errors.push(String(r.status()) + ' ' + r.url().split('#')[0]);
    });
    async function play(title) {
      await p.waitForSelector('#mission-open:not([hidden])');
      await p.waitForFunction(() => document.querySelector('#perf-backend').textContent.includes('Worker'));
      await p.locator('#mission-open').tap();
      if (title) assert.equal(await p.textContent('#mission-title'), title);
      assert.match(await p.textContent('#m-build'), /Command trial/);
      const name = await p.textContent('#mission-title');
      await p.locator('#m-play').tap();
      await p.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber >= 10);
      assert.deepEqual(errors, []);
      console.log(engine.name(), name, await p.textContent('#acc-total'), 'people');
    }
    await p.goto(url + '?mission=ridge&engine=command');
    await play();
    assert.ok(guard, 'Foot guard kit was not requested');
    await p.goto(url + '?mission=gate&bridge=1&engine=command');
    await play();
    const directory = 'content/scenarios/neon/';
    for (const name of (await readdir(directory)).filter((n) => n.endsWith('.battlelab.json')).sort()) {
      const file = directory + name,
        s = JSON.parse(await readFile(file, 'utf-8'));
      await p.setInputFiles('#import-file-input', file);
      await p.waitForFunction(
        (title) => document.querySelector('#io-status').textContent.includes(title),
        s.name,
      );
      await play(s.name);
      const expected = s.formations.reduce((n, f) => n + f.count, 0);
      assert.equal(Number((await p.textContent('#acc-total')).replace(/\D/g, '')), expected);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
try {
  await run(chromium);
  if (process.argv.includes('--webkit')) await run(webkit);
} finally {
  await app.close();
}
