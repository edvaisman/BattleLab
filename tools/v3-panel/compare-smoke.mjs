import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const html = readFileSync(process.argv[2], 'utf8');
const space = process.argv.includes('--space');
const classic = space || process.argv.includes('--classic');
const read = (file) =>
  JSON.parse(
    readFileSync(new URL('../../benchmarks/v3/diagnostics/space/' + file + '.json', import.meta.url)),
  );
const matched = space ? read('matched') : undefined;
const recorded = space ? read('classic9') : undefined;
const groupCounts = space ? read('1000001').teams[0].matched : undefined;
const inside = (tick) => {
  const [a, b] = recorded.pictures.find((p) => p.tick === tick).inside;
  return 'Inside · ' + a.toLocaleString('en-US') + ' visitors · ' + b.toLocaleString('en-US') + ' garrison';
};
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
      ...(space
        ? [matched.left.meanError.toFixed(2), matched.right.meanError.toFixed(2)]
        : classic
          ? ['4.19', '3.44']
          : ['4.95', '3.72']),
    ]);
    assert.equal(await p.isVisible('#room'), space);
    assert.equal(await p.isVisible('#places'), space);
    assert.equal(await p.isVisible('#crowd'), space);
    if (space) {
      assert.equal(await p.textContent('#clock'), '1:00.00');
      assert.deepEqual(await p.locator('article h2').allTextContents(), ['Rule 8', 'Rule 9']);
      assert.deepEqual(await p.locator('#room-stats tr:nth-child(2) td').allTextContents(), [
        'Contested returns',
        ...groupCounts.map((a) => (100 * a.ally).toFixed(1) + '%'),
      ]);
      for (const side of [1, 0]) {
        await p.selectOption('#side', String(side));
        const saved = await p.textContent('#room-totals');
        for (const slice of ['approach', 'later', 'matched']) {
          await p.selectOption('#slice', slice);
          const paired = read('1000001').teams[side][slice];
          assert.deepEqual(await p.locator('#room-stats tr:nth-child(1) td').allTextContents(), [
            'Shared places',
            ...paired.map((a) => (100 * a.shared).toFixed(1) + '%'),
          ]);
          assert.equal(await p.textContent('#room-totals'), saved);
        }
      }
      assert.equal(await p.locator('#stills button').count(), 9);
      await p.tap('#room summary');
      assert.equal(await p.isVisible('#room details p:first-of-type'), true);
      for (const tick of [1200, 2400, 3600, 4800, 6000, 7200, 8358, 9590]) {
        const button = '[data-tick="' + tick + '"]';
        await p.tap(button);
        assert.equal(await p.inputValue('#seek'), String(tick));
        assert.equal(await p.getAttribute(button, 'aria-pressed'), 'true');
        assert.equal(await p.locator('.scores div').count(), 4);
        assert.equal(await p.locator('.scores div:first-child').last().textContent(), inside(tick));
        if (tick === 8358)
          assert.match(await p.locator('.scores').first().textContent(), /1,661 visitors · 2,614 garrison/);
        if (tick === 9590)
          assert.match(await p.locator('.scores').first().textContent(), /1,226 visitors · 2,248 garrison/);
      }
      await p.tap('[data-tick="2400"]');
      const snapshot = () => p.locator('.map').evaluateAll((nodes) => nodes.map((c) => c.toDataURL()));
      const bodies = await snapshot();
      await p.tap('#places');
      assert.equal(await p.getAttribute('#places', 'aria-pressed'), 'true');
      assert.match(await p.textContent('#legend'), /assigned places/);
      for (const [i, data] of (await snapshot()).entries())
        assert(data !== bodies[i], 'places should change both maps');
      for (const line of await p.locator('.space-line').allTextContents())
        assert.match(line, /places · \d+ shared · \d+ contested/);
      await p.tap('#places');
      assert.equal(await p.getAttribute('#places', 'aria-pressed'), 'false');
      const restored = await snapshot();
      assert(
        restored.every((image, i) => image === bodies[i]),
        'the people layer must round trip',
      );
      await p.tap('#crowd');
      assert.equal(await p.inputValue('#group'), '2');
      assert.equal(await p.getAttribute('#zoom', 'aria-pressed'), 'true');
      assert.equal(await p.getAttribute('#places', 'aria-pressed'), 'true');
      assert.match(await p.locator('.space-line').last().textContent(), /103 contested/);
      await p.tap('[data-tick="9590"]');
      await p.tap('#crowd');
      assert.equal(await p.inputValue('#group'), '10');
      assert.match(await p.locator('.space-line').last().textContent(), /2 contested/);
      await p.tap('#zoom');
      await p.tap('#places');
      await p.tap('[data-tick="groups"]');
      assert.equal(await p.isDisabled('#places'), true);
      assert.equal(await p.isDisabled('#crowd'), true);
      assert.deepEqual(await p.locator('.space-line').allTextContents(), ['', '']);
    } else if (classic) {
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
    await p.tap('details:has(#results) summary');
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
        await p.tap(space ? '[data-tick="2400"]' : '[data-tick="8358"]');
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
