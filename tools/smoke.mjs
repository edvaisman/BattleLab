import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const server = process.env.BATTLELAB_URL
  ? null
  : await preview({
      configFile: false,
      root: 'apps/web',
      base: '/BattleLab/',
      preview: { port: 4173, host: '127.0.0.1', strictPort: true },
    });
const url = process.env.BATTLELAB_URL ?? 'http://127.0.0.1:4173/BattleLab/';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1152, height: 720 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
  });
  page.on('response', (response) => {
    if (!response.ok() && response.status() !== 304) errors.push(response.url());
  });
  page.setDefaultTimeout(45000);
  await page.goto(url);
  const wait = (fn, arg) => page.waitForFunction(fn, arg);
  const click = (selector) => page.locator(selector).dispatchEvent('click');
  const slider = '#rewind-slider';
  const seek = async (value) => {
    await page.locator(slider).evaluate((el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input'));
    }, value);
    await wait(
      (v) =>
        document.querySelector('#rewind-slider').valueAsNumber === v &&
        document.querySelector('#sim-clock').textContent === '00:0' + (v / 20).toFixed(1),
      value,
    );
  };
  try {
    await wait(
      () =>
        document.querySelector('#acc-total').textContent !== '0' &&
        document.querySelector('#viewport canvas'),
    );
    await mkdir('test-results', { recursive: true });
    await wait(() => Number(document.querySelector('#perf-art').textContent) > 0);
    await page.screenshot({ path: 'test-results/formations.png' });
    await click('[data-tab=left-io]');
    const downloading = page.waitForEvent('download');
    await click('#export-scenario-btn');
    const data = JSON.parse(await readFile(await (await downloading).path(), 'utf8'));
    assert.equal(data.schemaVersion, 1);
    const upload = (json) =>
      page.setInputFiles('#import-file-input', {
        name: 'sample.json',
        mimeType: 'application/json',
        buffer: Buffer.from(json),
      });
    const small = {
      ...data,
      name: 'Browser fixture',
      formations: data.formations.map((f) => ({ ...f, count: 3 })),
    };
    await upload(JSON.stringify(small));
    await wait(() => document.querySelector('#io-status').textContent.includes('successfully'));
    await upload('{"bad":1}');
    await wait(() => document.querySelector('#io-status').textContent.includes('Error'));
    assert.equal(await page.inputValue('#scenario-name-input'), small.name);
    await page.locator('#sound').click();
    await wait(() => document.querySelector('#sound').textContent === 'Mute');
    await click('[data-tab=left-formations]');
    await click('#save-template');
    await click('#copy-template');
    assert.equal(await page.locator('#library-list option').count(), 2);
    await click('#step-btn');
    await wait(() => document.querySelector('#rewind-slider').max === '1');
    assert.equal(await page.isDisabled('#edit-form-stance'), true);
    assert.equal(await page.textContent('#perf-backend'), 'Worker');
    await click('#play-pause-btn');
    await wait(() => Number(document.querySelector('#rewind-slider').max) >= 5);
    await click('#play-pause-btn');
    await seek(0);
    await seek(4);
    await seek(2);
    await click('#step-btn');
    await wait(() => document.querySelector('#rewind-slider').max === '3');
    await click('#reset-btn');
    await page.locator('#edit-form-count').evaluate((el) => {
      el.value = '32';
      el.dispatchEvent(new Event('change'));
    });
    await wait(() => document.querySelector('#edit-form-count-val').textContent === '32');
    await click('#apply-template');
    await wait(() => document.querySelector('#edit-form-count-val').textContent === '3');
    assert.equal(await page.isDisabled('#edit-form-stance'), false);
    await page.locator('#sound').click();
    assert.equal(await page.textContent('#sound'), 'Sound');
    await page.selectOption('#preset-select', 'era_encounter');
    await click('[data-cam=orbit]');
    await page.locator('[data-tab=right-perf]').click();
    await page.selectOption('#quality', 'cinematic');
    await click('#hide-hud');
    await wait(() => document.querySelector('body').classList.contains('clean'));
    await wait(() => Number(document.querySelector('#perf-art').textContent) > 0);
    await page.screenshot({ path: 'test-results/orbit.png' });
    await click('#restore-hud');
    await page.selectOption('#quality', 'mobile');
    await page.selectOption('#preset-select', 'granicus_river');
    await click('[data-cam=ground]');
    await wait(() => document.querySelector('[data-cam=ground]').classList.contains('active'));
    await page.setViewportSize({ width: 390, height: 780 });
    await wait(() => document.querySelector('#viewport canvas').clientWidth === 390);
    await page.screenshot({ path: 'test-results/mobile.png' });
    await page.evaluate(() => {
      const gl = document.querySelector('#viewport canvas').getContext('webgl2');
      const ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) throw Error('Context-loss testing unavailable');
      gl.canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 300), {
        once: true,
      });
      ext.loseContext();
    });
    await wait(() => document.querySelector('#viewport').dataset.graphics === 'restored');
    for (const width of [320, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      const out = await page.evaluate(() =>
        [...document.querySelectorAll('#top-bar button,#top-bar select,#bottom-dock button,#rewind-slider')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && (r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5);
          })
          .map((e) => e.id || e.textContent),
      );
      assert.deepEqual(out, [], 'Controls outside ' + width + ': ' + out.join());
    }
    await page.setViewportSize({ width: 480, height: 640 });
    await page.selectOption('#preset-select', 'benchmark_10k');
    await click('#play-pause-btn');
    await wait(() => Number(document.querySelector('#rewind-slider').max) >= 26);
    const snapshot = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('[id^="perf-"],[id^="acc-"]')].map((el) => [el.id, el.textContent]),
      ),
    );
    assert.equal(snapshot['perf-backend'], 'Worker');
    assert.equal(snapshot['acc-total'], '10,000');
    assert.ok(parseFloat(snapshot['perf-factor']) > 0);
    console.log('10k software WebGL sample', snapshot);
    await writeFile(
      'test-results/runtime.json',
      JSON.stringify(
        { browser: browser.version(), viewport: page.viewportSize(), renderer: 'SwiftShader', ...snapshot },
        null,
        2,
      ),
    );
    await click('#reset-btn');
    await page.goto(url + '?local');
    await wait(() => document.querySelector('#perf-backend').textContent === 'Local');
    await click('#step-btn');
    await wait(() => document.querySelector('#rewind-slider').max === '1');
    assert.deepEqual(errors, []);
    console.log('Passed WebGL2 playback, file I/O, review, fork, reset, preset, camera and resize', url);
  } finally {
    if (errors.length) console.error(errors);
  }
} finally {
  await browser.close();
  await server?.close();
}
