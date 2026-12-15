import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
const html = readFileSync(process.argv[2], 'utf8');
const current = process.argv.includes('--rule9');
const count = current ? 38 : 37;
for (const engine of [chromium, webkit]) {
  const b = await engine.launch({
    executablePath: engine === chromium ? process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH,
  });
  try {
    const errors = [];
    const p = await b.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      offline: true,
    });
    p.setDefaultTimeout(12000);
    p.on('request', (r) => errors.push(r.url().slice(0, 100)));
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 155));
    });
    await p.setContent(html);
    assert.deepEqual(errors, []);
    assert.equal(await p.locator('option').count(), count);
    assert.equal(await p.textContent('#clock'), current ? '1:00.00' : '6:57.90');
    assert.match(await p.locator('header span').textContent(), current ? /Rule 9/ : /Rule 8/);
    assert.equal(await p.textContent('#group'), 'West vanguard');
    assert.equal(await p.textContent('#count'), current ? '600' : '151');
    assert.equal(await p.textContent('#mean'), current ? '0.20' : '8.75');
    await p.tap('#largest');
    assert.match(await p.textContent('#picked'), /^Member /);
    await p.tap('#clear');
    assert.match(await p.textContent('#picked'), /^Tap /);
    await p.tap('#lines');
    assert.equal(await p.getAttribute('#lines', 'aria-pressed'), 'false');
    await p.tap('#next');
    assert.equal(await p.textContent('#group'), 'East vanguard');
    assert.equal(await p.textContent('#mean'), current ? '0.14' : '3.67');
    await p.tap('#prev');
    assert.equal(await p.textContent('#group'), 'West vanguard');
    await p.tap('#quick button:last-child');
    assert.equal(await p.textContent('#clock'), current ? '2:00.00' : '7:59.50');
    assert.equal(await p.textContent('#count'), current ? '390' : '138');
    if (current) {
      await p.tap('#largest');
      assert.match(await p.textContent('#picked'), /Nearest at place|No one within one unit/);
      await p.tap('#clear');
    }
    const click = await p.evaluate(() => {
      const c = document.querySelector('canvas'),
        box = c.getBoundingClientRect();
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 215 && data[i + 1] < 175 && data[i + 2] < 165) {
          return {
            x: (((i / 4) % c.width) * box.width) / c.width,
            y: (Math.floor(i / 4 / c.width) * box.height) / c.height,
          };
        }
    });
    assert(click);
    await p.tap('canvas', { position: click });
    assert.match(await p.textContent('#picked'), /^Member /);
    const results = await p.evaluate(() => {
      const s = document.getElementById('choose'),
        ids = [];
      const c = document.querySelector('canvas');
      for (const choice of s.options) {
        s.value = choice.value;
        s.dispatchEvent(new Event('change'));
        ids.push(
          [document.getElementById('clock').textContent, document.getElementById('group').textContent].join(
            '/',
          ),
        );
        const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        if (new Set(new Uint32Array(pixels.data.buffer)).size < 50)
          throw Error('No diagram at ' + choice.value);
      }
      return ids;
    });
    assert.equal(new Set(results).size, count);
    await p.tap('summary');
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [812, 375],
      [1024, 768],
      [1380, 900],
    ]) {
      await p.setViewportSize({ width, height });
      const size = await p.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
        return [
          innerWidth,
          document.documentElement.scrollWidth,
          Math.min(
            ...Array.from(
              document.querySelectorAll('button,select,summary'),
              (n) => n.getBoundingClientRect().height,
            ),
          ),
        ];
      });
      assert.equal(size[0], width);
      assert.equal(size[1], width);
      assert(size[2] >= 44);
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), b.version(), count, 'samples, 5 widths, canvas selection and controls OK');
  } finally {
    await b.close();
  }
}
