/** Verify the reduced rendering path using the same portable game.
 * Observe the public controls, wall time and DOM. No test driver touches the model. */
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const file = resolve(process.argv[2]),
  prefix = process.argv[3];
const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
const reaction = process.argv.includes('--reaction');
const game =
  'mission=v3_contested_ridge&contest=points&seed=' +
  (reaction ? 18100002 : 18100000) +
  '&generals=disciplined-v1.daring-v1';
const exchange = reaction || process.argv.includes('--exchange');
const query = '?' + game + '&view=map&group=' + (reaction ? 'side1_5' : exchange ? 'side1_8' : 'side1_10');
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
    for (const mobile of exchange ? [engine === webkit] : [false, true]) {
      const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const id = engine.name() + '-' + (mobile ? 'mobile' : 'desktop');
      const p = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
      p.setDefaultTimeout(90000);
      const errors = [],
        external = [];
      const url = engine === webkit ? pathToFileURL(file).href : 'http://127.0.0.1:4289/offline.html';
      if (engine === chromium)
        await p.route(url + '*', (r) => r.fulfill({ path: file, contentType: 'text/html; charset=utf-8' }));
      p.on('request', (r) => {
        if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) external.push(r.url());
      });
      p.on('pageerror', (e) => errors.push(e.message));
      const press = (s) => (mobile ? p.tap(s) : p.click(s));
      try {
        await p.goto(url + query + (mobile ? '&local' : ''));
        await p.waitForSelector('#live-map-dialog[open]');
        await p.waitForFunction(() => document.getElementById('live-map-groups').options.length === 20);
        assert.equal(await p.inputValue('#live-map-groups'), reaction ? '14' : exchange ? '17' : '19');
        assert(await p.locator('#live-map-dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
        const opening = await p.textContent('#live-map-readout');
        assert.match(opening, /3,?000 on map/);
        assert.match(await p.textContent('#live-map-sides'), /Disciplined.*Daring/);
        assert.equal(await p.inputValue('#live-map-speed'), '1');
        await press('#live-map-play');
        await p.waitForFunction(() => document.getElementById('rewind-slider').valueAsNumber >= 30);
        await p.waitForFunction(() =>
          document.getElementById('live-map-orders').textContent.includes('Now '),
        );
        const order = await p.textContent('#live-map-orders');
        if (reaction) {
          assert.match(await p.textContent('#live-map-selected'), /Indigo Right Archers/);
          await p.selectOption('#live-map-speed', '4');
          const view = async (from, until, match) => {
            await p.waitForFunction(
              ([n, value]) => {
                const t = document.getElementById('rewind-slider').valueAsNumber;
                const status = document.getElementById('live-map-orders').textContent;
                return t >= n && status.includes(value) && status.includes('Cover');
              },
              [from, match],
              { timeout: 240000 },
            );
            const state = await p.evaluate(() => ({
              tick: document.getElementById('rewind-slider').valueAsNumber,
              order: document.getElementById('live-map-orders').textContent,
            }));
            assert(state.tick >= from && state.tick < until);
            return state;
          };
          const before = await view(1020, 1520, 'Protect the objective');
          const after = await view(1520, 2320, 'Advance');
          await press('#live-map-play');
          await p.waitForFunction(() => document.querySelector('#live-map-play').textContent === 'Resume');
          assert.deepEqual(errors, []);
          assert.deepEqual(external, []);
          if (prefix) await p.screenshot({ path: prefix + '-' + id + '.png' });
          console.log(JSON.stringify({ id, sha256, opening: order, before, after }));
          continue;
        }
        if (exchange) {
          assert.match(order, /Sweep/);
          assert.match(await p.textContent('#live-map-selected'), /Indigo Left Wardens/);
          await p.selectOption('#live-map-speed', '4');
          await p.waitForFunction(
            () => document.querySelector('#live-map-orders').textContent.includes('Hold near edge'),
            undefined,
            { timeout: 180000 },
          );
          await press('#live-map-play');
          await p.waitForFunction(() => document.querySelector('#live-map-play').textContent === 'Resume');
          const answer = await p.textContent('#live-map-orders');
          const clock = await p.textContent('#live-map-readout');
          const tick = +(await p.inputValue('#rewind-slider'));
          assert(tick >= 820);
          assert.match(answer, /Protect the objective/);
          assert.deepEqual(errors, []);
          assert.deepEqual(external, []);
          if (prefix) await p.screenshot({ path: prefix + '-' + id + '.png' });
          await p.selectOption('#live-map-groups', '13');
          await p.waitForFunction(() =>
            document.querySelector('#live-map-orders').textContent.includes('Cover'),
          );
          console.log(
            JSON.stringify({
              id,
              sha256,
              tick,
              clock,
              order,
              answer,
              archers: await p.textContent('#live-map-orders'),
            }),
          );
          continue;
        }
        assert.match(order, /Reinforce|Deploy reserves/);
        const { rows, refresh } = await p.evaluate(async () => {
          const rows = [];
          const el = (id) => document.getElementById(id);
          const end = performance.now() + 30000;
          const refresh = [];
          let previous = '';
          const observer = new MutationObserver(() => {
            const text = el('live-map-readout').textContent;
            if (text === previous) return;
            previous = text;
            refresh.push(Math.round(performance.now()));
          });
          observer.observe(el('live-map-readout'), { childList: true });
          while (rows.length < 12 && performance.now() < end) {
            const tick = el('rewind-slider').valueAsNumber;
            if (tick > (rows.at(-1)?.tick ?? 0))
              rows.push({
                tick,
                time: Math.round(performance.now()),
                map: el('live-map-readout').textContent,
                rendered: el('acc-rendered').textContent,
                simulated: el('acc-indiv').textContent,
                driver: el('perf-backend').textContent,
              });
            await new Promise((resolve) => setTimeout(resolve, 650));
          }
          observer.disconnect();
          return { rows, refresh };
        });
        assert.equal(rows.length, 12);
        assert(refresh.length >= 2);
        for (const row of rows) {
          assert.equal(row.rendered, '0');
          assert.equal(+row.simulated.replace(/\D/g, ''), 3000);
          assert.equal(row.driver, mobile ? 'Local' : 'Worker');
        }
        const playback = (50 * (rows.at(-1).tick - rows[0].tick)) / (rows.at(-1).time - rows[0].time);
        await press('#live-map-play');
        await p.waitForFunction(() => document.getElementById('live-map-play').textContent === 'Resume');
        await p.selectOption('#live-map-speed', '2');
        assert.equal(await p.locator('.speed-btn.active').getAttribute('data-speed'), '2');
        await p.selectOption('#live-map-speed', '1');
        await p.selectOption('#live-map-groups', '5');
        await p.waitForFunction(() =>
          document.getElementById('live-map-orders').textContent.includes('Now '),
        );
        if (prefix) await p.screenshot({ path: prefix + '-' + id + '.png' });
        const stopped = await p.inputValue('#rewind-slider');
        await press('#live-map-close');
        await p.waitForFunction(() => parseInt(document.getElementById('acc-rendered').textContent) > 0);
        assert.equal(await p.inputValue('#rewind-slider'), stopped);
        assert.equal(await p.locator('#live-map-dialog').isVisible(), false);
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        console.log(
          JSON.stringify({
            id,
            sha256,
            version: browser.version(),
            viewport,
            opening,
            order,
            playback,
            refresh,
            rows,
            stopped,
            errors,
            external,
          }),
        );
      } catch (e) {
        if (prefix) await p.screenshot({ path: prefix + '-' + id + '-error.png' }).catch(() => {});
        console.error(id, errors.slice(0, 3), (await p.innerText('body')).slice(0, 165));
        throw e;
      } finally {
        await p.close();
      }
    }
  } finally {
    await browser.close();
  }
}
