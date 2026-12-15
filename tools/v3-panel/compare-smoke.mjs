import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const html = readFileSync(process.argv[2], 'utf8');
const classic = process.argv.includes('--classic');
for (const [engine, executablePath] of [
  [chromium, process.env.CHROMIUM_PATH],
  [webkit, process.env.WEBKIT_PATH],
]) {
  const b = await engine.launch({ executablePath });
  try {
    const p = await b.newPage({
      isMobile: true,
      hasTouch: true,
      offline: true,
      viewport: { width: 390, height: 830 },
    });
    p.setDefaultTimeout(14000);
    const errors = [];
    p.on('request', (r) => errors.push(r.url().slice(0, 60)));
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 140));
    });
    await p.setContent(html);
    assert.deepEqual(errors, []);
    assert.equal(await p.locator('#group option').count(), 21);
    assert.deepEqual(await p.locator('#stats tr:first-of-type td').allTextContents(), [
      'Mean distance',
      ...(classic ? ['4.19', '3.44'] : ['4.95', '3.72']),
    ]);
    if (classic) {
      assert.equal(await p.textContent('#clock'), '6:57.90');
      assert.deepEqual(await p.locator('article h2').allTextContents(), ['Rule 7', 'Rule 8']);
      assert.deepEqual(await p.locator('.scores div:first-child').allTextContents(), [
        'Inside · 2,117 visitors · 3,460 garrison',
        'Inside · 1,661 visitors · 2,614 garrison',
      ]);
      await p.tap('[data-tick="9590"]');
      assert.equal(await p.textContent('#clock'), '7:59.50');
      assert.match(await p.locator('.scores').first().textContent(), /2,210 visitors · 3,353 garrison/);
      await p.selectOption('#group', '15');
      assert.match(await p.locator('.intent').last().textContent(), /markers used/);
      for (const tick of [2400, 4800, 7200, 8358, 9590]) {
        await p.tap('[data-tick="' + tick + '"]');
        assert.equal(await p.inputValue('#seek'), String(tick));
        assert.equal(await p.getAttribute('[data-tick="' + tick + '"]', 'aria-pressed'), 'true');
        assert.equal(await p.locator('.scores div').count(), 4);
      }
      await p.tap('[data-tick="groups"]');
      assert.equal(await p.locator('.scores div').count(), 2);
    }
    await p.selectOption('#group', '6');
    await p.tap('#go');
    const origin = await p.inputValue('#seek');
    await p.tap('#next');
    assert.equal(Number(await p.inputValue('#seek')), Number(origin) + 20);
    await p.tap('#prev');
    assert.equal(await p.inputValue('#seek'), origin);
    await p.tap('#zoom');
    assert.equal(await p.getAttribute('#zoom', 'aria-pressed'), 'true');
    await p.tap('#play');
    await p.waitForFunction((v) => Number(document.querySelector('#seek').value) > Number(v), origin);
    await p.tap('#play');
    await p.tap('#plot');
    await p.tap('details:first-of-type summary');
    const checks = [];
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [812, 375],
      [1024, 768],
      [1380, 900],
    ]) {
      await p.setViewportSize({ width, height });
      if (classic) {
        await p.tap('[data-tick="8358"]');
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
        assert.equal(
          await p.evaluate(() =>
            Array.from(document.querySelectorAll('.map')).every((c) => {
              const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
              let white = 0,
                red = 0,
                blue = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i] > 230 && pixels[i + 1] > 230 && pixels[i + 2] > 230) white++;
                if (pixels[i] - pixels[i + 2] > 55) red++;
                if (pixels[i + 2] - pixels[i] > 55) blue++;
              }
              return white > 4 && red > 120 && blue > 120;
            }),
          ),
          true,
        );
        await p.tap('[data-tick="groups"]');
      }
      const measure = await p.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
        const colors = Array.from(document.querySelectorAll('canvas'), (c) => {
          const pix = c.getContext('2d').getImageData(0, 0, c.width, c.height);
          return new Set(new Uint32Array(pix.data.buffer)).size;
        });
        const short = Array.from(document.querySelectorAll('button,select,summary'))
          .filter((x) => x.clientWidth && x.getBoundingClientRect().height < 43)
          .map((x) => x.outerHTML.slice(0, 55));
        return { width: innerWidth, over: document.documentElement.scrollWidth - innerWidth, colors, short };
      });
      console.log(engine.name(), measure);
      assert.equal(measure.width, width);
      assert.equal(measure.over, 0);
      assert.deepEqual(measure.short, []);
      assert.equal(measure.colors.length, 3);
      assert.ok(measure.colors.every((n) => n > 45));
      checks.push(measure.width);
    }
    await p.tap('#results tr:nth-child(2) button');
    assert.equal(await p.inputValue('#group'), '1');
    await p.evaluate(() => {
      const seek = document.querySelector('#seek');
      seek.value = seek.max;
      seek.dispatchEvent(new Event('input'));
    });
    assert.equal(await p.textContent('#clock'), classic ? '8:00.00' : '7:48.95');
    assert.deepEqual(await p.locator('article .meta span').allTextContents(), [
      ...(classic ? ['Final 8:00.00', 'Final 8:00.00'] : ['Final 5:12.70', 'Final 7:48.95']),
    ]);
    assert.equal(await p.textContent('#play'), 'Replay');
    assert.deepEqual(errors, []);
    console.log(engine.name(), b.version(), checks, 'OK');
  } finally {
    await b.close();
  }
}
