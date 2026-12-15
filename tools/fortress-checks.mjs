import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

export async function checkFortress(browser, url) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
  });
  p.setDefaultTimeout(60000);
  try {
    await p.goto(url);
    await p.waitForFunction(() => Number(document.querySelector('#perf-art').textContent) > 0);
    const roster = '#fortress-roster';
    const terrain = '#terrain-preset-select';
    const apply = '#apply-terrain-btn';
    const gate = '#gate-progress';
    const save = async () => {
      await p.click('[data-tab=left-io]');
      const download = p.waitForEvent('download');
      await p.click('#export-scenario-btn');
      const result = JSON.parse(await readFile(await (await download).path(), 'utf8'));
      await p.click('[data-tab=left-terrain]');
      return result;
    };
    await p.click('[data-tab=left-terrain]');
    await p.selectOption(terrain, 'hilltop_fortress');
    assert.equal(await p.inputValue(roster), 'hilltop_siege');
    await p.click(apply);
    await p.waitForFunction(() => document.querySelector('#acc-total').textContent === '2,030');
    assert.equal(await p.textContent(gate), '100% intact');
    assert.equal(await p.inputValue(roster), 'keep');
    const small = await save();
    assert.ok(small.formations.some((f) => f.armyId === 0 && f.unitType === 'siege_onager'));
    assert.ok(small.formations.some((f) => f.armyId === 1 && f.stance === 'hold'));
    await p.click('[data-cam=topdown]');
    await p.screenshot({ path: 'test-results/fortress.png' });
    await p.click('[data-speed="4"]');
    await p.click('#play-pause-btn');
    await p.waitForFunction(() => document.querySelector('#gate-progress').textContent.startsWith('Open'));
    await p.click('#play-pause-btn');
    const open = await p.textContent(gate);
    await p.locator('#rewind-slider').evaluate((el) => {
      el.value = '0';
      el.dispatchEvent(new Event('input'));
    });
    await p.waitForFunction(() => document.querySelector('#gate-progress').textContent === '100% intact');
    await p.selectOption('#preset-select', 'benchmark_10k');
    await p.waitForFunction(() => document.querySelector('#acc-total').textContent === '10,000');
    await p.click('[data-tab=left-terrain]');
    await p.selectOption(terrain, 'hilltop_fortress');
    assert.equal(await p.inputValue(roster), 'siege_10k');
    await p.selectOption(roster, 'keep');
    await p.click(apply);
    const preserved = await save();
    assert.equal(preserved.formations.length, 20);
    assert.ok(!preserved.formations.some((f) => f.unitType === 'siege_onager'));
    assert.equal(await p.textContent('#brief-headline-0'), 'Claim the gate');
    await p.selectOption(roster, 'siege_10k');
    await p.click(apply);
    const full = await save();
    assert.equal(full.id, 'siege_10k');
    assert.equal(full.terrain.size, 'large');
    const total = (army) =>
      full.formations.filter((f) => f.armyId === army).reduce((sum, f) => sum + f.count, 0);
    assert.equal(total(0), 5000);
    assert.equal(total(1), 5000);
    await p.click(apply);
    assert.deepEqual((await save()).formations, full.formations);
    const report = {
      standard: small.id,
      opened: open,
      restored: '100% intact',
      preserved: preserved.formations.length,
      large: full.id,
      counts: [total(0), total(1)],
    };
    assert.deepEqual(errors, []);
    await writeFile('test-results/fortress-ui.json', JSON.stringify(report, null, 2) + '\n');
    console.log('Verified siege selection, gate review and preserved armies', report);
  } finally {
    if (errors.length) console.error(errors);
    await p.close();
  }
}
