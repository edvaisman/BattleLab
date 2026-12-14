import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';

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
    await wait(() => Number(document.querySelector("#perf-art").textContent) > 0);
    await page.screenshot({path:"test-results/formations.png"});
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
    assert.equal(await page.isDisabled('#edit-form-stance'), false);
    await page.selectOption('#preset-select', 'granicus_river');
    await click('[data-cam=ground]');
    await wait(() => document.querySelector('[data-cam=ground]').classList.contains('active'));
    await page.setViewportSize({ width: 390, height: 780 });
    await wait(() => document.querySelector('#viewport canvas').clientWidth === 390);
    await page.screenshot({ path: 'test-results/mobile.png' });
    assert.deepEqual(errors, []);
    console.log('Passed WebGL2 playback, file I/O, review, fork, reset, preset, camera and resize', url);
  } finally {
    if (errors.length) console.error(errors);
  }
} finally {
  await browser.close();
  await server?.close();
}
