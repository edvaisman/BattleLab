import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { chromium, webkit } from 'playwright';

const file = resolve(process.argv[2]),
  captures = resolve(process.argv[3]);
mkdirSync(captures, { recursive: true });
const bytes = readFileSync(file);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : { executablePath: process.env.CHROMIUM_PATH },
  );
  try {
    for (const width of [1280, 390, 320, 768]) {
      const raw = engine === webkit && width !== 768;
      const url = raw ? pathToFileURL(file).href : 'http://127.0.0.1:4289/ridge-orders.html';
      const page = await browser.newPage({
        viewport: { width, height: width >= 700 ? 930 : 844 },
        hasTouch: width < 700,
        isMobile: width < 700,
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route(/^https?:/, (route) => {
        if (route.request().url() === url)
          return route.fulfill({ body: bytes, contentType: 'text/html; charset=utf-8' });
        errors.push(route.request().url());
        return route.abort();
      });
      page.setDefaultTimeout(7000);
      const press = (selector) => (width < 700 ? page.tap(selector) : page.click(selector));
      const fit = () =>
        page.evaluate(() =>
          Math.max(
            document.documentElement.scrollWidth - window.innerWidth,
            ...Array.from(
              document.querySelectorAll(
                'article, .comparison, #games, .tools, #fields, table, .tabs, .control, main',
              ),
            ).map((el) => el.scrollWidth - el.clientWidth),
          ),
        );
      const name = engine.name() + '-' + width;
      const shot = async (tag) => page.screenshot({ path: join(captures, name + '-' + tag + '.png') });
      try {
        await page.goto(url);
        assert.deepEqual(errors, []);
        const pages = await page.locator('#gamesBody a').evaluateAll((links) => links.map((a) => a.href));
        assert.equal(new Set(pages).size, 10);
        for (const link of pages) {
          const u = new URL(link);
          assert(u.pathname.endsWith(raw ? '/BattleLab-Matchups.html' : '/matchups.html'));
          assert.equal(u.searchParams.get('field'), 'profiles-v4');
          assert.equal(u.searchParams.get('seed'), '8952000');
          assert.equal(u.searchParams.get('view'), 'map');
          assert.match(u.searchParams.get('generals'), /neural-v2/);
        }
        assert.equal(await page.inputValue('#focus'), '18');
        assert.equal(await page.textContent('#clock'), '0:41');
        assert.equal(await page.locator('#focus option').count(), 20);
        assert.deepEqual(await page.locator('.job').allTextContents(), [
          'Center command · Shield line',
          'Right command · Shield line',
        ]);
        assert((await fit()) <= 1);
        assert(
          await page
            .locator('canvas')
            .evaluateAll((nodes) =>
              nodes.every((c) => c.width > 120 && c.height > 90 && c.toDataURL().length > 3000),
            ),
        );
        await shot('start');
        await press('#play');
        await page.waitForFunction(() => document.querySelector('#clock').textContent !== '0:41');
        await press('#play');
        await press('#back');
        await press('#next');
        assert.equal(await page.textContent('#clock'), '0:46');
        await press('#jumps button:nth-child(3)');
        assert.equal(await page.textContent('#clock'), '2:41');
        assert.deepEqual(await page.locator('.score').allTextContents(), ['0–59', '24–17']);
        await shot('lead');
        await page.selectOption('#focus', '16');
        assert.match(
          await page.locator('canvas').first().getAttribute('aria-label'),
          /Indigo Right Outriders/,
        );
        await press('#jumps button:nth-child(4)');
        assert.deepEqual(await page.locator('.score').allTextContents(), ['0–120', '120–17']);
        await press('#balanced');
        assert.equal(await page.inputValue('#focus'), '1');
        assert.equal(await page.textContent('#clock'), '0:51');
        await press('#jumps button:nth-child(2)');
        const reads = await page.locator('.read').allTextContents();
        assert.match(reads[0], /0 inside/);
        assert.match(reads[1], /128 inside/);
        await press('#jumps button:nth-child(4)');
        assert.deepEqual(await page.locator('.score').allTextContents(), ['111–113', '108–120']);
        assert((await fit()) <= 1);
        await page.locator('details summary').click();
        assert((await fit()) <= 1);
        await page.locator('#games').screenshot({ path: join(captures, name + '-all.png') });
        await press('#daring');
        assert.equal(await page.inputValue('#focus'), '18');
        assert.deepEqual(errors, []);
        console.log(
          name,
          raw ? 'file' : 'hosted',
          '10 links, two matched decisions, all scores and formation selection',
        );
      } catch (e) {
        console.error(name, await fit(), errors);
        await shot('error');
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
