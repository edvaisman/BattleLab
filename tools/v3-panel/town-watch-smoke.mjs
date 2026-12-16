// Run against the candidate V3 build. Test only public controls, a real
// simulation Worker, and the exported self-contained recording.
import { strict as assert } from 'node:assert';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { readFile } from 'node:fs/promises';

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4206, strictPort: true },
});
const url = 'http://127.0.0.1:4206/';

async function run(engine) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  const errors = [];
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    acceptDownloads: true,
  });
  p.setDefaultTimeout(45000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /using built-in geometry|shader error/i.test(m.text())) errors.push(m.text());
  });
  p.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + r.url().split('#')[0]);
  });
  const tap = async (s) => p.locator(s).tap();
  const verifyLayout = async () => {
    assert.ok(await p.locator('.m-scroll').evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
    assert.deepEqual(errors, []);
  };
  const loaded = async () => {
    await p.waitForSelector('#mission-open:not([hidden])');
    await p.waitForFunction(() => document.querySelector('#perf-backend').textContent.includes('Worker'));
  };
  const inspect = async () => {
    await tap('#mission-open');
    await tap('[data-page="overview"]');
    assert.equal(await p.textContent('#m-kind'), 'Defend the town');
    assert.equal(await p.locator('#m-cast').inputValue(), 'bellstone');
    assert.equal(await p.locator('#m-wards > div:visible').count(), 4);
    assert.equal(await p.textContent('#m-measure'), 'Wards');
    assert.doesNotMatch(await p.innerText('#mission-overview'), /circle|rings mark/i);
    await verifyLayout();
  };
  try {
    await p.goto(url + '?mission=bellstone');
    await loaded();
    await inspect();
    assert.equal(await p.textContent('#m-time'), '6:00 left');
    assert.equal(await p.textContent('#mission-title'), 'Bellstone Watch');
    await p.selectOption('#m-trails', 'all');
    await tap('[data-page="settings"]');
    assert.equal(await p.inputValue('#m-goal'), 'occupation');
    assert.equal(await p.inputValue('#m-count'), '1000');
    assert.equal(await p.locator('#m-radius').isVisible(), false);
    assert.ok(await p.locator('#m-engine').isDisabled());
    await verifyLayout();
    await tap('[data-page="groups"]');
    assert.deepEqual(await p.locator('button[data-order^="plaza-"]:visible').allTextContents(), [
      'Northwest',
      'Northeast',
      'Southwest',
      'Southeast',
    ]);
    await p.selectOption('#m-group', '7');
    await tap('[data-order="plaza-a"]');
    await p.waitForFunction(() => document.querySelector('#m-feedback').textContent.includes('Order queued'));
    await verifyLayout();
    await tap('#m-play');
    await tap('[data-speed="4"]');
    await p.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber >= 160);
    await inspect();
    assert.match(await p.innerText('#m-wards'), /Defended/);
    assert.equal(await p.inputValue('#m-trails'), 'all');
    await p.selectOption('#m-trails', 'selected');
    await tap('[data-page="groups"]');
    await p.selectOption('#m-group', '7');
    assert.match(await p.textContent('#m-lock'), /Manual control/);
    assert.match(await p.textContent('#m-extra'), /Northwest/);
    console.log(engine.name(), 'live wards and manual order reached the Worker');
    await tap('[data-page="replay"]');
    const download = p.waitForEvent('download');
    await tap('#m-recording');
    const file = await (await download).path();
    const review = await browser.newPage({ viewport: { width: 390, height: 844 } });
    review.on('pageerror', (e) => errors.push(e.message));
    await review.setContent(await readFile(file, 'utf8'));
    await review.waitForFunction(() => document.querySelector('#inside0')?.textContent.includes('wards'));
    await review.close();
    await tap('[data-page="settings"]');
    await p.selectOption('#m-count', '250');
    await tap('#m-load');
    await p.waitForFunction(() =>
      document.querySelector('#mission-title').textContent.includes('250 riders'),
    );
    assert.equal(await p.textContent('#m-time'), '6:00 left');
    await tap('#m-play');
    await p.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber >= 10);
    await inspect();
    assert.equal(Number((await p.textContent('#acc-total')).replace(/\D/g, '')), 290);
    await tap('#mission-close');
    await p.setViewportSize({ width: 1280, height: 720 });
    await p.goto(url + '?mission=bellstone&size=100');
    await loaded();
    await inspect();
    assert.match(await p.textContent('#mission-title'), /100 riders/);
    await tap('#mission-close');
    for (const route of [
      'neon_stonebridge_fair_bridge',
      'neon_stonebridge_fair_ford',
      'neon_north_market_mounted_1000',
    ]) {
      await p.selectOption('#preset-select', 'more');
      await tap('[data-game="'+route+'"]');
      await p.waitForFunction((id) => document.querySelector('#preset-select').value === id, route);
      await loaded();
      await tap('#mission-open');
      assert.match(
        await p.textContent('#mission-title'),
        route.includes('stonebridge') ? /Stonebridge Fair/ : /North Market/,
      );
      assert.equal(await p.inputValue('#m-trails'), 'off');
      await tap('#mission-close');
      assert.deepEqual(errors, []);
    }
    await p.selectOption('#preset-select', 'more');
    await tap('[data-game="v3_district"]');
    await p.waitForFunction(() =>
      document.querySelector('#mission-title').textContent.includes('Market district'),
    );
    await tap('#mission-open');
    await tap('[data-page="overview"]');
    assert.equal(await p.textContent('#m-measure'), 'Squares');
    assert.equal(await p.locator('#m-wards').isVisible(), false);
    await tap('[data-page="groups"]');
    assert.equal(await p.textContent('[data-order="plaza-a"]'), 'Square A');
    await verifyLayout();
    console.log(engine.name(), 'recording, 250 and 100 variants, desktop and classic district passed');
  } catch (e) {
    console.error(
      engine.name(),
      errors,
      await p
        .locator('body')
        .innerText()
        .then((t) => t.slice(-900)),
    );
    throw e;
  } finally {
    await browser.close();
  }
}
try {
  await run(chromium);
  if (process.argv.includes('--webkit')) await run(webkit);
} finally {
  await server.close();
}
