/** Built app only. Do not point this test at an owner's browser or saves. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright';

const dir = process.env.V3_CAPTURES;
if (dir) await mkdir(dir, { recursive: true });
const prefix = '/BattleLab/';
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: prefix,
  build: { outDir: process.env.V3_CHECK_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
});
const base = 'http://127.0.0.1:' + server.httpServer.address().port + prefix;
const requested = new Set(process.argv.slice(2));
const ids = ['neon-45-v1', 'neon-45-v2', 'neon-113-v2'];

async function run(browser, kind) {
  const phone = kind === 'webkit';
  const p = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 880 },
    hasTouch: phone,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()]);
  });
  p.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:'))
      errors.push(r.url());
  });
  const shot = async (name) => {
    if (dir) await p.screenshot({ path: dir + '/' + kind + '-' + name + '.png' });
  };
  const click = (selector) => (phone ? p.locator(selector).tap() : p.locator(selector).click());
  const ready = (sel) => p.waitForSelector(sel, { state: 'visible' });
  const options = async (sel) =>
    assert.deepEqual(
      await p.locator(sel + ' option[value^="neon-"]').evaluateAll((rows) => rows.map((o) => o.value)),
      ids,
    );
  const fits = async (sel) =>
    assert(await p.locator(sel).evaluate((el) => el.scrollWidth <= el.clientWidth + 2), 'Overflow in ' + sel);
  p.setDefaultTimeout(120000);
  try {
    if (!requested.has('--desk-only')) {
      const local = requested.has('--local');
      await p.goto(base + (local ? '?local&setup' : '?setup'));
      await ready('#battle-launcher[open]');
      await p.selectOption('#launch-map', 'v3_contested_ridge');
      await p.selectOption('#launch-mode', 'authored');
      await p.selectOption('#launch-role', 'watch');
      for (let i = 0; i < 2; i++) await options('#launch-general' + i);
      await p.selectOption('#launch-general0', ids[0]);
      await p.selectOption('#launch-general1', ids[2]);
      await click('#launch-swap');
      assert.equal(await p.inputValue('#launch-general0'), ids[2]);
      await click('#launch-swap');
      await fits('#battle-launcher');
      await shot('setup');
      await click('#launch-go');
      await p.waitForFunction(
        (type) => document.querySelector('#perf-backend')?.textContent === type,
        local ? 'Local' : 'Worker',
      );
      await p.waitForFunction(() => !/^00:0[01][.]/.test(document.querySelector('#sim-clock').textContent));
      if (!(await p.isVisible('#live-map-dialog[open]'))) await click('#live-map-open');
      await ready('#live-map-dialog[open] #live-map-sides');
      const labels = await p.textContent('#live-map-sides');
      assert.match(labels, /Neon 45K.+Neon 113K/);
      await fits('#live-map-dialog');
      await shot('both');
      await click('#live-map-close');
      await click('#mission-open');
      await click('[data-page=replay]');
      await click('#m-export');
      const save = JSON.parse(await p.inputValue('#m-payload'));
      assert.deepEqual(save.mission.generals, [ids[0], ids[2]]);
      assert.equal(save.mission.commandRules, 'profiles-v8');
      console.log(kind, local ? 'Local' : 'Worker', 'both armies and export verified', labels);
    }
    if (!requested.has('--game-only')) {
      const path =
        'desk.html?field=v3_contested_ridge&side=0&start=20&seed=67000000&rival=neural-v2&team=neon-45-v1';
      await p.goto(base + path);
      await ready('#battle:not([hidden]) #send');
      assert.match(await p.textContent('.versus'), /Neon 45K.+Trained pair/s);
      await click('#new');
      await ready('#choose');
      await options('[name=team]');
      await options('[name=rival]');
      await p.selectOption('[name=team]', ids[2]);
      await p.selectOption('[name=rival]', ids[1]);
      await p.selectOption('[name=side]', '1');
      await fits('#options');
      await shot('choices');
      await click('#choose [type=submit]');
      await ready('#battle:not([hidden]) #send');
      assert.match(await p.textContent('.versus'), /Neon 113K.+Neon 45K II/s);
      assert.equal(new URL(p.url()).searchParams.get('team'), ids[2]);
      const before = await p.textContent('#mapclock');
      await p.selectOption('#advance', '100');
      await click('#send');
      await ready('#battle:not([hidden]) .history');
      const history = await p.textContent('.history');
      assert.notEqual(before, await p.textContent('#mapclock'));
      await click('#undo');
      await ready('#battle:not([hidden]) #send');
      await p.waitForFunction((t) => document.querySelector('#mapclock')?.textContent === t, before);
      await p.selectOption('#advance', '100');
      await click('#send');
      await ready('#battle:not([hidden]) .history');
      assert.equal(await p.textContent('.history'), history);
      for (const width of [1280, 768, 390, 320]) {
        await p.setViewportSize({ width, height: 844 });
        await fits('body');
        await fits('.page-head');
        await shot('desk-' + width);
      }
      console.log(kind, 'Field command, handoff, undo, repeat and four layouts verified');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(kind, p.url(), errors, (await p.locator('body').innerText()).slice(0, 260));
    await shot('failure');
    throw e;
  } finally {
    await p.close();
  }
}
try {
  for (const engine of [chromium, webkit]) {
    const kind = engine.name();
    if (
      (requested.has('--webkit') && kind !== 'webkit') ||
      (requested.has('--chromium') && kind !== 'chromium')
    )
      continue;
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : {
            executablePath: process.env.CHROMIUM_PATH,
            args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
          },
    );
    try {
      await run(browser, kind);
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
