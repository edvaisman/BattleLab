/** Exercise the standalone report. No server or browser session is required. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
const [file, shots] = process.argv.slice(2);
assert(file);
for (const [engine, browserType, executablePath] of [
  ['chromium', chromium, process.env.CHROMIUM_PATH],
  ['webkit', webkit, process.env.WEBKIT_PATH],
]) {
  const browser = await browserType.launch({ headless: true, executablePath });
  try {
    for (const width of [1280, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => {
        if (!r.url().startsWith('file:')) errors.push('unexpected request');
      });
      await page.setContent(readFileSync(file, 'utf8'));
      assert.deepEqual(errors, []);
      const value = (sel) => page.locator(sel).textContent({ timeout: 3000 });
      const check = async () => {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        assert.deepEqual(errors, []);
      };
      await check();
      if (await page.locator('#renewal').count()) {
        assert.equal(await page.locator('#push-battle option').count(), 160);
        assert.match(await value('#once-troops'), /63 alive · 0 inside/);
        assert.match(await value('#repeat-troops'), /51 alive · 40 inside/);
        const link = async (arm) => new URL(await page.locator('#' + arm + '-game').getAttribute('href'));
        for (const arm of ['repeat', 'once']) {
          const u = await link(arm);
          assert.equal(u.pathname, '/archer-game.html');
          assert.equal(u.searchParams.get('field'), 'profiles-archers-' + arm + '-v1');
          assert.equal(u.searchParams.get('group'), 'side1_4');
          assert.equal(u.searchParams.get('generals'), 'balanced-v1.disciplined-v1');
          assert.equal(u.searchParams.get('seed'), '18120000');
        }
        await page.locator('#ridge-example').click();
        assert.equal(await value('#once-score'), 'Balanced wins · 54–77');
        assert.equal(await value('#repeat-score'), 'Disciplined wins · 112–72');
        assert.equal((await link('repeat')).searchParams.get('seed'), '18100003');
        assert.equal((await link('once')).searchParams.get('group'), 'side0_4');
        await page.locator('#renewal summary').click();
        await check();
        await page.locator('#push-battle').selectOption('0');
        assert.match(await value('#push-event'), /same result/);
        assert.equal(await value('#once-troops'), '');
        await page.locator('#valley-example').click();
        await page.locator('#renewal summary').click();
        if (shots) await page.locator('#renewal').screenshot({ path: join(shots, engine + '-push-' + width + '.png') });
        await page.evaluate(() => scrollTo(0, 0));
        await check();
      } else assert.notEqual(process.env.PUSH_REPORT, '1');
      assert.equal(await value('#count0'), '21 of 113 inside');
      assert.equal(await value('#count1'), '113 of 113 inside');
      assert.equal(await page.locator('.map svg').count(), 2);
      assert.deepEqual(await page.locator('.outcome').allTextContents(), [
        'Balanced wins · 104–62',
        'Wellington wins · 116–84',
      ]);
      if (width === 1280 && engine === 'chromium' && process.env.REPORT_PDF) {
        await page.pdf({ path: process.env.REPORT_PDF, printBackground: true, preferCSSPageSize: true });
      }
      if (shots) await page.screenshot({ path: join(shots, engine + '-' + width + '.png'), fullPage: true });
      if (await page.locator('#showDepth').count()) {
        await page.locator('#showDepth').click();
        assert.equal(await value('#time'), '326.6 s');
        assert.equal(await value('#count0'), '83 of 113 inside');
        assert.equal(await value('#count1'), '112 of 112 inside');
        assert.match(await value('#takeaway'), /554/);
        assert.equal(await page.locator('#depthRows tr').count(), 6);
        await page.locator('[data-t="8400"]').click();
        assert.equal(await value('#score0'), 'Score 77–90');
        await page.locator('#keyTime').click();
        assert.equal(await value('#time'), '326.6 s');
        await check();
        if (shots) await page.screenshot({ path: join(shots, engine + '-' + width + '-depth.png') });
        await page.locator('#showHold').click();
        assert.equal(await value('#time'), '307.45 s');
      } else assert.equal(process.env.PARTIAL, '1');
      await page.locator('#play').click();
      assert.equal(await page.locator('#play').getAttribute('aria-pressed'), 'true');
      if (width === 1280) {
        await page.locator('[data-t="6319"].current').waitFor({ timeout: 15000 });
        assert.equal(await page.locator('#play').getAttribute('aria-pressed'), 'false');
      }
      await page.locator('[data-t="5920"]').click();
      assert.equal(await page.locator('#play').getAttribute('aria-pressed'), 'false');
      assert.equal(await value('#count1'), '9 of 113 inside');
      await page.locator('#next').click();
      assert.notEqual(await value('#time'), '296 s');
      await page.locator('#prev').click();
      assert.equal(await value('#time'), '296 s');
      await page.locator('[data-t="8400"]').click();
      assert.equal(await value('#score1'), 'Score 116–84');
      assert.equal(await value('#score0'), 'Score 62–104');
      for (const [m, s] of [
        [0, '120 – 41'],
        [3, '120 – 80'],
        [12, '120 – 41'],
        [15, '62 – 104'],
      ]) {
        await page.locator('[data-mask="' + m + '"]').click();
        assert.equal(await value('#scoreline'), s);
      }
      await page.locator('[data-bit="0"]').click();
      assert.equal(await value('#scoreline'), '90 – 87');
      if (!(await page.locator('#trials').count())) {
        assert.equal(process.env.PARTIAL, '1');
        assert.equal(await page.locator('.chain>div').count(), 5);
        await check();
        console.log(engine, width, 'single battle replay passed');
        await page.close();
        continue;
      }
      if (process.env.PARTIAL !== '1') {
        assert.equal(await page.locator('#maps-summary tr').count(), 4);
        assert.equal(await page.locator('#repeat-summary tr').count(), 2);
        assert.match(await value('#which-set'), /^160 starts/);
        assert.equal(await page.locator('#policy-rows tr').count(), 4);
        await page.locator('[data-block="repeat"]').click();
        assert.match(await value('#which-set'), /^80 starts/);
      }
      await page.locator('#changes').uncheck();
      const starts = await page.locator('#result-list tr').count();
      if (process.env.PARTIAL !== '1') assert.equal(starts, 320);
      await page.locator('#terrain').selectOption('Ridge');
      await page.locator('#general').selectOption('Balanced');
      if (await page.locator('#batch').isVisible()) await page.locator('#batch').selectOption('first');
      if (starts === 80) {
        assert.equal(await page.locator('#result-list tr').count(), 8);
        assert.equal(await page.locator('#result-list a').count(), 16);
        assert.equal(await page.locator('#maps-summary tr').count(), 1);
        assert.match(await value('#which-set'), /^20 starts/);
        assert.equal(await page.locator('#policy-rows tr').count(), 4);
        assert.equal(await page.locator('#batch').isVisible(), false);
        for (const [id, rule] of [
          ['hold-game', 'profiles-archers-v1'],
          ['original-game', 'profiles-v8'],
        ]) {
          const url = new URL(await page.locator('#' + id).getAttribute('href'));
          assert.equal(url.pathname, '/archer-game.html');
          assert.equal(url.searchParams.get('field'), rule);
          assert.equal(url.searchParams.get('seed'), '18100000');
        }
      }
      if (process.env.PARTIAL !== '1') assert.equal(await page.locator('#result-list tr').count(), 8);
      await check();
      console.log(engine, width, starts, 'starts, order, score, subsets, filters and page width passed');
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
