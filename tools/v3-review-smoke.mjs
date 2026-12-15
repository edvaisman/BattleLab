import { chromium, webkit } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export async function exercise(browser, html) {
  const errors = [],
    requests = [];
  const p = await browser.newPage({
    viewport: { width: 390, height: 830 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
    offline: true,
  });
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  p.on('request', (r) => {
    if (!r.url().startsWith('file:')) requests.push(r.url().slice(0, 100));
  });
  try {
    await p.setContent(html);
    await p.waitForFunction(() => document.querySelector('#group')?.options.length);
    const checks = [];
    for (const [width, height] of [
      [320, 568],
      [390, 810],
      [812, 375],
      [1024, 833],
      [1380, 900],
    ]) {
      await p.setViewportSize({ width, height });
      const v = await p.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const canvas = document.querySelector('#map');
        const a = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        const colors = new Set();
        for (let i = 0; i < a.length; i += 16) colors.add((a[i] << 16) + (a[i + 1] << 8) + a[i + 2]);
        return {
          width: innerWidth,
          over: document.documentElement.scrollWidth - innerWidth,
          colors: colors.size,
          short: [...document.querySelectorAll('button,select')]
            .filter((b) => b.offsetHeight < 40 || b.offsetWidth < 34)
            .map((b) => b.id),
        };
      });
      assert.ok(v.over <= 1 && v.width === width && v.colors > 10 && !v.short.length, JSON.stringify(v));
      checks.push(v);
    }
    await p.setViewportSize({ width: 390, height: 820 });
    const tap = (s) => p.locator(s).tap();
    const start = await p.locator('#seek').evaluate((e) => e.valueAsNumber);
    const end = await p.locator('#seek').evaluate((e) => Number(e.max));
    await tap('#play');
    await p.waitForFunction((t) => document.querySelector('#seek').valueAsNumber > t, start);
    if ((await p.textContent('#play')) === 'Pause') await tap('#play');
    await p.selectOption('#group', '1');
    await tap('#center');
    await tap('#out');
    await tap('#in');
    await tap('#fit');
    await tap('#paths');
    assert.equal(await p.getAttribute('#paths', 'aria-pressed'), 'false');
    await tap('#back');
    await tap('#next');
    await p.locator('#seek').evaluate((e) => {
      e.value = e.max;
      e.dispatchEvent(new Event('input'));
    });
    assert.equal(await p.textContent('#play'), 'Replay');
    const result = await p.textContent('#result');
    if (await p.locator('#list button').count()) await p.locator('#list button').first().tap();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    return { start, end, result, checks };
  } finally {
    await p.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).toString()) {
  for (const [name, engine, executablePath] of [
    ['chromium', chromium, process.env.CHROMIUM_PATH],
    ['webkit', webkit, process.env.WEBKIT_PATH],
  ]) {
    const b = await engine.launch({ executablePath });
    try {
      for (const f of process.argv.slice(2))
        console.log(name, f, JSON.stringify(await exercise(b, await readFile(f, 'utf8'))));
    } finally {
      await b.close();
    }
  }
}
