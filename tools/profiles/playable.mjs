import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const file = resolve(process.argv[2]);
const download = pathToFileURL(file).href;
const note = process.argv[3];
const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
const once = process.argv.includes('--quick');
const samples = async (page) =>
  page.evaluate(() => {
    const get = (id) => document.getElementById(id).textContent;
    return {
      time: Math.round(performance.now()),
      tick: document.getElementById('rewind-slider').valueAsNumber,
      ...Object.fromEntries(
        [
          'acc-total',
          'acc-indiv',
          'acc-agg',
          'acc-rendered',
          'acc-alive',
          'perf-backend',
          'perf-art',
          'perf-culled',
          'perf-fps',
          'perf-frame-ms',
          'perf-factor',
          'perf-sim-ms',
          'perf-draws',
          'perf-geometry',
        ].map((id) => [id, get(id)]),
      ),
    };
  });
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  try {
    for (const mobile of [false, true]) {
      const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const url = engine === webkit ? download : 'http://127.0.0.1:4289/offline.html';
      const p = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
      const errors = [],
        external = [];
      p.setDefaultTimeout(90000);
      p.on('pageerror', (e) => {
        errors.push(e.message);
        console.error(e.message.slice(0, 180));
      });
      if (engine === chromium)
        await p.route(url + '*', (route) =>
          route.fulfill({ path: file, contentType: 'text/html; charset=utf-8' }),
        );
      p.on('request', (req) => {
        if (/^https?:/.test(req.url()) && !req.url().startsWith(url)) external.push(req.url());
      });
      const press = (s) => (mobile ? p.locator(s).tap() : p.locator(s).click());
      const id = engine.name() + '-' + (mobile ? 'mobile' : 'desktop');
      try {
        await p.goto(url + '?setup' + (mobile ? '&local' : ''));
        await p.waitForSelector('#launch-map', { timeout: 25000 });
        assert.equal(await p.inputValue('#launch-map'), 'v3_contested_ridge');
        assert.equal(await p.inputValue('#launch-mode'), 'authored');
        for (const [s, k] of [
          ['0', 'daring-v1'],
          ['1', 'disciplined-v1'],
        ]) {
          const sel = '#launch-general' + s;
          assert.equal(await p.inputValue(sel), k);
          for (const m of ['balanced-v1', 'daring-v1', 'maneuvering-v1', 'disciplined-v1', 'economical-v1'])
            await p.selectOption(sel, m);
          await p.selectOption(sel, k);
        }
        assert.equal(
          await p.locator('#launch-config').evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
          true,
          'setup width',
        );
        await press('#launch-swap');
        assert.equal(await p.inputValue('#launch-general0'), 'disciplined-v1');
        await press('#launch-swap');
        if (note) await p.screenshot({ path: note + '-' + id + '-setup.png' });
        await p.selectOption('#launch-role', mobile ? 'play-1' : 'watch');
        const start = await samples(p);
        await press('#launch-go');
        await p.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber >= 30);
        const screen = await p.evaluate(() => {
          const gl = document.querySelector('#viewport canvas').getContext('webgl2');
          if (!gl) return 'unknown';
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        });
        const rows = [];
        // Multiple reads of an unrefreshed HUD are a single observation.
        // Include wall time so slow software rendering stays visible.
        for (let i = 0; i < (once ? 2 : 12); i++) {
          const last = rows.at(-1);
          if (last) {
            await p.waitForTimeout(650);
            await p.waitForFunction(
              (tick) => document.getElementById('rewind-slider').valueAsNumber > tick,
              last.tick,
            );
          }
          rows.push(await samples(p));
        }
        assert.equal(new Set(rows.map((r) => r.tick)).size, rows.length);
        if (note) await p.screenshot({ path: note + '-' + id + '-field.png' });
        console.log(
          JSON.stringify({
            id,
            sha256,
            viewport,
            version: browser.version(),
            screen,
            start,
            rows,
            errors,
            external,
          }),
        );
        assert.equal(rows.at(-1)['perf-backend'], mobile ? 'Local' : 'Worker');
        assert.equal(+rows.at(-1)['acc-indiv'].replace(/\D/g, ''), 3000);
        assert.equal(+rows.at(-1)['acc-total'].replace(/\D/g, ''), 3000);
        assert(+rows.at(-1)['acc-rendered'].replace(/\D/g, '') > 0);
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
      } catch (e) {
        console.error(id, JSON.stringify(await samples(p).catch(() => null)), errors.slice(0, 2));
        if (note) await p.screenshot({ path: note + '-' + id + '-error.png' }).catch(() => {});
        throw e;
      } finally {
        await p.close();
      }
    }
  } finally {
    await browser.close();
  }
}
