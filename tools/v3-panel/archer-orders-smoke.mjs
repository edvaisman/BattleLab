// Production-app Playwright smoke for Issue #144 (archer commander order vs actual execution).
// Launches Ridge 18100000 (Disciplined vs Balanced, all three variants, side0_4) on desktop (1280x800)
// and narrow phone (390x844, 320x600), verifies separated #live-map-orders and #m-archer-status
// wording, checks non-archer hiding and zero overflow, and captures visual evidence.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4289, strictPort: true },
});
const baseUrl = 'http://127.0.0.1:4289/';
const ridgeQuery =
  '?field=profiles-archers-v1&contest=points&mission=v3_contested_ridge&seed=18100000&generals=disciplined-v1.balanced-v1&view=map&group=side0_4';
const capturesDir = process.env.V3_CAPTURES;
if (capturesDir) mkdirSync(capturesDir, { recursive: true });

async function checkFits(page, selector) {
  const fit = await page.locator(selector).evaluate((el) => ({
    over: el.scrollWidth - el.clientWidth,
    winOver: document.documentElement.scrollWidth - innerWidth,
  }));
  assert.ok(fit.over <= 2 && fit.winOver <= 2, `${selector} horizontal overflow: ${JSON.stringify(fit)}`);
}

async function runViewport(browser, name, viewport, local) {
  const page = await browser.newPage({
    viewport,
    hasTouch: viewport.width <= 480,
    isMobile: viewport.width <= 480,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(45000);
  const tag = `${browser.browserType().name()}-${name}`;

  try {
    const rule = viewport.width === 390 ? 'repeat' : local ? 'once' : 'hold';
    const query = rule === 'hold' ? ridgeQuery : ridgeQuery.replace('archers-v1', 'archers-' + rule + '-v1');
    await page.goto(baseUrl + query + (local ? '&local' : ''));
    await page.waitForSelector('#live-map-dialog[open] #live-map-play', { timeout: 45000 });
    assert.equal(await page.textContent('#live-map-title'), {
      once: 'One push', repeat: 'Repeat push', hold: 'Hold back',
    }[rule]);
    await page.locator('#live-map-play').click();
    await page.waitForFunction(() => document.querySelector('#rewind-slider')?.valueAsNumber >= 40, undefined, {
      timeout: 45000,
    });
    await page.waitForFunction(
      () => /Ordered to /i.test(document.querySelector('#live-map-orders')?.textContent ?? ''),
      undefined,
      { timeout: 45000 },
    );

    const mapOrders = await page.textContent('#live-map-orders');
    assert.match(mapOrders, /Ordered to /i, `Expected intent wording on map, got: ${mapOrders}`);
    assert.match(mapOrders, /Arrows:\s*\d+/, `Expected arrows count on map, got: ${mapOrders}`);
    assert.match(mapOrders, /Inside:\s*\d+\/\d+/, `Expected inside count on map, got: ${mapOrders}`);
    assert.doesNotMatch(mapOrders, /inside.*inside/i, `Duplicate inside wording leaked: ${mapOrders}`);
    assert.doesNotMatch(mapOrders, /Now \d+ on the objective/, `Ambiguous phrasing leaked: ${mapOrders}`);
    await checkFits(page, '#live-map-dialog');

    if (capturesDir) {
      await page.screenshot({ path: `${capturesDir}/${tag}-map.png` });
    }

    // Open group inspector via the map Inspect button and confirm separated semantic rows.
    await page.locator('#live-map-inspect').click();
    await page.waitForSelector('#mission-panel[open] #m-archer-status:not([hidden])');
    const tickNow = await page.locator('#rewind-slider').evaluate((el) => el.valueAsNumber);
    const archerIndex = await page.inputValue('#m-group');
    const rows = await page.locator('#m-archer-status > div').evaluateAll((els) =>
      els.map((el) => [el.querySelector('dt')?.textContent ?? '', el.querySelector('dd')?.textContent ?? '']),
    );
    const labels = rows.map((r) => r[0]);
    for (const req of ['Ordered', 'Commander', 'Arrows', 'Inside objective', 'Doing now']) {
      assert.ok(labels.includes(req), `Missing ${req} row in #m-archer-status: ${JSON.stringify(rows)}`);
    }
    const issuerText = await page.textContent('#m-issuer');
    assert.match(issuerText, /Ordered to /i);
    assert.match(issuerText, /Inside:\s*\d+\/\d+/);
    await checkFits(page, '#mission-panel');

    if (capturesDir) {
      await page.locator('#m-archer-status').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${capturesDir}/${tag}-inspector.png` });
    }

    // Non-archer control: select a melee/non-archer group -> #m-archer-status hides.
    const nonArcherIndex = await page.locator('#m-group').evaluate((sel) => {
      const opt = [...sel.options].find((o) => !/archer|bow/i.test(o.textContent ?? ''));
      return opt ? opt.value : null;
    });
    if (nonArcherIndex !== null) {
      await page.selectOption('#m-group', nonArcherIndex);
      await page.waitForSelector('#m-archer-status', { state: 'hidden' });
    }

    // Reselect the exact foot archer group -> #m-archer-status returns cleanly.
    await page.selectOption('#m-group', archerIndex);
    await page.waitForSelector('#m-archer-status:not([hidden])');

    // Rewind to tick 0 via rewind slider -> no fabricated Observed motion delta on single frame.
    const slider = page.locator('#rewind-slider');
    await slider.fill('0');
    await slider.dispatchEvent('input');
    await slider.dispatchEvent('change');
    await page.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber === 0);
    const afterRewindRows = await page.locator('#m-archer-status dt').allTextContents();
    assert.ok(
      !afterRewindRows.includes('Observed motion'),
      `Stale Observed motion leaked after rewind: ${afterRewindRows}`,
    );

    assert.equal(errors.length, 0, `${tag} page errors: ${errors.join(' | ')}`);
    console.log(`${tag}: PASS (tick ${tickNow}, map="${mapOrders.slice(0, 96)}")`);
  } finally {
    await page.close();
  }
}

try {
  const useWebkit = process.argv.includes('--webkit');
  const browsers = process.argv.includes('--webkit-only') ? [webkit] : useWebkit ? [chromium, webkit] : [chromium];
  for (const engine of browsers) {
    const executablePath =
      engine === chromium ? process.env.CHROME_EXECUTABLE || process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH;
    const browser = await engine.launch({
      ...(executablePath ? { executablePath } : {}),
      args: engine === chromium ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
    });
    try {
      await runViewport(browser, 'desktop-1280', { width: 1280, height: 800 }, false);
      await runViewport(browser, 'phone-390', { width: 390, height: 844 }, false);
      await runViewport(browser, 'narrow-320', { width: 320, height: 600 }, true);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
