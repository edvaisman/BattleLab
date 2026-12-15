import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

// Exercise the entire worker → roster → completion → review path, with a
// small preset. Extended runs also play the entire 10k fixture below.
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

// In extended smoke, run the reported setup through the entire browser
// path as well. Store numeric results only, never the imported scenario.
export async function checkLongBattle(browser, url) {
  const scenario = JSON.parse(
    await readFile(
      process.env.BATTLELAB_LONG_FIXTURE ?? 'content/scenarios/benchmark_10k.battlelab.json',
      'utf8',
    ),
  );
  if (!process.env.BATTLELAB_LONG_FIXTURE) {
    scenario.terrain = {
      preset: 'hilltop_fortress',
      size: 'large',
      seed: 10000,
      hillHeight: 0.7,
      forestDensity: 0.2,
      riverWidth: 0,
      fortificationStrength: 1,
    };
  }
  const p = await browser.newPage({ viewport: { width: 480, height: 640 }, hasTouch: true });
  p.setDefaultTimeout(60000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
  });
  try {
    await p.goto(url);
    await p.waitForFunction(() => Number(document.querySelector('#perf-art').textContent) > 0);
    await p.setInputFiles('#import-file-input', {
      name: 'hilltop.battlelab.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(scenario)),
    });
    await p.waitForFunction(
      () =>
        document.querySelector('#acc-total').textContent === '10,000' &&
        document.querySelector('#io-status').textContent.includes('successfully'),
    );
    assert.equal(await p.inputValue('#quality'), 'mobile');
    assert.equal(await p.textContent('#perf-backend'), 'Worker');
    await p.click('[data-cam="topdown"]');
    await p.click('[data-speed="4"]');
    await p.click('#play-pause-btn');
    const started = Date.now();
    await p.waitForSelector('#victory-banner:not(.hidden)', { timeout: 300000 });
    const wallSeconds = (Date.now() - started) / 1000;
    await p.click('#victory-dismiss-btn');
    await p.click('#toggle-right-btn');
    await p.click('[data-tab="right-stats"]');
    const download = p.waitForEvent('download');
    await p.click('#export-json-btn');
    const result = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.ok([0, 1].includes(result.winnerArmyId));
    assert.ok(result.finalTick > 1100 && result.finalTick < 24000);
    assert.equal(
      result.armySummaries.reduce((n, a) => n + a.fighting + a.routing + a.withdrawn + a.casualties, 0),
      10000,
    );
    const slider = p.locator('#rewind-slider');
    const oldest = Number(await slider.getAttribute('min'));
    const head = Number(await slider.getAttribute('max'));
    const history = await p.textContent('#perf-history');
    assert.ok(parseFloat(history.split(' · ')[1]) <= 16);
    assert.equal(head, result.finalTick);
    assert.ok(oldest > 0 && oldest < head);
    assert.equal(await p.textContent('#acc-hash'), result.partialFingerprint);
    await p.click('#toggle-right-btn');
    const seek = async (tick) => {
      await slider.evaluate((el, t) => {
        el.value = String(t);
        el.dispatchEvent(new Event('input'));
      }, tick);
    };
    await seek(oldest + 1);
    await p.waitForFunction(() =>
      document.querySelector('#play-pause-btn').textContent.includes('Branch here'),
    );
    assert.notEqual(await p.textContent('#acc-hash'), result.partialFingerprint);
    await seek(head);
    await p.waitForFunction(
      (hash) => document.querySelector('#acc-hash').textContent === hash,
      result.partialFingerprint,
    );
    const report = {
      browser: browser.version(),
      renderer: 'SwiftShader',
      viewport: p.viewportSize(),
      quality: 'mobile',
      speed: 4,
      wallSeconds,
      oldest,
      head,
      history,
      final: result.partialFingerprint,
      restored: await p.textContent('#acc-hash'),
      winner: result.winnerArmyId,
      survivors: result.armySummaries,
    };
    assert.deepEqual(errors, []);
    await writeFile('test-results/hilltop-ui.json', JSON.stringify(report, null, 2) + '\n');
    console.log('Verified complete 10k hilltop replay and review', head, report.final, report.restored);
  } finally {
    if (errors.length) console.error(errors);
    await p.close();
  }
}
