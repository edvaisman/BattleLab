import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

export async function checkBriefing(browser, url) {
  const p = await browser.newPage({ viewport: { width: 1152, height: 720 }, hasTouch: true });
  p.setDefaultTimeout(45000);
  const errors = [];
  p.on('pageerror', (err) => errors.push(err.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
  });
  try {
    await p.goto(url);
    await p.waitForFunction(() => document.querySelector('#brief-count-0')?.textContent === '1,220');
    assert.equal(await p.textContent('#share-0'), '53%');
    assert.equal(await p.textContent('#share-1'), '47%');
    assert.equal(await p.inputValue('#general-0'), 'Original');
    await p.locator('#brief-compare').click();
    assert.match(await p.innerText('#breakdown-0'), /157,300 HP/);
    await p.locator('#brief-breakdown').click();
    await p.selectOption('#general-0', 'Daring');
    await p.selectOption('#general-1', 'Cautious');
    assert.equal(await p.textContent('#brief-headline-0'), 'Opening rush');
    assert.equal(await p.textContent('#brief-headline-1'), 'Wait, then advance');
    assert.match(await p.textContent('.formation-row.selected'), /charge/);
    await p.check('#pin-formation');
    assert.match(await p.textContent('.formation-row.selected'), /advance/);
    await p.uncheck('#pin-formation');
    await p.click('#tune-0');
    await p.focus('#aggression-0');
    await p.keyboard.press('ArrowLeft');
    assert.equal(await p.inputValue('#general-0'), 'Custom');
    assert.equal(await p.inputValue('#aggression-0'), '94');
    await p.click('[data-tab="left-io"]');
    const download = p.waitForEvent('download');
    await p.click('#export-scenario-btn');
    const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.equal(saved.commanders.sides[0].aggression, 94);
    assert.equal(saved.commanders.sides[1].discipline, 85);
    assert.equal(saved.formations[0].stance, 'advance', 'Export must preserve the authored opening');
    await p.click('#brief-restore');
    assert.equal(await p.inputValue('#general-0'), 'Original');
    assert.equal(await p.inputValue('#general-1'), 'Original');
    await p.setInputFiles('#import-file-input', {
      name: 'restored.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(saved)),
    });
    await p.waitForFunction(() => document.querySelector('#general-0').value === 'Custom');
    assert.equal(await p.inputValue('#aggression-0'), '94');
    const boxes = [];
    for (const [width, height] of [
      [1440, 810],
      [1152, 720],
      [1024, 740],
      [951, 601],
      [768, 760],
      [390, 780],
      [320, 568],
      [812, 375],
    ]) {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const metrics = await p.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const box = rect('#briefing');
        const overflow = [
          ...document.querySelectorAll('#briefing,#briefing select,#briefing button,#briefing input'),
        ]
          .filter(
            (node) =>
              node.getBoundingClientRect().width &&
              (node.scrollWidth > node.clientWidth + 1 ||
                node.getBoundingClientRect().left < box.left - 1 ||
                node.getBoundingClientRect().right > box.right + 1),
          )
          .map((node) => node.id);
        return {
          width: innerWidth,
          height: innerHeight,
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          header: rect('#top-bar').bottom,
          dock: rect('#bottom-dock').top,
          overflow,
        };
      });
      boxes.push(metrics);
      console.log('Briefing geometry', JSON.stringify(metrics));
      assert.ok(
        metrics.right > metrics.left &&
          metrics.left >= 0 &&
          metrics.right <= width &&
          metrics.top >= metrics.header &&
          metrics.bottom <= metrics.dock,
      );
      assert.deepEqual(metrics.overflow, []);
      if (width <= 390)
        assert.ok(metrics.bottom - metrics.top < 225, 'The small briefing covers too much of the field');
      if (width === 390 || width === 1152)
        await p.screenshot({ path: 'test-results/briefing-' + width + '.png' });
    }
    await writeFile('test-results/briefing.json', JSON.stringify(boxes, null, 2) + '\n');
    await p.setViewportSize({ width: 390, height: 780 });
    await p.locator('#tune-1').tap();
    assert.equal(await p.isVisible('#creativity-1'), true);
    await p.locator('#tune-1').tap();
    await p.click('[data-speed="4"]');
    await p.click('#play-pause-btn');
    assert.equal(await p.isVisible('#brief-content'), false);
    await p.waitForFunction(() => Number(document.querySelector('#rewind-slider').max) >= 210);
    await p.click('#play-pause-btn');
    await p.click('#brief-toggle');
    assert.equal(await p.isDisabled('#general-0'), true);
    await p.waitForFunction(() => document.querySelector('#brief-log-1').textContent.includes('10s'));
    assert.match(await p.innerText('#brief-log-0'), /5s/);
    await p.locator('#rewind-slider').evaluate((el) => {
      el.value = '50';
      el.dispatchEvent(new Event('input'));
    });
    await p.waitForFunction(() => document.querySelector('#brief-log-0').textContent === '');
    assert.equal(await p.isDisabled('#general-0'), true);
    await p.click('#reset-btn');
    assert.equal(await p.isDisabled('#general-0'), false);
    assert.equal(await p.inputValue('#general-0'), 'Custom');
    assert.deepEqual(errors, []);
    console.log('Passed opening, pins, export, tuning, mobile layouts, decisions and review');
  } finally {
    if (errors.length) console.error(errors);
    await p.close();
  }
}
