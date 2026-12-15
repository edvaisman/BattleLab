import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    file: { type: 'string', default: 'test-results/fortress.html' },
    pictures: { type: 'boolean' },
    queue: { type: 'boolean' },
    app: { type: 'boolean' },
    preview: { type: 'boolean' },
  },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: values.app
    ? [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--disable-accelerated-2d-canvas',
      ]
    : [],
});
const html = readFileSync(values.file, 'utf8');
const failures = [];
const downloads = [];

// Exercise real file inputs and the built Worker using the bytes Chromium
// downloaded from the offline document. No test API in the shipped app.
async function importStarts() {
  assert.equal(downloads.length, 5);
  const { preview } = await import('vite');
  const server = await preview({
    configFile: false,
    root: 'apps/web',
    base: '/BattleLab/',
    preview: { host: '127.0.0.1', port: 4181, strictPort: true },
  });
  try {
    const game = await browser.newPage({ viewport: { width: 1152, height: 720 } });
    game.setDefaultTimeout(60000);
    game.on('pageerror', (e) => failures.push(e.message));
    await game.goto('http://127.0.0.1:4181/BattleLab/');
    await game.click('[data-tab=left-io]');
    for (const input of downloads) {
      const start = JSON.parse(input.buffer.toString('utf8'));
      await game.locator('#io-status').evaluate((el) => (el.textContent = ''));
      await game.setInputFiles('#import-file-input', input);
      await game.waitForFunction(() => document.getElementById('io-status').textContent.length > 0);
      assert.match(await game.textContent('#io-status'), /successfully/);
      assert.equal(await game.textContent('#seed-display'), String(start.seed));
      const pending = game.waitForEvent('download');
      await game.click('#export-scenario-btn');
      const saved = await pending;
      assert.deepEqual(JSON.parse(readFileSync(await saved.path(), 'utf8')), start);
      await saved.delete();
      await game.click('#step-btn');
      await game.waitForFunction(() => document.getElementById('rewind-slider').max === '1');
      assert.equal(await game.textContent('#perf-backend'), 'Worker');
      assert.deepEqual(failures, []);
    }
    await game.close();
    console.log('Imported, re-exported and stepped all five setups on the production Worker');
  } finally {
    await server.close();
  }
}
const sizes = [
  [1280, 850],
  [390, 820],
  [320, 640],
];
try {
  for (const [width, height] of sizes) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width <= 390,
    });
    page.on('pageerror', (e) => failures.push(e.message));
    page.on('request', (req) => {
      if (/^https?:/.test(req.url())) failures.push('Network request ' + req.url());
    });
    page.on('console', (m) => {
      if (m.type() === 'error') failures.push(m.text());
    });
    // Load only the bytes of the report. The managed browser disallows
    // navigation to file URLs. No localhost server or request is required.
    await page.setContent(html);
    await page.waitForFunction(
      () => document.getElementById('busy').hidden || !document.getElementById('fault').hidden,
    );
    const text = (id) => page.locator('#' + id).innerText();
    const choose = (id, v) => page.selectOption('#' + id, String(v));
    const button = (id, name) =>
      page
        .locator('#' + id + '-steps')
        .getByRole('button', { name, exact: true })
        .click();
    const verify = async () => {
      assert.equal(await page.locator('#fault').isVisible(), false, await text('fault'));
      assert.deepEqual(failures, []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.equal(
        await page
          .locator('body')
          .innerText()
          .then((s) => /\b(NaN|undefined|null)\b/.test(s)),
        false,
      );
    };
    await verify();
    assert.equal(await page.locator('#profile option').count(), 5);
    assert.equal(await page.locator('#formation option').count(), 22);
    assert.equal(await text('active0'), '5,000');
    assert.equal(await text('inside1'), '5,000 inside');
    if (!values.preview) {
      assert.equal(await page.locator('#scale-body tr').count(), 8);
      assert.equal(await page.locator('#walls-body tr').count(), 6);
      assert.equal(await page.locator('#alternative tr').count(), 3);
      assert.equal(await page.locator('#refreshed tr').count(), 3);
      assert.equal(await page.locator('#spacing-body tr').count(), 9);
      assert.equal(await page.locator('#strength-body tr').count(), 10);
      assert.equal(await page.locator('#trial-seed option').count(), 65);
    }
    await page.click('#trials summary');
    assert.match(await text('trial-description'), /Published seed/);
    assert.deepEqual(await page.locator('#trial-body tr:first-child td').allInnerTexts(), [
      'Attacker win',
      'Draw',
      'Garrison win',
    ]);
    assert.equal(await text('trial-body').then((s) => s.includes('f88fcdd6')), true);
    await choose('trial-seed', 1);
    const generals = [
      [null, null],
      [100, 45],
      [100, null],
      [null, 45],
      [null, null],
    ];
    for (let k = 0; k < 5; k++) {
      await choose('profile', k);
      assert.match(await text('timing'), k === 4 ? /1,130/ : /5,000/);
      assert.equal(await page.inputValue('#trial-seed'), '1');
      assert.match(await text('trial-description'), /Matched seed 1 of /);
      const name = k === 4 ? 'hilltop_siege' : 'siege_10k';
      if (width === 1280 || k === 1) {
        const pending = page.waitForEvent('download');
        await page.click('#trial-save');
        const download = await pending;
        assert.match(download.suggestedFilename(), /-887082524\.battlelab\.json$/);
        const buffer = readFileSync(await download.path());
        if (width === 1280)
          downloads.push({ name: download.suggestedFilename(), mimeType: 'application/json', buffer });
        const file = JSON.parse(buffer.toString('utf8'));
        assert.equal(file.id, name);
        assert.equal(file.seed, 887082524);
        assert.equal(
          file.formations.reduce((n, f) => n + f.count, 0),
          k === 4 ? 2030 : 10000,
        );
        assert.deepEqual(
          file.commanders?.sides.map((g) => g?.aggression ?? null) ?? [null, null],
          generals[k],
        );
        await download.delete();
      }
      await verify();
    }
    await choose('trial-seed', 0);
    assert.match(await text('trial-description'), /Published seed/);
    assert.match(await page.locator('#trial-save').getAttribute('download'), /-118707\.battlelab\.json$/);
    await page.click('#trials summary');
    await choose('formation', 4);
    assert.match(await text('unit-info'), /routing/);
    await page.click('#fort-play');
    await page.waitForFunction(() => +document.getElementById('fort-position').value > 0.3);
    await page.click('#fort-play');
    assert.equal(await text('fort-play'), 'Play');
    const known = [
      ['Attacker win', '87 inside', '0 inside'],
      ['Garrison win', '0 inside', '474 inside'],
      ['Draw', '0 inside', '577 inside'],
      ['Garrison win', '0 inside', '1,000 inside'],
      ['Draw', '489 inside', '790 inside'],
    ];
    for (let j = 0; j < known.length; j++) {
      await choose('case', j);
      await page.waitForFunction(() => document.getElementById('busy').hidden);
      await button('fort', 'Result');
      assert.deepEqual(await Promise.all(['fort-live', 'inside0', 'inside1'].map(text)), known[j]);
      await button('fort', 'Start');
      assert.equal(await text('active1'), '5,000');
    }
    for (const variant of ['intact-0', 'intact-1', 'intact-6', 'gate-1', 'open-1', 'sealed-1']) {
      await choose('comparison', variant);
      await button('arena', 'Result');
      assert.match(
        await text('native-log'),
        variant === 'sealed-1' || variant === 'intact-0' ? /^0 of 24/ : /^24 of 24/,
      );
      assert.match(await text('lab-log'), variant === 'sealed-1' ? /^0 of 24/ : /^24 of 24/);
      await button('arena', 'Start');
      assert.match(await text('arena-time'), /^0:00\.0/);
      await verify();
    }
    await page.click('#arena-play');
    await page.waitForFunction(() => +document.getElementById('arena-position').value > 0.3);
    await page.click('#arena-play');
    const boards = ['field', 'lab', 'native'];
    if (values.queue) {
      const opts = await page
        .locator('#queue-option option')
        .evaluateAll((items) => items.map((i) => i.value));
      if (!values.preview) {
        assert.equal(opts.length, 7);
        assert.equal(await page.locator('#queue-table tr').count(), 6);
      }
      assert.ok(opts.includes('200-sealed'));
      await page.waitForFunction(() => !document.getElementById('queue-controls').inert);
      for (const id of ['approach', 'native-approach']) {
        const fit = await page.locator('#' + id).evaluate((field) => {
          const ctx = document.createElement('canvas').getContext('2d');
          ctx.font = getComputedStyle(field).font;
          const width = Math.max(...Array.from(field.options, (o) => ctx.measureText(o.text).width));
          return width + 32 <= field.clientWidth;
        });
        assert.ok(fit, 'Clipped labels in ' + id + ' at width ' + width);
      }
      boards.push('queue-lab', 'queue-native');
      for (const opt of opts) {
        const [n, face] = opt.split('-');
        await choose('queue-option', opt);
        await page.waitForFunction(() => !document.getElementById('queue-controls').inert);
        assert.match(
          await text('queue-caption'),
          new RegExp('^' + Number(n).toLocaleString('en-US') + ' movers'),
        );
        await button('queue', face === 'timed' ? 'First opening' : 'Move order');
        assert.match(await text('queue-time'), /^0:12\.0/);
        for (const id of ['queue-lab', 'queue-native']) {
          assert.match(await text(id + '-result'), /^0 inside/);
        }
        await button('queue', 'Halfway');
        await button('queue', 'Result');
        assert.match(await text('queue-time'), /^3:20\.0/);
        if (face === 'sealed') {
          for (const id of ['queue-lab', 'queue-native'])
            assert.match(await text(id + '-result'), /^0 inside/);
        }
        if (opt === '1250-timed') {
          assert.match(await text('queue-lab-result'), /1,200 in place/);
          assert.match(await text('queue-native-result'), /1,193 in place/);
        }
        const stable = await text('queue-native-result');
        await choose('approach', 'front');
        await page.waitForFunction(() => !document.getElementById('queue-controls').inert);
        assert.match(await text('queue-time'), /^3:20\.0/);
        assert.equal(await text('queue-native-result'), stable);
        if (opt === '1250-timed') assert.match(await text('queue-lab-result'), /1,250 in place/);
        await choose('approach', 'battlelab');
        await page.waitForFunction(() => !document.getElementById('queue-controls').inert);
        if (!values.preview) {
          assert.equal(await page.locator('#native-approach').isEnabled(), face === 'timed');
          if (face === 'timed') {
            const lab = await text('queue-lab-result');
            await choose('native-approach', 'refresh');
            await page.waitForFunction(() => !document.getElementById('queue-controls').inert);
            assert.match(await text('queue-time'), /^3:20\.0/);
            assert.equal(await text('queue-lab-result'), lab);
            await button('queue', 'Halfway');
            const atChange = await text('queue-native-result');
            await choose('native-approach', 'recoil');
            await page.waitForFunction(() => !document.getElementById('queue-controls').inert);
            assert.equal(await text('queue-native-result'), atChange);
          }
        }
        await verify();
      }
      await page.click('#queue-play');
      await page.waitForFunction(
        () =>
          +document.getElementById('queue-position').value >= 1 &&
          +document.getElementById('queue-position').value < 200,
      );
      await page.click('#queue-play');
      assert.equal(await text('queue-play'), 'Play');
    }
    for (const id of boards) {
      const colors = await page.locator('#' + id).evaluate((canvas) => {
        const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        const colors = new Set(new Uint32Array(d.data.buffer));
        return colors.size;
      });
      assert.ok(colors > 20, 'Empty canvas at ' + id);
    }
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    if (values.pictures) {
      const images = page.locator('#shots img');
      assert.equal(await images.count(), 3);
      for (const img of await images.all()) {
        await img.scrollIntoViewIfNeeded();
        const dim = await img.evaluate(async (i) => {
          await i.decode();
          return [i.naturalWidth, i.naturalHeight];
        });
        assert.deepEqual(dim, [1120, 720]);
      }
    }
    await verify();
    await page.close();
    console.log(
      width +
        ' px, offline, five full replays and six court pairs passed' +
        (values.queue ? ' including mass movement playback' : ''),
    );
  }
  if (values.app) await importStarts();
} finally {
  await browser.close();
}
