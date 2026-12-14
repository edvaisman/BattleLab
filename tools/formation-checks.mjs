import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

// Exercise the entire worker → roster → completion → review path, with a
// small preset. The 10k regression runs separately in the headless solver.
export async function checkFormations(browser, url) {
  const p = await browser.newPage({ viewport: { width: 1152, height: 720 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
  });
  p.setDefaultTimeout(60000);
  const value = async (selector) => Number((await p.textContent(selector)).replaceAll(',', ''));
  const rows = p.locator('.live-form-row');
  try {
    await p.goto(url);
    await p.selectOption('#preset-select', 'han_exercise');
    await p.waitForFunction(
      () =>
        document.querySelector('#acc-total').textContent === '576' &&
        document.querySelectorAll('.live-form-row').length === 8,
    );
    await p.click('[data-speed="4"]');
    await p.click('#play-pause-btn');
    await p.waitForFunction(() => Number(document.querySelector('#rewind-slider').max) >= 25);
    const item = rows.nth(1);
    const original = await item.elementHandle();
    await item.click();
    await p.waitForFunction(
      () => document.querySelectorAll('.live-form-row')[1]?.getAttribute('aria-pressed') === 'true',
    );
    assert.ok(await original.evaluate((node) => node.isConnected), 'Row replaced during a selection');
    const order = await item.locator('.live-order').textContent();
    assert.ok(order && order !== 'Ready');
    await p.waitForSelector('#victory-banner:not(.hidden)', { timeout: 120000 });
    const summary = await p.textContent('#victory-summary');
    assert.match(summary, /falling back, \d+ withdrew, \d+ lost/);
    assert.equal(await p.isDisabled('#step-btn'), true);
    assert.match(await p.textContent('#play-pause-btn'), /Replay/);
    await p.click('#victory-dismiss-btn');
    const download = p.waitForEvent('download');
    await p.click('#export-json-btn');
    const result = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.ok(result.winnerArmyId >= 0);
    const withdrawn = result.armySummaries.reduce((total, a) => total + a.withdrawn, 0);
    assert.ok(withdrawn > 0, 'This fixture must include an off-field survivor');
    assert.equal(await value('#acc-withdrawn'), withdrawn);
    for (const side of result.armySummaries) {
      assert.equal(await value('#army' + side.armyId + '-count'), side.fighting + side.routing);
      assert.equal(side.fighting + side.routing + side.withdrawn + side.casualties, side.initial);
    }
    assert.ok((await rows.filter({ hasText: 'withdrew alive' }).count()) > 0);
    const final = await p.textContent('#acc-hash');
    const seek = async (tick) => {
      await p.locator('#rewind-slider').evaluate((el, t) => {
        el.value = String(t);
        el.dispatchEvent(new Event('input'));
      }, tick);
      await p.waitForFunction((t) => document.querySelector('#rewind-slider').valueAsNumber === t, tick);
    };
    await seek(10);
    await p.waitForFunction(
      () =>
        document.querySelector('#acc-withdrawn').textContent === '0' &&
        !document.querySelector('#step-btn').disabled,
    );
    assert.equal(await rows.filter({ hasText: 'withdrew alive' }).count(), 0);
    await seek(result.finalTick);
    await p.waitForFunction((hash) => document.querySelector('#acc-hash').textContent === hash, final);
    assert.equal(await value('#acc-withdrawn'), withdrawn);
    assert.deepEqual(errors, []);
    const report = {
      scenario: result.scenarioId,
      order,
      finalTick: result.finalTick,
      withdrawn,
      final,
      restored: await p.textContent('#acc-hash'),
      survivors: result.armySummaries,
    };
    await writeFile('test-results/formation-ui.json', JSON.stringify(report, null, 2) + '\n');
    console.log(
      'Verified stable formation rows, withdrawals, final counts and review',
      result.finalTick,
      withdrawn,
    );
  } finally {
    if (errors.length) console.error(errors);
    await p.close();
  }
}
