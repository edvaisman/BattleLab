import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';

const source = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
mkdirSync(out, { recursive: true });
const pageData = readFileSync(source);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({
    executablePath: engine === chromium ? process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH,
  });
  try {
    for (const width of [390, 1280, 320, 768]) {
      const phone = width < 700;
      const local = engine === webkit && (width === 320 || width === 1280);
      const id = engine.name() + '-' + width;
      const p = await browser.newPage({
        viewport: { width, height: phone ? 844 : 960 },
        isMobile: phone,
        hasTouch: phone,
      });
      const press = (id) => (phone ? p.tap('#' + id) : p.click('#' + id));
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const home = local ? pathToFileURL(source).href : 'https://replay.invalid/relay-review.html';
      await p.route('**/*', (route) => {
        if (local && route.request().url().split('#')[0] === home) return route.continue();
        if (route.request().url().split('#')[0] === home)
          return route.fulfill({ body: pageData, contentType: 'text/html; charset=utf-8' });
        errors.push(route.request().url());
        return route.abort();
      });
      await p.goto(home);
      const counts = () => p.locator('.readout strong').allTextContents();
      const fit = async () =>
        assert.deepEqual(
          await p.evaluate(() =>
            Array.from(
              document.querySelectorAll(
                'html,body,.numbers,.identity,article,.readout,.mapstats,.time,.menu,button,.jumps,details,table,footer',
              ),
            )
              .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
              .map((e) => [e.id || e.className || e.tagName, e.scrollWidth, e.clientWidth]),
          ),
          [],
        );
      await p.screenshot({ path: join(out, id + '.png'), fullPage: true });
      assert.deepEqual(errors, []);
      assert.deepEqual(await counts(), ['15', '13', '7', '22']);
      await fit();
      await press('orders');
      assert.deepEqual(await counts(), ['0', '40', '0', '40']);
      await press('wide');
      assert.equal(await p.textContent('#wide'), 'Closer view');
      assert.deepEqual(await p.locator('.fold').allTextContents(), ['', '']);
      await press('move');
      assert.equal(await p.textContent('#clock'), '5 s');
      await press('wide');
      await press('capture');
      assert.deepEqual(await counts(), ['26', '0', '4', '13']);
      assert.equal(await p.textContent('#clock'), '82.35 s');
      assert(await p.isDisabled('#next'));
      assert.match(await p.textContent('#explain'), /233.4 s/);
      await press('hurt');
      assert.equal(await p.textContent('#caseId'), '40 v 40 · Start 31000002');
      assert.deepEqual(await counts(), ['0', '12', '25', '0']);
      await fit();
      await p.screenshot({ path: join(out, id + '-other.png') });
      await press('previous');
      assert.equal(await p.textContent('#clock'), '83 s');
      await press('next');
      await press('take');
      assert.deepEqual(await counts(), ['8', '24', '10', '9']);
      assert.equal(await p.locator('#strip i.current').getAttribute('title'), '31000002');
      await p.locator('#time').focus();
      await p.keyboard.press('Home');
      if ((await p.inputValue('#time')) !== '0') await press('orders');
      assert(await p.isDisabled('#previous'));
      await p.locator('summary').click();
      await fit();
      assert.equal(await p.locator('#strip i').count(), 40);
      assert.equal(await p.locator('[data-x=up]').count(), 11);
      assert.equal(await p.locator('[data-x=down]').count(), 13);
      assert.equal(
        await p.locator('a#play').getAttribute('href'),
        'https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?setup',
      );
      await p.goto(home + '#hurt');
      await p.reload();
      assert.equal(await p.getAttribute('#hurt', 'aria-pressed'), 'true');
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ engine: engine.name(), width, local, pass: true }));
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
