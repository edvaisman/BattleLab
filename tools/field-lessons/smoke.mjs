// Production bundle. Test sync, all legal alternatives, results and real player links.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright';
import { battles, names, seat } from './notes.mjs';
const rows = JSON.parse(await readFile(new URL('./examples.json', import.meta.url)));
const folder = process.env.V3_CAPTURES;
if (folder) await mkdir(folder, { recursive: true });
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { port: 0, host: '127.0.0.1' },
});
const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/BattleLab/';
const quick = process.argv.includes('--quick');

async function run(browser, engine, width) {
  const name = engine + '-' + width;
  const page = await browser.newPage({
    viewport: { width, height: width > 620 ? 915 : 844 },
    hasTouch: width < 620,
  });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().endsWith('favicon.ico'))
      errors.push(res.status() + ' ' + res.url());
  });
  const shot = async (suffix) => {
    if (folder) await page.screenshot({ path: folder + '/' + name + '-' + suffix + '.png', fullPage: true });
  };
  const fit = async () => {
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('body,.stage,.order,.board,.metric,.transport,button,.compare>div')]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className || el.id, el.scrollWidth, el.clientWidth]),
    );
    assert.deepEqual(bad, [], name + ' overflow ' + JSON.stringify(bad));
  };
  const wait = async () => page.waitForSelector('#review:not([hidden]):not([aria-busy])');
  try {
    if (quick || width < 390) await page.goto(base + 'orders.html');
    else {
      await page.goto(base);
      await page.click('#battle-launcher[open] #launch-orders');
    }
    await wait();
    await shot('first');
    await fit();
    const [a, b] = await page.locator('canvas').evaluateAll((list) => list.map((c) => c.toDataURL().length));
    assert(a > 5000 && b > 5000);
    await page.click('#zoom');
    await page.click('#moments button:nth-child(3)');
    await shot('reply');
    assert.match(await page.textContent('#heading'), /Daring/);
    await page.click('#zoom');
    await page.click('#moments button:first-child');
    assert.equal(await page.textContent('#one .time'), '0:36');
    await page.click('#back');
    assert.equal(await page.textContent('#one .time'), '0:35');
    await page.click('#forward');
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('#one .time').textContent !== '0:36');
    await page.click('#play');
    await page.selectOption('#group', '13');
    assert.match(await page.textContent('#one .work'), /Archer/);
    const links = new Set();
    for (const [i, [key, scenario]] of Object.entries(battles).entries()) {
      if (i > 0) {
        await page.selectOption('#battle', key);
        await page.waitForFunction(
          (seed) => document.querySelector('#seed')?.textContent?.includes('Seed ' + seed + ' '),
          rows[i].seed,
        );
      }
      await wait();
      const row = rows[i],
        actual = row.branches[row.decision.selected];
      assert.equal(await page.textContent('#picked'), names[actual.label]);
      assert.equal(await page.locator('#alternate').inputValue(), scenario.alt);
      const href = await page.getAttribute('#live', 'href');
      assert(href.startsWith(base + '?') && href.includes('view=map'));
      links.add(href);
      await fit();
      for (const arm of row.branches.filter((b) => b !== actual)) {
        if (arm.label !== (await page.locator('#alternate').inputValue())) {
          await page.selectOption('#alternate', arm.label);
          await page.waitForFunction(
            (text) => document.querySelector('#alternative h3')?.textContent === text,
            names[arm.label],
          );
          await wait();
        }
        await page.click('#moments button:last-child');
        for (const [j, b] of [actual, arm].entries()) {
          const board = page.locator(j ? '#two' : '#one');
          assert.equal(await board.locator('.end').textContent(), seat(b.winner) + ' wins');
          const scores = await board.locator('.metric:first-child span[aria-label]').allTextContents();
          assert.deepEqual(
            scores,
            [row.seat, 1 - row.seat].map((s) => String(Math.floor(b.points[s] / 20))),
          );
        }
        await fit();
        if (arm.label === scenario.alt) await shot(key + '-finish');
      }
      await page.click('#moments button:first-child');
      if (i === 3) assert.match(await page.textContent('#heading'), /soldiers/);
    }
    assert.equal(links.size, 4);
    if (!quick && width >= 390) {
      for (const href of links) {
        await page.goto(href);
        await page.waitForSelector('#live-map-dialog[open] #live-map-play', { timeout: 60000 });
        assert.equal(await page.locator('.graphics-help').count(), 0);
        assert(!(await page.locator('#battle-launcher').isVisible()));
        await page.click('#live-map-play');
        await page.waitForFunction(() =>
          document.querySelector('#live-map-play').textContent.toLowerCase().includes('pause'),
        );
        await page.click('#live-map-play');
        if (href.includes('9410000')) await shot('player');
      }
    }
    assert.deepEqual(errors, []);
    console.log(name, 'passed', quick ? 'review' : 'review and links');
  } finally {
    await page.close();
  }
}
try {
  for (const engine of process.argv.includes('--webkit') ? [chromium, webkit] : [chromium]) {
    const executablePath = engine === chromium ? process.env.CHROME_EXECUTABLE : process.env.WEBKIT_PATH;
    const browser = await engine.launch({
      ...(executablePath ? { executablePath } : {}),
      args:
        engine === chromium
          ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
          : [],
    });
    try {
      for (const w of [1280, 390, 320]) await run(browser, engine === chromium ? 'chromium' : 'webkit', w);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => server.httpServer.close(resolve));
}
