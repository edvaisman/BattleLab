// Production bundle only. No app debug state or screenshot interpretation.
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { tsImport } from 'tsx/esm/api';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { exercise } from './v3-review-smoke.mjs';
const { digestState } = await tsImport('../packages/simulation-core/src/digest.ts', import.meta.url);

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { port: 4192, host: '127.0.0.1', strictPort: true },
});
const url = 'http://127.0.0.1:4192/BattleLab/';
const reports = [];
const has = (flag) => process.argv.includes('--' + flag);
async function test(name) {
  const engine = name === 'webkit' ? webkit : chromium;
  const browser = await engine.launch(
    name === 'webkit'
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  const errors = [],
    info = { name, version: browser.version(), viewport: [], errors };
  reports.push(info);
  const p = await browser.newPage({
    viewport: { width: 390, height: 780 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
  p.setDefaultTimeout(60000);
  p.on('console', (m) => {
    if (
      m.type() === 'error' ||
      /shader error|Using built-in geometry|keeping procedural perimeter|Missing fortress node/i.test(
        m.text(),
      )
    ) {
      console.error(m.text());
      errors.push(m.text());
    }
  });
  p.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  p.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.url());
  });
  const capture = async (file) => {
    const folder = process.env.V3_CAPTURES;
    if (!folder) return;
    await mkdir(folder, { recursive: true });
    await p.screenshot({ path: folder + '/' + name + '-' + file + '.png', animations: 'disabled' });
  };
  const check = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 60000 });
  const tap = async (s) => {
    await p.locator(s).tap();
  };
  const tab = (a) => tap('[data-page="' + a + '"]');
  const select = (s, v) => p.selectOption(s, String(v));
  const get = (s) => p.textContent(s);
  const tick = () => p.locator('#rewind-slider').evaluate((slider) => slider.valueAsNumber);
  const waitTicks = (t) => check((n) => document.querySelector('#rewind-slider').valueAsNumber >= n, t);
  const download = async (button) => {
    const event = p.waitForEvent('download');
    await tap(button);
    return JSON.parse(await readFile(await (await event).path(), 'utf8'));
  };
  const layout = async (width, height, section) => {
    await p.setViewportSize({ width, height });
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const result = await p.evaluate(() => {
      const dialog = document.querySelector('#mission-panel');
      const outside = [];
      for (const node of dialog.querySelectorAll('button,select,input,textarea')) {
        const b = node.getBoundingClientRect();
        if (b.width && (b.left < -1 || b.right > innerWidth + 1 || b.height < 38 || b.width < 32))
          outside.push([node.id, b.left, b.right, b.width, b.height]);
      }
      const panel = dialog.getBoundingClientRect();
      const scroll = dialog.querySelector('.m-scroll');
      return {
        width: innerWidth,
        height: innerHeight,
        over: Math.max(scroll.scrollWidth - scroll.clientWidth, dialog.scrollWidth - dialog.clientWidth),
        bottom: panel.bottom,
        outside,
      };
    });
    info.viewport.push({ ...result, section });
    assert.ok(
      result.bottom <= height + 1 && result.over <= 2 && !result.outside.length,
      JSON.stringify(result),
    );
  };
  try {
    console.log('Start', name, info.version);
    if (has('root')) {
      await p.goto(url);
      await p.waitForSelector('#battle-launcher[open]');
      assert.equal(await p.inputValue('#launch-mode'), 'deathmatch');
      await tap('#launch-more');
      await tap('[data-game="v3_court"]');
      assert.equal(await p.inputValue('#m-engine'), 'command-v1');
    }
    // The compatibility fixture has its own explicit deep link.
    await p.goto(url + '?mission=court');
    await p.waitForSelector('#mission-open:not([hidden])');
    await check(() => document.querySelector('#perf-backend').textContent.includes('Worker'));
    assert.equal(await get('#acc-total'), '48');
    assert.equal(await p.inputValue('#preset-select'), 'v3_court');
    await check(() => {
      const art = document.querySelector('#perf-art').dataset;
      return Number(art.mounted) > 0 && art.fortress === 'true';
    });
    info.animatedRiders = Number(await p.getAttribute('#perf-art', 'data-mounted'));
    info.fortress = true;
    await capture('courtyard');
    await tap('#mission-open');
    await layout(390, 780, 'overview');
    await capture('briefing');
    await tab('settings');
    await layout(320, 568, 'settings');
    await p.fill('#m-limit', '160');
    await p.fill('#m-stock', '75');
    await tap('#m-apply');
    assert.equal(await get('#m-time'), '2:40 left');
    await tap('#m-map');
    await select('#m-group', 1);
    await layout(812, 375, 'groups');
    await layout(390, 780, 'groups');
    await select('#m-drill', 'bold');
    await tap('#m-apply-group');
    await tap('[data-order="hold"]');
    await check(() => document.querySelector('#m-lock').textContent.includes('tick 1'));
    console.log(name, 'mission and orders');
    await tap('#m-play');
    await waitTicks(12);
    await tap('#mission-open');
    await tab('groups');
    await check(() => document.querySelector('#m-lock').textContent.includes('Manual control'));
    assert.equal(await get('#m-order'), 'Hold position');
    await tap('#m-chart-panel summary');
    await check(() => document.querySelector('#m-chart-summary').textContent.includes('within 4'));
    await layout(320, 568, 'formation');
    await tap('#m-chart-map');
    await check(() => document.querySelector('#m-chart-picked').textContent.includes('Selected'));
    const positionTick = await tick();
    const owner = await get('#m-chart-picked');
    await tap('#m-chart-back');
    await check(
      (t) =>
        document.querySelector('#m-chart-time').textContent.startsWith('Tick ' + Math.max(0, t - 20) + ' '),
      positionTick,
    );
    await tap('#m-chart-last');
    await check(
      (t) => document.querySelector('#m-chart-time').textContent.startsWith('Tick ' + t + ' '),
      positionTick,
    );
    assert.equal(await get('#m-chart-picked'), owner);
    await tap('#m-chart-largest');
    assert.match(await get('#m-chart-picked'), /Largest gap/);
    await tap('#m-chart-panel summary');
    info.slotReview = positionTick;
    await tab('replay');
    await layout(390, 780, 'replay');
    await tap('#m-save');
    await check(() => document.querySelector('#m-recovery').textContent.includes('courtyard'));
    const at = await tick();
    info.savedTick = at;
    assert.ok(at >= 12);
    const pendingMovie = p.waitForEvent('download');
    await tap('#m-recording');
    const movie = await pendingMovie;
    assert.match(movie.suggestedFilename(), /\.html$/);
    info.recording = await exercise(browser, await readFile(await movie.path(), 'utf8'));
    assert.equal(info.recording.start, 0);
    assert.equal(info.recording.end, at);
    await p.bringToFront();
    const saved = await download('#m-export');
    assert.equal(saved.formations[1].drill, 'bold');
    assert.equal(saved.mission.orders[0].order, 'hold');
    assert.equal(saved.mission.stock, 75);
    assert.deepEqual(JSON.parse(await p.inputValue('#m-payload')), saved);
    const report = await download('#m-report');
    assert.deepEqual(JSON.parse(await p.inputValue('#m-payload')), report);
    assert.equal(report.decisions.groups[1].lock, 'hold');
    assert.equal(report.tick, at);
    await tap('#m-copy');
    await p.waitForSelector('#m-url');
    const share = await p.inputValue('#m-url');
    assert.ok(share.startsWith(url + '#battle='));
    info.shareBytes = share.length;
    // Simulate silent file refusal and blocked clipboard. Exercise selection
    // from real touch controls inside the dialog, without reading app state.
    await p.evaluate(() => {
      HTMLAnchorElement.prototype.click = function () {
        if (this.download.startsWith('battlelab-tick-')) throw new DOMException('Blocked', 'NotAllowedError');
      };
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new DOMException('Denied', 'NotAllowedError');
          },
        },
      });
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: ({ files }) => files.length === 1 && files[0].type === 'application/json',
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => {
          throw new DOMException('Cancelled', 'AbortError');
        },
      });
    });
    await tap('#m-report');
    assert.match(await get('#m-delivery'), /blocked/);
    await tap('#m-copy-text');
    await check(() => document.querySelector('#m-delivery').textContent.includes('selection menu'));
    assert.ok(
      await p
        .locator('#m-payload')
        .evaluate((t) => t.selectionStart === 0 && t.selectionEnd === t.value.length),
    );
    assert.equal(JSON.parse(await p.inputValue('#m-payload')).tick, at);
    await tap('#m-share-file');
    await check(() => document.querySelector('#m-delivery').textContent.includes('cancelled'));
    await tap('#m-export');
    assert.match(await get('#m-delivery'), /requested/);
    const pasteText = await p.inputValue('#m-payload');
    assert.deepEqual(JSON.parse(pasteText), saved);
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.testWritten = text;
          },
        },
      }),
    );
    await tap('#m-copy-text');
    assert.equal(await p.evaluate(() => window.testWritten), pasteText);
    await tap('#m-paste');
    await p.fill('#m-entry', '<bad>');
    await tap('#m-check-text');
    assert.ok(await p.locator('#m-load-text').isHidden());
    assert.match(await get('#m-checked'), /Invalid/);
    await layout(320, 568, 'export');
    await layout(390, 780, 'paste');
    assert.equal(await tick(), at);
    info.blockedExport = true;
    console.log(name, 'copied while blocked', at);
    // Fixture for the retired key. Its arbitrary payload must never be
    // installed as a live world. Only the validated order tape can travel.
    const earlier = structuredClone(saved);
    earlier.mission.revision = 4;
    earlier.name = 'Earlier preview fixture';
    const data = {
      format: 'battlelab-v3.0-candidate.4',
      scenario: earlier,
      written: 1,
      snapshot: { tick: 3 },
    };
    await p.evaluate(
      (entry) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('battlelab-recovery', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result,
              tx = db.transaction('sessions', 'readwrite');
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onabort = () => reject(tx.error);
            tx.objectStore('sessions').put(entry, 'latest');
          };
        }),
      { ...data, fingerprint: digestState(data) },
    );
    console.log(name, 'checkpoint', at);
    await p.reload();
    await tap('#mission-open');
    await tab('replay');
    await check(() => !document.querySelector('#m-resume').disabled);
    await check(() => !document.querySelector('#m-older').hidden);
    const recovered = await download('#m-old-setup');
    assert.equal(recovered.name, earlier.name);
    assert.deepEqual(recovered.mission.orders, saved.mission.orders);
    info.previousSetup = true;
    await tap('#m-resume');
    await waitTicks(at);
    assert.equal(await tick(), at);
    assert.equal(Number(await p.getAttribute('#rewind-slider', 'min')), at);
    await tap('#step-btn');
    await waitTicks(at + 1);
    await tap('#mission-open');
    await tab('groups');
    await select('#m-group', 1);
    await tap('[data-order="release"]');
    await check(() => document.querySelector('#m-lock').textContent.includes('release'));
    await tap('#m-focus');
    await tap('#step-btn');
    await waitTicks(at + 2);
    await tap('#mission-open');
    await tab('groups');
    assert.equal(await get('#m-lock'), 'Under local control.');
    await tap('#mission-close');
    await tap('[data-cam=topdown]');
    await tap('[data-speed="2"]');
    await tap('#play-pause-btn');
    await waitTicks(at + 7);
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await check(() => document.querySelector('#play-pause-btn').textContent.includes('Resume'));
    const restored = await p.evaluate(() => {
      const gl = document.querySelector('#viewport canvas').getContext('webgl2');
      const ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) return false;
      gl.canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 200), {
        once: true,
      });
      ext.loseContext();
      return true;
    });
    info.context = restored;
    if (restored) {
      await check(() => document.querySelector('#viewport').dataset.graphics === 'restored');
      const t = await tick();
      await tap('#step-btn');
      await waitTicks(t + 1);
    }
    console.log(name, 'recovered', restored);
    await p.goto(share);
    // Exercise a reload of the actual shared world. The HTML load event is
    // earlier than the async scenario decode and first presented frame.
    await check(() => {
      const art = document.querySelector('#perf-art').dataset;
      return (
        document.querySelector('#m-stock').value === '75' &&
        Number(art.mounted) > 0 &&
        art.fortress === 'true'
      );
    });
    await p.reload();
    await check(() => {
      const art = document.querySelector('#perf-art').dataset;
      return Number(art.mounted) > 0 && art.fortress === 'true';
    });
    await tap('#mission-open');
    await tab('replay');
    assert.match(await get('#m-tape'), /1 player orders/);
    // Use a different board name to detect a no-op. Edits invalidate a checked paste.
    const outgoing = JSON.parse(pasteText);
    outgoing.name = 'Copied on another device';
    await tap('#m-paste');
    await p.fill('#m-entry', pasteText);
    await tap('#m-check-text');
    assert.ok(await p.locator('#m-load-text').isVisible());
    await p.fill('#m-entry', JSON.stringify(outgoing));
    assert.ok(await p.locator('#m-load-text').isHidden());
    await tap('#m-check-text');
    await tap('#m-load-text');
    await check(() => document.querySelector('#mission-title').textContent === 'Copied on another device');
    assert.equal(await tick(), 0);
    await tab('replay');
    assert.deepEqual(await download('#m-export'), outgoing);
    info.pasteRoundTrip = true;
    await tab('settings');
    assert.equal(await p.inputValue('#m-stock'), '75');
    if (!(await p.locator('#m-variants').evaluate(n=>n.open))) await tap('#m-variants summary');
    await select('#m-preset', 'district');
    await tap('#m-load');
    await check(() => document.querySelector('#acc-total').textContent.replace(/\D/g, '') === '2000');
    await tab('replay');
    assert.match(await get('#m-device'), /60 platforms/);
    await tap('#m-play');
    await waitTicks(6);
    await tap('#mission-open');
    await layout(1024, 768, 'overview');
    await layout(1320, 768, 'overview');
    await tab('settings');
    if (!(await p.locator('#m-variants').evaluate(n=>n.open))) await tap('#m-variants summary');
    await select('#m-preset', 'district');
    await tap('#m-load');
    await check(() => document.querySelector('#m-measure').textContent === 'Squares');
    await tab('groups');
    await tap('[data-order="plaza-d"]');
    await check(() => document.querySelector('#m-lock').textContent.includes('plaza-d'));
    await tap('#m-play');
    await waitTicks(5);
    await tap('#mission-open');
    await tab('groups');
    await check(() => document.querySelector('#m-extra').textContent.includes('Square D'));
    await tab('overview');
    await capture('district');
    info.redirect = true;
    await tab('settings');
    if (!(await p.locator('#m-variants').evaluate(n=>n.open))) await tap('#m-variants summary');
    await select('#m-preset', 'relay');
    await select('#m-opponent', 'peer');
    await tap('#m-load');
    await check(() => document.querySelector('#acc-total').textContent === '80');
    await tap('#mission-close');
    console.log(name, 'rosters');
    // Emulated high-DPI software GPUs share two host CPUs with the long runs.
    // Exercise full population inside the small touch viewport too.
    await p.setViewportSize({ width: 420, height: 810 });
    await select('#preset-select','more');
    await tap('[data-game="siege_10k"]');
    await check(() => document.querySelector('#mission-open').hidden);
    if (
      !(await p.locator('#left-drawer').isVisible()) ||
      (await p.locator('#left-drawer').evaluate((e) => e.classList.contains('collapsed')))
    )
      await tap('#toggle-left-btn');
    await tap('[data-tab=left-io]');
    const legacy = await download('#export-scenario-btn');
    console.log(name, 'legacy export');
    assert.equal(legacy.mission, undefined);
    await tap('#mission-clone');
    await tab('replay');
    const migrated = await download('#m-export');
    assert.deepEqual(migrated.formations, legacy.formations);
    assert.equal(migrated.mission.kind, 'hold');
    console.log(name, 'converted all', migrated.formations.length, 'groups');
    await tap('#m-play');
    await waitTicks(3);
    await tap('#play-pause-btn');
    assert.equal((await get('#acc-total')).replace(/\D/g, ''), '10000');
    info.largeTick = await tick();
    await capture('grand');
    await p.goto(url + '?mission=siege_10k#setup=7');
    await check(() => document.querySelector('#acc-total').textContent.replace(/\D/g, '') === '10000');
    await tap('#mission-open');
    await tab('replay');
    const publicEight = await download('#m-export');
    assert.equal(publicEight.mission.revision, 7);
    assert.equal(publicEight.mission.seconds, 480);
    assert.equal(publicEight.commanders, undefined);
    assert.deepEqual(publicEight.formations, migrated.formations);
    await tap('#m-copy');
    await check(() => document.querySelector('#m-url').value.endsWith('?mission=siege_10k#setup=7'));
    await tab('groups');
    await check(() => document.querySelector('#m-stats').textContent.includes('On objective'));
    await select('#m-group', 2);
    await check(() => document.querySelector('#m-stats').textContent.includes('Formation width'));
    await tap('#m-play');
    await waitTicks(15);
    await tap('#play-pause-btn');
    await tap('#mission-open');
    await tab('groups');
    await select('#m-group', 2);
    await check(() => document.querySelector('#m-stats').textContent.includes('Queue point'));
    assert.match(await get('#m-stats'), /In queue behindWest vanguard/);
    await select('#m-group', 1);
    await check(() => document.querySelector('#m-stats').textContent.includes('Entrance lane'));
    assert.match(await get('#m-stats'), /Entrance lane-14, -18/);
    info.courtyardQueue = true;
    info.classicSiege = true;
    await p.goto(url + '?mission=grand#styles=Daring.Cautious.4');
    await check(() => document.querySelector('#acc-total').textContent.replace(/\D/g, '') === '10000');
    await tap('#mission-open');
    await tab('replay');
    const contrast = await download('#m-export');
    assert.equal(contrast.mission.revision, 4);
    assert.match(await get('#m-build'), /· 3\.4\b/);
    assert.equal(contrast.formations.length, 21);
    assert.deepEqual(contrast.commanders.sides, [
      { aggression: 95, creativity: 90, discipline: 25 },
      { aggression: 15, creativity: 35, discipline: 85 },
    ]);
    await tap('#m-copy');
    await check(() =>
      document.querySelector('#m-url').value.endsWith('?mission=grand#styles=Daring.Cautious.4'),
    );
    await tab('groups');
    await select('#m-group', '1');
    await tap('#m-chart-panel summary');
    await check(() => document.querySelector('#m-chart-summary').textContent.includes('of 600'));
    await tab('settings');
    await tap('#m-current-copy');
    assert.equal(await tick(),0);
    assert.equal(await p.inputValue('#m-engine'),'command-v1');
    assert.equal(await p.inputValue('#m-gen-0'),'fair');
    assert.equal(await p.inputValue('#m-gen-1'),'fair');
    assert.ok(await p.isHidden('#m-current-copy'));
    await tab('replay');
    const copy=await download('#m-export');
    assert.ok((await get('#m-build')).includes('Command trial · 3.' + copy.mission.revision + ' ·'));
    assert.equal(copy.mission.revision,migrated.mission.revision);
    assert.deepEqual(copy.mission.orders,contrast.mission.orders);
    assert.deepEqual(copy.formations,contrast.formations);
    assert.deepEqual(copy.commanders,contrast.commanders);
    assert.equal(copy.seed,contrast.seed);
    assert.deepEqual(await download('#m-branch-json'),contrast);
    info.rulesCopy = true;
    info.contrast = true;
    console.log(name, 'loaded 10k opposing styles and verified slot ownership controls');
    await p.goto(url + '?mission=court&local');
    await check(() => document.querySelector('#perf-backend').textContent.includes('Local'));
    await tap('#step-btn');
    await waitTicks(1);
    info.local = true;
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(info));
  } catch (error) {
    console.error(
      name,
      'failure',
      await p
        .evaluate(() =>
          Object.fromEntries(
            [
              '#m-feedback',
              '#m-order',
              '#m-lock',
              '#perf-backend',
              '#m-recovery',
              '#mission-open',
              '#play-pause-btn',
              '.graphics-help',
            ].map((s) => [s, document.querySelector(s)?.textContent?.trim().slice(0, 110)]),
          ),
        )
        .catch(() => null),
    );
    throw error;
  } finally {
    await browser.close();
  }
}
try {
  if (!has('webkit-only')) await test('chromium');
  if (has('webkit') || has('webkit-only')) await test('webkit');
} finally {
  server.httpServer.close();
  if (process.env.V3_SMOKE_RESULT)
    await writeFile(process.env.V3_SMOKE_RESULT, JSON.stringify(reports, null, 2) + '\n');
}
