import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [report, screenshots] = process.argv.slice(2);
assert(report, 'Pass a generated report path');
for (const engine of [chromium, webkit]) {
  const chromiumUI = engine === chromium;
  const b = await engine.launch({
    executablePath: chromiumUI ? process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH,
    args: chromiumUI ? ['--disable-gpu'] : [],
    timeout: 120000,
  });
  try {
    for (const width of chromiumUI ? [1280, 390, 320] : [390, 1024]) {
      const page = await b.newPage({
        viewport: { width, height: 1024 },
        acceptDownloads: true,
        hasTouch: width < 600,
      });
      page.setDefaultTimeout(100000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => {
        if (!/^(file|blob):/.test(r.url())) errors.push('external resource');
      });
      await page.setContent(readFileSync(report, 'utf8'));
      if (errors.length || (await page.textContent('#problem')))
        throw new Error(errors.join(' ') + (await page.textContent('#problem')));
      const pick = async (id) => {
        await page.selectOption('#case', String(id));
        await page.waitForFunction(
          (n) => document.querySelector('#viewer').getAttribute('aria-busy') === 'false' && d.index === n,
          id,
        );
        assert.equal(await page.textContent('#problem'), '');
        assert.deepEqual(errors, []);
        assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), 'overflow ' + width);
        assert(
          await page.evaluate(() =>
            [-1, 1]
              .map((_, i) => document.querySelector('#a' + i))
              .every((c) => c.width >= 100 && c.height >= 140),
          ),
        );
        assert.equal(await page.locator('.loss').count(), 1);
        assert.equal(await page.locator('#counts tbody tr').count(), 3);
        assert(await page.evaluate(() => affected.length > 0 && affected.includes(unit)));
      };
      const click = async (id) => (width < 600 ? page.tap('#' + id) : page.click('#' + id));
      for (const id of width === 320 ? [37, 101] : [37, 38, 61, 188, 101, 123]) {
        await pick(id);
        await page.evaluate(() => scrollTo(0, 0));
        if (screenshots && (id === 37 || id === 101) && width !== 320)
          await page.screenshot({
            path: screenshots + '/' + (chromiumUI ? 'cr' : 'wk') + width + '-' + id + '.png',
          });
        await click('before');
        assert(await page.evaluate(() => time === d.tick - 1));
        await click('order');
        assert(await page.evaluate(() => time === d.tick));
        for (const mark of ['first', 'gap', 'fire', 'battle', 'lead']) {
          if (await page.isVisible('#' + mark)) {
            await click(mark);
            assert(await page.evaluate(() => d.arms.every((a) => timeline(a.frames, time).tick === time)));
          }
        }
        await click('finish');
        assert(await page.evaluate(() => time === end));
        await click('start');
        if (id === 37) {
          await click('play');
          await page.waitForFunction(() => time > 3);
          await click('play');
          assert(await page.evaluate(() => !playing));
          await click('zoom');
          await click('target');
          await click('zoom');
          await click('target');
          await page.selectOption('#formation', { index: 0 });
          await page.locator('summary').click();
          assert(await page.locator('#decisions').isVisible());
          await page.locator('summary').click();
        }
      }
      const event = page.waitForEvent('download');
      await click('csv');
      const dl = await event;
      const csv = readFileSync(await dl.path(), 'utf8');
      assert.equal(csv.trim().split('\n').length, 976);
      assert.deepEqual(errors, []);
      console.log(engine.name(), width, 'OK', dl.suggestedFilename());
      await page.close();
    }
  } finally {
    await b.close();
  }
}
