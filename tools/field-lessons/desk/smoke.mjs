/** Local browser test on the actual build under a prefixed static path.
 * Verify visible behavior, controls, responsive layouts and both endings. */
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright';
const folder = process.env.V3_CAPTURES;
if (folder) await mkdir(folder, { recursive: true });
const args = process.argv.slice(2),
  quick = args.includes('--quick'),
  peek = args.includes('--peek');
const widths = args
  .find((s) => s.startsWith('--widths='))
  ?.slice(9)
  .split(',')
  .map(Number) ?? [1280, 900, 768, 390, 320];
const site = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { host: '127.0.0.1', port: 0 },
});
const origin = 'http://127.0.0.1:' + site.httpServer.address().port;
const base = origin + '/BattleLab/';
async function run(browser, name) {
  const phone = name === 'webkit';
  const page = await browser.newPage({
    viewport: { width: phone ? 390 : 1280, height: phone ? 844 : 928 },
    hasTouch: phone,
    acceptDownloads: true,
  });
  const issues = [],
    start = Date.now();
  page.setDefaultTimeout(360000);
  page.on('pageerror', (e) => {
    console.log(e);
    issues.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 260));
  });
  page.on('request', (req) => {
    if (!req.url().startsWith(origin + '/') && !/^(blob:|data:)/.test(req.url()))
      issues.push('External request');
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) issues.push(r.status() + ' ' + r.url());
  });
  const shot = async (label) => {
    if (folder) await page.screenshot({ path: folder + '/' + name + '-' + label + '.png', fullPage: true });
  };
  const select = async (sel) => {
    const target = page.locator(sel);
    if (phone) await target.tap();
    else await target.click();
  };
  const visible = async (sel) => {
    await page.waitForSelector(sel + ', #restart:not([hidden])');
    if (await page.isVisible('#restart'))
      throw new Error('Rejected step ' + sel + ' · ' + (await page.textContent('#detail')));
  };
  const checked = async () => {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,body,main,.page-head,.layout,.atlas,.panel,.brief,.submit,nav,.bar,button,.attempts,#mapbar,#legend,#metrics,#inspector,footer,#options,#contents,#transport,.tabs,.tacticrow',
        ),
      ]
        .filter((e) => e.clientWidth > 0 && e.scrollWidth - e.clientWidth > 1)
        .map((e) => [e.id || e.className || e.tagName, e.scrollWidth, e.clientWidth]),
    );
    if (overflow.length) await shot('overflow-' + page.viewportSize().width);
    assert.deepEqual(overflow, [], name + ' ' + page.viewportSize().width + ' · ' + JSON.stringify(overflow));
    assert.deepEqual(issues, []);
  };
  const layouts = async (label) => {
    const initial = page.viewportSize();
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 740 ? 844 : 920 });
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      await shot(label + '-' + width);
      await checked();
    }
    await page.setViewportSize(initial);
    console.log(name, label, Date.now() - start, 'ms');
  };
  try {
    if (quick || peek) await page.goto(base + 'desk.html');
    else {
      await page.goto(base + '?setup');
      await select('#battle-launcher[open] #launch-desk');
    }
    await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
    assert.equal(await page.locator('#mission').textContent(), 'Contested Ridge');
    assert.match(await page.textContent('#command'), /Right Outriders/);
    assert.match(await page.textContent('#command'), /0:43.85/);
    assert.equal(await page.locator('#options-army button').count(), 6);
    assert.equal(await page.locator('.tabs button').count(), 3);
    assert.equal(await page.locator('#transport').isVisible(), false);
    assert.equal(await page.evaluate(() => !!document.querySelector('.scores,.attempt,.pairOrders')), false);
    assert(
      await page.evaluate(() => {
        const cv = document.querySelector('canvas');
        return (
          new Set(
            cv
              .getContext('2d')
              .getImageData(0, 0, cv.width, cv.height)
              .data.filter((_, i) => i % 4 === 0),
          ).size > 60
        );
      }),
    );
    await layouts('opening');
    await select('#army-5');
    await visible('#army-5[aria-pressed=true]');
    assert.match(await page.textContent('#purpose'), /Center Spears/);
    assert.equal(await page.locator('.work li').count(), 3);
    await layouts('reinforce');
    if (peek) return;
    await select('#help');
    await visible('dialog[open]');
    await checked();
    await select('.close');
    await select('[data-act="reports"]');
    await visible('dialog[open]');
    assert.match(await page.textContent('#contents'), /0:45/);
    await checked();
    await select('.close');
    await select('#slot-1');
    await visible('#slot-1[aria-pressed=true]');
    await select('#slot-2');
    const auto = await page.inputValue('#tactic');
    const option = await page
      .locator('#tactic option')
      .evaluateAll((opts, v) => opts.find((o) => o.value !== v)?.value, auto);
    assert(option);
    await page.selectOption('#tactic', option);
    await page.waitForFunction(() => document.getElementById('slot-2').textContent.includes('*'));
    await page.selectOption('#inspect', '1');
    await visible('#metrics');
    await checked();
    await select('#extent');
    await select('#extent');
    await select('#extent');
    await select('#reset');
    await visible('#army-4[aria-pressed=true]');
    await select('#army-5');
    await visible('#army-5[aria-pressed=true]');
    if (!quick) {
      await select('#send');
      await visible('#battle:not([hidden]) .history');
      assert.match(await page.textContent('.history'), /3 orders accepted/);
      await checked();
      await select('[data-act="review"]');
      await visible('dialog[open]');
      assert.match(await page.textContent('#contents'), /Reserve Wardens/);
      await select('.close');
      await select('#undo');
      await visible('#battle:not([hidden]) #army-5[aria-pressed=true]');
      assert.equal(await page.locator('.history').count(), 0);
      await page.selectOption('#advance', 'end');
      await select('#send');
      await visible('#battle:not([hidden]) #base');
      assert.match(await page.textContent('#mission'), /Victory/);
      assert.match(await page.textContent('.scores'), /813 casualties/);
      assert.match(await page.textContent('.scores'), /982 casualties/);
      await layouts('win');
      await select('#base');
      await visible('#battle:not([hidden]) #attempt-0');
      assert.match(await page.textContent('#attempt-0'), /Defeat/);
      assert.match(await page.textContent('#attempt-0'), /0–120/);
      assert.match(await page.textContent('#attempt-1'), /120–100/);
      assert.match(await page.textContent('.pairOrders'), /Left Wardens/);
      await select('#moments [data-id="1420"]');
      assert.match(await page.textContent('#mapclock'), /1:11/);
      await select('#attempt-1');
      assert.match(await page.textContent('#mapclock'), /1:11/);
      assert.match(await page.textContent('.history'), /Reinforce right/);
      await select('#switch-attempt');
      assert.match(await page.textContent('.history'), /Protect right/);
      await select('#switch-attempt');
      assert.match(await page.textContent('.history'), /Reinforce right/);
      await select('#play');
      await page.waitForFunction(() => Number(document.getElementById('scrub').value) > 106);
      await select('#play');
      await page.selectOption('#inspect', '17');
      assert.match(await page.textContent('#metrics'), /Heavy cavalry/);
      await layouts('compare');
      const [download] = await Promise.all([page.waitForEvent('download'), select('#share')]);
      const text = await readFile(await download.path(), 'utf8');
      assert.match(text, /Left Wardens/);
      assert.match(text, /Previous/);
      assert.match(text, /Latest/);
      await select('#another');
      await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
      assert.equal(await page.locator('.attempt,.pairOrders').count(), 0);
      assert.equal(await page.locator('#transport').isVisible(), false);
      assert.equal(await page.locator('#inspect option').count(), 11);
    }
    await select('#new');
    await visible('#options[open]');
    await checked();
    await page.selectOption('[name=field]', 'v3_mixed_crossing');
    await page.selectOption('[name=side]', '1');
    await page.selectOption('[name=start]', '20');
    await page.selectOption('[name=rival]', 'neural-v2');
    await page.fill('[name=seed]', '4567');
    await select('#choose [type=submit]');
    await visible('#battle:not([hidden]) #send');
    assert.match(await page.textContent('#mission'), /Mixed Crossing/);
    assert.match(await page.textContent('#mapclock'), /0:01/);
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.match(page.url(), /rival=neural-v2/);
    await layouts('crossing');
    await page.goto(base + 'desk.html?seed=0');
    await page.waitForSelector('#restart:not([hidden])');
    assert.match(await page.textContent('#detail'), /incomplete/);
    assert.deepEqual(issues, []);
    console.log(name, 'passed');
  } catch (e) {
    await shot('failed');
    throw e;
  } finally {
    await page.close();
  }
}
try {
  for (const engine of [chromium, webkit]) {
    const name = engine === chromium ? 'chromium' : 'webkit';
    if (
      (args.includes('--chromium') && name !== 'chromium') ||
      (args.includes('--webkit') && name !== 'webkit')
    )
      continue;
    const executablePath = engine === chromium ? process.env.CHROME_EXECUTABLE : process.env.WEBKIT_PATH;
    const browser = await engine.launch({
      ...(executablePath ? { executablePath } : {}),
      args:
        engine === chromium
          ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
          : [],
    });
    try {
      await run(browser, name);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((r) => site.httpServer.close(r));
}
