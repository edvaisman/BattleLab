import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const showcases = [
  ['bronze_encounter', 704, ['egyptian', 'hittite'], 'Daring', 'Disciplined'],
  ['han_exercise', 576, ['han', 'han_archer'], 'Inventive', 'Balanced'],
  ['modern_arena', 384, ['modern_heavy', 'modern_light'], 'Cautious', 'Daring'],
];

export async function checkEras(browser, url) {
  const p = await browser.newPage({ viewport: { width: 600, height: 720 }, hasTouch: true });
  p.setDefaultTimeout(45000);
  const errors = [],
    requests = [],
    results = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /shader error|using built-in geometry/i.test(m.text())) errors.push(m.text());
  });
  p.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol === 'blob:' || u.protocol === 'data:') return;
    if (u.origin !== new URL(url).origin) errors.push('Unexpected remote request ' + r.url());
    if (u.pathname.endsWith('.glb')) requests.push(u.pathname.split('/').pop().slice(0, -4));
  });
  p.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push('Response ' + r.status() + ' from ' + r.url());
  });
  const choose = (id) => p.selectOption('#preset-select', id);
  const loaded = (n) =>
    p.waitForFunction((n) => {
      const read = (s) => Number(document.querySelector(s).textContent.replaceAll(',', ''));
      return (
        read('#acc-total') === n &&
        read('#acc-rendered') > n * 0.7 &&
        read('#perf-art') === read('#acc-rendered')
      );
    }, n);
  try {
    await mkdir('test-results', { recursive: true });
    await p.goto(url);
    await p.waitForFunction(() => Number(document.querySelector('#perf-art').textContent) > 0);
    assert.deepEqual([...new Set(requests)].sort(), ['carthage', 'rome']);
    for (const [id, total, expected, left, right] of showcases) {
      requests.length = 0;
      await choose(id);
      await loaded(total);
      assert.deepEqual(requests.sort(), expected, 'Only the two relevant kits should be requested');
      assert.equal(await p.inputValue('#general-0'), left);
      assert.equal(await p.inputValue('#general-1'), right);
      assert.equal(await p.textContent('#perf-backend'), 'Worker');
      await p.screenshot({ path: 'test-results/' + id + '.png' });
      const metrics = {
        id,
        total,
        models: [...requests],
        art: Number(await p.textContent('#perf-art')),
        lod: await p.textContent('#perf-lod'),
        resources: await p.textContent('#perf-memory'),
      };
      results.push(metrics);
      console.log('Era showcase', metrics);
      if (id === 'modern_arena') {
        await p.tap('#sound');
        await p.waitForFunction(
          () => document.querySelector('#sound').getAttribute('aria-pressed') === 'true',
        );
      }
      await p.tap('#play-pause-btn');
      await p.waitForFunction(() => Number(document.querySelector('#rewind-slider').max) >= 24);
      await p.tap('#play-pause-btn');
      await p.tap('#reset-btn');
      await loaded(total);
      assert.deepEqual(requests.sort(), expected, 'Reset should reuse both models');
      if (id === 'modern_arena') await p.tap('#sound');
    }
    // Multiple UI swaps in one turn exercise abandoned loads and A -> B -> A.
    await p.evaluate(() => {
      const presets = document.querySelector('#preset-select');
      for (const id of ['bronze_encounter', 'han_exercise', 'bronze_encounter']) {
        presets.value = id;
        presets.dispatchEvent(new Event('change'));
      }
    });
    await loaded(704);
    await p.tap('#toggle-left-btn');
    await p.tap('[data-tab=left-formations]');
    assert.equal(await p.locator('#edit-form-unit option').count(), 13);
    await p.locator('#edit-form-count').evaluate((range) => {
      range.value = '8';
      range.dispatchEvent(new Event('change'));
    });
    await p.selectOption('#edit-form-unit', 'modern_light_infantry');
    assert.equal(await p.inputValue('#edit-form-count'), '8');
    assert.match(await p.innerText('#unit-description'), /fictional modern/i);
    assert.equal(await p.locator('#model option[value=han_archer]').evaluate((o) => o.disabled), true);
    assert.equal(await p.locator('#model option[value=modern_heavy]').evaluate((o) => o.disabled), false);
    await p.selectOption('#edit-form-unit', 'han_archers');
    assert.equal(await p.locator('#model option[value=han_archer]').evaluate((o) => o.disabled), false);
    await p.fill('#filter-units', 'Han dynasty');
    assert.equal(await p.locator('.formation-row').count(), 1);
    await p.fill('#filter-units', '');
    await p.selectOption('#army0-faction-select', 'cobalt_club');
    await p.tap('#add-form-0-btn');
    assert.equal(await p.inputValue('#edit-form-unit'), 'modern_heavy_infantry');
    assert.deepEqual(errors, []);
    await writeFile('test-results/eras.json', JSON.stringify(results, null, 2) + '\n');
    console.log('Passed era selection, pulsing audio, request budgets, reset and touch editing');
  } finally {
    if (errors.length) console.error(errors);
    await p.close();
  }
}
