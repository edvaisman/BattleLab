// Exercise the real browser controls, exported orders and live Worker. No debug hooks.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const external = process.env.V3_TEST_URL;
const server = external
  ? undefined
  : await preview({
      configFile: false,
      root: 'apps/web',
      base: '/',
      preview: { host: '127.0.0.1', port: 4195, strictPort: true },
    });
const base = external ?? 'http://127.0.0.1:4195/';
const short = process.argv.includes('--quick');
async function run(engine) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  const p = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const errors = [];
  p.setDefaultTimeout(95000);
  p.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  p.on('console', (m) => {
    if (m.type() === 'error' || /shader error|using built-in geometry/i.test(m.text())) {
      console.error(m.text());
      errors.push(m.text());
    }
  });
  p.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.url());
  });
  const touch = (selector) => p.locator(selector).tap();
  const tab = (key) => touch('[data-page="' + key + '"]');
  const get = (id) => p.textContent('#' + id);
  const roster = async (n) => {
    await p.waitForFunction(
      (size) => Number(document.querySelector('#acc-total').textContent.replace(/\D/g, '')) === size,
      n,
    );
    await p.waitForFunction(() => document.querySelector('#perf-backend').textContent.includes('Worker'));
  };
  async function fit() {
    const overflow = await p
      .locator('#mission-panel .m-scroll')
      .evaluate((e) => e.scrollWidth - e.clientWidth);
    assert.ok(overflow <= 2, 'Horizontal overflow ' + overflow);
  }
  async function launch(query, n) {
    await p.goto(base + query);
    await p.waitForSelector('#mission-open:not([hidden])');
    await roster(n);
    await touch('#mission-open');
    await fit();
    assert.match(await get('m-build'), /Command trial · 3\.\d+ · [\w-]+/);
    assert.match(await get('m-command'), /in reserve/);
    console.log(engine.name(), browser.version(), n, await get('m-build'));
  }
  async function advance(n) {
    await touch('#m-play');
    await touch('[data-speed="4"]');
    await p.waitForFunction((t) => document.querySelector('#rewind-slider').valueAsNumber >= t, n, {
      timeout: 150000,
    });
    await touch('#mission-open');
    console.log('Worker advanced', await p.inputValue('#rewind-slider'), await get('m-command'));
  }
  try {
    await launch('?mission=ridge&outriders=1&engine=command', 5000);
    await tab('groups');
    await p.selectOption('#m-group', '22');
    await p.selectOption('#m-armor', 'reinforced');
    await p.selectOption('#m-drill', 'bold');
    await touch('#m-apply-group');
    await p.waitForFunction(() => document.querySelector('#m-stats').textContent.includes('reinforced'));
    await fit();
    await tab('replay');
    const data = p.waitForEvent('download');
    await touch('#m-export');
    const setup = JSON.parse(await readFile(await (await data).path(), 'utf8'));
    assert.equal(setup.mission.engine, 'command-v1');
    assert.equal(setup.formations[22].protection, 'reinforced');
    assert.equal(setup.formations[22].drill, 'bold');
    if (!short) {
      await advance(18);
      await tab('overview');
      assert.match(await get('m-events'), /assigned|ground|watch|approach|linked|reserve/i);
      await launch('?mission=siege_10k&engine=command#setup=7', 10000);
      await advance(6);
    }
    await launch('?mission=relay&engine=command', 290);
    await tab('groups');
    await p.selectOption('#m-group', '0');
    assert.match(await get('m-stats'), /Shots left240/);
    if (!short) {
      await advance(260);
      await tab('groups');
      await p.selectOption('#m-group', '1');
      assert.match(await get('m-stats'), /Paired shots[1-9]/);
    }
    await tab('settings');
    await p.selectOption('#m-preset', 'relay');
    await p.selectOption('#m-opponent', 'peer');
    await touch('#m-load');
    await roster(80);
    await tab('settings');
    assert.equal(await p.inputValue('#m-engine'), 'command-v1');
    await p.setViewportSize({ width: 320, height: 568 });
    await fit();
    await p.selectOption('#m-engine', 'fixture');
    await touch('#m-apply');
    await p.waitForFunction(() => document.querySelector('#m-command').hidden);
    await tab('groups');
    assert.ok(await p.locator('#m-armor').isHidden());
    assert.deepEqual(errors, []);
    console.log(
      'Verified command variants, saved gear, formation doctrine, peer control and isolated fixture',
    );
  } catch (e) {
    console.error('Page', p.url(), await get('m-feedback').catch(() => ''), errors);
    throw e;
  } finally {
    await browser.close();
  }
}
try {
  for (const engine of process.argv.includes('--webkit') ? [chromium, webkit] : [chromium]) await run(engine);
} finally {
  await server?.close();
}
