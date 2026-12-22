/** Exercise the actual private build without navigating to the hosted site. */
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright';
import { keys, fields } from './fields.mjs';
const folder = process.env.V3_CAPTURES;
if (folder) await mkdir(folder, { recursive: true });
const site = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { host: '127.0.0.1', port: 0 },
});
const base = 'http://127.0.0.1:' + site.httpServer.address().port + '/BattleLab/';
const brief = '#briefing:not([hidden])',
  results = '#reveal:not([hidden])';
const quick = process.argv.includes('--quick');
const widths = process.argv
  .find((s) => s.startsWith('--widths='))
  ?.slice(9)
  .split(',')
  .map(Number) ?? [1280, 390, 320];
const expected = async (key) =>
  JSON.parse(gunzipSync(await readFile('apps/web/dist/orders-v1/' + key + '.bin')));
async function exercise(engine, kind, width) {
  const id = kind + '-' + width;
  const page = await engine.newPage({
    viewport: { width, height: width < 740 ? 844 : 915 },
    hasTouch: width < 740,
  });
  page.setDefaultTimeout(60000);
  const errors = [],
    assets = [],
    links = [];
  page.on('request', (r) => {
    if (r.url().endsWith('.bin')) assets.push(r.url().split('/').at(-1));
  });
  page.on('pageerror', (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) errors.push(r.status() + ' ' + r.url());
  });
  page.on('console', (m) => {
    if (m.type() === 'warning' && m.text().includes('Could not read')) console.log(m.text());
  });
  const shot = async (label) => {
    if (folder) await page.screenshot({ path: folder + '/' + id + '-' + label + '.png', fullPage: true });
  };
  const fits = async () => {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,body,.layout,header,.board,.debrief,.brief,.progress,button,table,td,.follow,#dispatch,#issued,#issued>div,#movement,#scoreNow,#paths,.transport,#moments',
        ),
      ]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.id || e.className || e.tagName, e.scrollWidth, e.clientWidth]),
    );
    if (overflow.length) {
      const context = await page.evaluate(() => [
        location.hash,
        document.getElementById('unit').value,
        document.getElementById('elapsed').textContent,
      ]);
      console.log(id, context, overflow);
      await shot('overflow');
    }
    assert.deepEqual(overflow, [], id + ' overflow ' + JSON.stringify(overflow));
  };
  const wait = async (step) => {
    await page.waitForSelector(step + ', #retry:not([hidden])');
    assert(!(await page.locator('#retry').isVisible()), id + ' failed loading ' + page.url());
  };
  try {
    if (!quick && width === 1280) {
      await page.goto(base + '?setup');
      await page.click('#battle-launcher[open] #launch-challenge');
    } else await page.goto(base + 'challenge.html');
    await wait(brief);
    assert.deepEqual(assets, ['flank-intent.bin']);
    assert.equal(await page.locator('#rows tr').count(), 0);
    await shot('first');
    await fits();
    const sequence = quick ? [keys[0]] : keys;
    for (const [j, key] of sequence.entries()) {
      if (j) {
        const seen = assets.length;
        await page.click(width > 740 ? '#next' : '#lower');
        await page.waitForFunction((k) => location.hash === '#' + k, key);
        await wait(brief);
        assert.deepEqual(assets.slice(seen), [key + '-intent.bin']);
      }
      const spec = fields[key];
      assert.equal(await page.textContent('#headline'), spec.title);
      assert(await page.locator('#reveal').isHidden());
      assert.equal(await page.inputValue('#case'), key);
      assert.equal(await page.locator('#rows tr').count(), 0);
      assert.equal(await page.textContent('#story'), '');
      assert.equal(await page.textContent('#issued'), '');
      const msg = await page.textContent('#signal');
      await page.selectOption('#inspect', { index: 1 });
      assert.match(await page.textContent('#readout'), /troops/);
      assert.equal(await page.textContent('#signal'), msg);
      await page.selectOption('#inspect', { index: 0 });
      assert(!(await page.locator('#readout').isVisible()));
      await fits();
      if (key === 'turn' || key === 'valley46') await shot(key);
      const i = (j + Number(width === 390)) % 2;
      if (width < 740) await page.locator('.choice').nth(i).tap();
      else await page.locator('.choice').nth(i).press('Enter');
      await wait(results);
      assert.equal(await page.locator('#rows tr').count(), 2);
      const record = await expected(key);
      for (const [row, k] of [i, 1 - i].entries()) {
        const [order, name] = spec.options[k];
        const f = spec.local ? record.branches.find((b) => b.label === order) : record.branches[order];
        const cells = await page.locator('#rows tr').nth(row).locator('td').allTextContents();
        assert.ok(cells[0].startsWith(name));
        assert.equal(cells[1], f.points[spec.seat] / 20 + ' / ' + f.points[1 - spec.seat] / 20);
        assert.equal(Number(cells[2].replaceAll(',', '')), f.losses[spec.seat]);
        await page.locator('#paths button').nth(row).click();
        assert.equal(await page.locator('#paths button').nth(row).getAttribute('aria-pressed'), 'true');
        const t0 = await page.inputValue('#scrub');
        if (j === 0 && row === 0) {
          await shot('reveal');
          await page.click('#play');
          await page.waitForFunction(
            (start) => Number(document.querySelector('#scrub').value) > start,
            Number(t0),
          );
          await page.click('#play');
          await page.click('#speed');
          assert.equal(await page.textContent('#speed'), '16×');
          await page.selectOption('#unit', { index: 4 });
        }
        await page.locator('#moments button').last().click();
        assert.equal(await page.inputValue('#scrub'), String(f.ticks));
        assert(await page.locator('#finished').isVisible());
        await page.locator('#moments button').first().click();
        assert.equal(await page.inputValue('#scrub'), String(spec.tick));
        assert(!(await page.locator('#finished').isVisible()));
        assert(await page.locator('#dispatch[open]').isVisible());
        const assigned = page.locator('#issued .own button').first();
        assert.equal(await assigned.getAttribute('data-index'), await page.inputValue('#unit'));
        if (row === 0) {
          const rival = page.locator('#moments button').filter({ hasText: 'Enemy orders' });
          if (await rival.count()) {
            await rival.click();
            const button = page.locator('#issued .opponent button').first();
            if (await button.count()) {
              await button.click();
              assert.equal(await button.getAttribute('data-index'), await page.inputValue('#unit'));
            }
            if (!j) await shot('reply');
          }
        }
        await fits();
      }
      if (!spec.lab) {
        const link = await page.getAttribute('#live', 'href');
        assert(link.startsWith('./?') && link === record.live);
        links.push(new URL(link, base).href);
      } else assert(!(await page.locator('#live').isVisible()));
      await page.click('.debrief summary');
      assert((await page.textContent('#original')).length > 32);
      if (j === 0) {
        await page.click('#again');
        await wait(brief);
        await page
          .locator('.choice')
          .nth(1 - i)
          .click();
        await wait(results);
      }
    }
    if (!quick) {
      await page.click(width > 740 ? '#next' : '#lower');
      await page.waitForSelector('#recap:not([hidden])');
      assert.equal(await page.locator('#picks button').count(), keys.length);
      assert.equal(await page.inputValue('#case'), '');
      await shot('recap');
      await fits();
      await page.click('#restart');
      await wait(brief);
      await page.selectOption('#case', keys.at(-1));
      await page.waitForFunction(
        (t) => document.getElementById('headline').textContent === t,
        fields[keys.at(-1)].title,
      );
      await wait(brief);
      await page.goBack();
      await wait(brief);
      assert.equal(await page.inputValue('#case'), keys[0]);
      // Only a full-size viewport needs to re-run the Worker links.
      if (width === 1280)
        for (const link of links) {
          await page.goto(link);
          await page.waitForSelector('#live-map-dialog[open] #live-map-play');
          await page.click('#live-map-play');
          await page.waitForFunction(() =>
            document.querySelector('#live-map-play').textContent.toLowerCase().includes('pause'),
          );
          await page.click('#live-map-play');
          assert(!(await page.locator('#battle-launcher').isVisible()));
        }
    }
    assert.deepEqual(errors, []);
    console.log('Verified', id, sequence.length, 'decisions', links.length, 'links');
  } finally {
    await page.close();
  }
}
try {
  for (const type of process.argv.includes('--safari')
    ? [webkit]
    : process.argv.includes('--webkit')
      ? [chromium, webkit]
      : [chromium]) {
    const executablePath = type === chromium ? process.env.CHROME_EXECUTABLE : process.env.WEBKIT_PATH;
    const browser = await type.launch({
      ...(executablePath ? { executablePath } : {}),
      args:
        type === chromium ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
    });
    try {
      for (const width of widths) await exercise(browser, type === chromium ? 'chromium' : 'webkit', width);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => site.httpServer.close(resolve));
}
