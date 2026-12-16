import { checkFortress } from './fortress-checks.mjs';
import { checkFormations, checkLongBattle } from './formation-checks.mjs';
import { checkEras } from './era-checks.mjs';
import { checkBriefing } from './briefing-checks.mjs';
import { checkStillness } from './stillness-checks.mjs';
import { checkPresentation } from './presentation-checks.mjs';
import { chromium } from 'playwright';
import { checkFallbacks } from './fallback-checks.mjs';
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
  // Inspect the generated offscreen textures in the browser without adding a
  // debug API or GPU readback to the game. A successful draw can still be blank.
  await page.addInitScript(() => {
    window.atlases = [];
    for (const method of ['drawElementsInstanced', 'drawArraysInstanced']) {
      const draw = WebGL2RenderingContext.prototype[method];
      WebGL2RenderingContext.prototype[method] = function (...args) {
        const result = draw.apply(this, args);
        if (args.at(-1) !== 512 || !this.getParameter(this.FRAMEBUFFER_BINDING)) return result;
        const [, , w, h] = this.getParameter(this.VIEWPORT);
        if (w !== 384 || h !== 768) return result;
        const pixels = new Uint8Array(w * h * 4);
        this.readPixels(0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, pixels);
        const tiles = new Uint16Array(512);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            if (pixels[i + 3] && (pixels[i] || pixels[i + 1] || pixels[i + 2]))
              tiles[Math.floor(y / 24) * 16 + Math.floor(x / 24)]++;
          }
        }
        window.atlases.push({ method, min: Math.min(...tiles), max: Math.max(...tiles) });
        return result;
      };
    }
  });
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
  const click = (selector) => page.locator(selector).click();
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
    const checkAtlas = async () => {
      const results = await page.evaluate(() => window.atlases);
      console.log('Offscreen tile coverage', results);
      assert.ok(
        results.some((r) => r.method === 'drawElementsInstanced'),
        'Missing historical atlas',
      );
      assert.ok(
        results.some((r) => r.method === 'drawArraysInstanced'),
        'Missing procedural atlas',
      );
      assert.ok(
        results.every((r) => r.min > 0 && r.max < 576),
        'Empty or opaque view tile',
      );
    };
    await wait(() => window.atlases.some((r) => r.method === 'drawElementsInstanced'));
    await checkAtlas();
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
    await upload(JSON.stringify({ ...small, schemaVersion: { toString: false } }));
    await wait(() => document.querySelector('#io-status').textContent.includes('Error'));
    assert.equal(await page.inputValue('#scenario-name-input'), small.name);
    await page.locator('#sound').click();
    await wait(() => document.querySelector('#sound').textContent === 'Mute');
    await click('[data-tab=left-formations]');
    await click('#library summary');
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
    await click('#toggle-left-btn');
    await click('[data-tab=left-terrain]');
    await click('#toggle-right-btn');
    await click('[data-tab=right-perf]');
    assert.ok(await page.locator('#left-drawer.collapsed').count());
    await click('#toggle-right-btn');
    await page.evaluate(() => {
      window.atlases.length = 0;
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
    await wait(() => Number(document.querySelector('#perf-art').textContent) > 0);
    const counters = () =>
      page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll('[id^="perf-"],[id^="acc-"]')].map((el) => [el.id, el.textContent]),
        ),
      );
    const snapshot = await counters();
    assert.equal(snapshot['perf-backend'], 'Worker');
    assert.equal(snapshot['acc-total'], '10,000');
    assert.ok(parseFloat(snapshot['perf-factor']) > 0);
    assert.ok(Number(snapshot['perf-art']) > 0);
    await checkAtlas();
    console.log('10k software WebGL sample', snapshot);
    await writeFile(
      'test-results/runtime.json',
      JSON.stringify(
        { browser: browser.version(), viewport: page.viewportSize(), renderer: 'SwiftShader', ...snapshot },
        null,
        2,
      ),
    );
    if (process.env.BATTLELAB_SOAK === '1') {
      const series = [];
      const resources = [];
      for (const target of [150, 401, 600, 901, 1100]) {
        await page.waitForFunction(
          (tick) => Number(document.querySelector('#rewind-slider').max) >= tick,
          target,
          { timeout: 120000 },
        );
        const sample = await page.evaluate(() => ({
          wallMs: Math.round(performance.now()),
          tick: Number(document.querySelector('#rewind-slider').max),
        }));
        const values = await counters();
        series.push({ ...sample, ...values });
        console.log(
          'Worker soak',
          sample.tick,
          values['perf-factor'],
          values['perf-frame-ms'],
          values['perf-memory'],
        );
        assert.equal(values['perf-backend'], 'Worker');
        assert.equal(values['acc-indiv'], '10,000');
        const [mb] = values['perf-history'].split(' · ').slice(-1);
        assert.ok(parseFloat(mb) <= 16);
      }
      await page.evaluate(() => {
        // A pause click stops presentation immediately. The authoritative Worker
        // can still be several steps ahead. Observe its pause reply before pairing
        // the live tick and state hash, or the rewind test can compare two ticks.
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (cmd, ...args) {
          if (cmd?.type === 'pause') {
            Worker.prototype.postMessage = post;
            const ack = ({ data }) => {
              if (data.sequence !== cmd.sequence) return;
              this.removeEventListener('message', ack);
              window.soakPausedAt = data.tick;
            };
            this.addEventListener('message', ack);
          }
          return post.call(this, cmd, ...args);
        };
      });
      await click('#play-pause-btn');
      assert.notEqual(series.at(-1)['acc-alive'], '10,000 / 0');
      await wait(() => {
        const slider = document.querySelector('#rewind-slider');
        return window.soakPausedAt >= 1100 && slider.valueAsNumber === window.soakPausedAt &&
          Number(slider.max) === window.soakPausedAt;
      });
      const { head, fingerprint } = await page.evaluate(() => ({
        head: document.querySelector('#rewind-slider').valueAsNumber,
        fingerprint: document.querySelector('#acc-hash').textContent,
      }));
      console.log('Paused Worker state', head, fingerprint);
      const jump = async (tick) => {
        await page.locator(slider).evaluate((el, value) => {
          el.value = value;
          el.dispatchEvent(new Event('input'));
        }, tick);
      };
      await jump(await page.locator(slider).getAttribute('min'));
      await wait(() => document.querySelector('#play-pause-btn').textContent.includes('Branch here'));
      await jump(head);
      await wait(
        ({ head, fingerprint }) =>
          document.querySelector('#rewind-slider').valueAsNumber === head &&
          !document.querySelector('#play-pause-btn').textContent.includes('Branch here') &&
          document.querySelector('#acc-hash').textContent === fingerprint,
        { head, fingerprint },
      );
      for (let i = 0; i < 6; i++) {
        await click('#reset-btn');
        await click('#step-btn');
        await wait(() => document.querySelector('#rewind-slider').max === '1');
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        resources.push((await counters())['perf-memory'].split(' / ').map(Number));
      }
      await writeFile(
        'test-results/soak.json',
        JSON.stringify(
          {
            browser: browser.version(),
            viewport: page.viewportSize(),
            renderer: 'SwiftShader',
            series,
            resources,
          },
          null,
          2,
        ) + '\n',
      );
      console.log('Reset geometry and texture counts', resources);
      for (const [g, t] of resources.slice(1)) {
        assert.ok(g <= resources[0][0] + 1 && t <= resources[0][1] + 1, 'Resource growth after reset');
      }
    }
    await click('#reset-btn');
    const local = new URL(url);
    local.searchParams.set('local', '1');
    await page.goto(local.href);
    await wait(() => document.querySelector('#perf-backend').textContent === 'Local');
    await click('#step-btn');
    await wait(() => document.querySelector('#rewind-slider').max === '1');
    assert.deepEqual(errors, []);
    await page.close();
    await checkFallbacks(browser, url);
    await checkPresentation(browser, url);
    await checkStillness(browser, url);
    await checkBriefing(browser, url);
    await checkEras(browser, url);
    await checkFormations(browser, url);
    await checkFortress(browser, url);
    if (process.env.BATTLELAB_SOAK === '1') await checkLongBattle(browser, url);
    console.log('Passed WebGL2 playback, file I/O, review, fork, reset, preset, camera and resize', url);
  } finally {
    if (errors.length) console.error(errors);
  }
} finally {
  await browser.close();
  await server?.close();
}
