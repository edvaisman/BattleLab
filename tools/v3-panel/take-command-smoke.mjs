// Production Worker / local field test. All commands enter through real UI.
// The checkpoint read observes saved game data, without a simulation test hook.
import { strict as assert } from 'node:assert';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const field = process.argv.includes('--field');
const port = 4212;
const server = await preview({
  configFile: false,
  root: process.env.BATTLELAB_STATIC_ROOT || 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port, strictPort: true },
});
const url = 'http://127.0.0.1:' + port + '/';

async function exercise(browser, local) {
  const viewport = local ? { width: 1280, height: 800 } : { width: 390, height: 844 };
  const page = await browser.newPage({ viewport, hasTouch: true, isMobile: !local });
  page.setDefaultTimeout(35000);
  const name = browser.browserType().name() + (local ? '-desktop-local' : '-phone-worker');
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  const tap = (selector) => page.locator(selector).tap();
  const tick = () => page.locator('#rewind-slider').evaluate((s) => s.valueAsNumber);
  const wait = (n) =>
    page.waitForFunction((t) => document.querySelector('#rewind-slider').valueAsNumber >= t, n);
  const capture = async (label) => {
    if (process.env.V3_CAPTURES)
      await page.screenshot({ path: process.env.V3_CAPTURES + '/' + name + '-' + label + '.png' });
  };
  const checkpoint = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('battlelab-recovery', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result,
              get = db.transaction('sessions').objectStore('sessions').getAll();
            get.onerror = () => reject(get.error);
            get.onsuccess = () => {
              const c = get.result.at(-1);
              db.close();
              resolve(
                c && {
                  ui: c.ui,
                  setup: c.scenario.id,
                  field: c.scenario.mission.commandRules,
                  vision: c.snapshot.mission.generalDecision?.sides.map((d) => d.vision),
                  tick: c.snapshot.tick,
                  orders: c.scenario.mission.orders,
                  score: c.snapshot.mission.score.present,
                  locks: c.snapshot.mission.groups.map((g) => g.lock),
                  decisions: c.snapshot.mission.generalDecision?.sides.map((d) => d.reviewCount),
                },
              );
            };
          };
        }),
    );
  const step = async () => {
    const t = await tick();
    await tap('#step-btn');
    await wait(t + 1);
    assert.equal(await tick(), t + 1);
  };
  const choose = (selector, value) => page.selectOption(selector, value);
  try {
    await page.goto(url + (local ? '?local&setup' : ''));
    await page.waitForSelector('#battle-launcher[open]');
    await choose('#launch-role', 'play-1');
    await tap('#launch-go');
    await page.waitForSelector('#take-command-hud:not([hidden])');
    await wait(22);
    await tap('#cmd-pause');
    await page.waitForFunction(() => document.querySelector('#cmd-pause').disabled);
    assert.equal(await page.textContent('#perf-backend'), local ? 'Local' : 'Worker');
    assert.equal(
      await page.locator('#preset-select').evaluate((el) => getComputedStyle(el).colorScheme),
      'dark',
      'keep native battle picker legible on WebKit',
    );
    assert.equal(await page.inputValue('#cmd-side'), 'play-1');
    assert.equal(await page.isEnabled('#cmd-side'), true);
    // A named profile displays its alias. Check actual access in the save below.
    assert.match(await page.textContent('#cmd-plans'), field ? /Daring · Alexander/ : /Reports only/);
    await tap('#cmd-add');
    await tap('#cmd-groups button:nth-child(2)');
    const selected = () => page.locator('#cmd-groups [aria-pressed=true]').count();
    assert.equal(await selected(), 2);
    await choose('#cmd-order', 'hold');
    await capture('plan');
    const fit = await page.locator('#take-command-hud').evaluate((el) => {
      const box = el.getBoundingClientRect(),
        dock = document.querySelector('#bottom-dock').getBoundingClientRect();
      return (
        box.width <= innerWidth &&
        box.left >= 0 &&
        box.bottom <= dock.top + 1 &&
        el.scrollWidth <= el.clientWidth + 2
      );
    });
    assert.ok(fit, name + ' layout');
    await tap('#cmd-map-toggle');
    assert.ok(await page.isVisible('#cmd-map'));
    await capture('map');
    await tap('#cmd-map-toggle');
    // A secondary pointer or cancellation cannot create a selection or a command.
    const pointer = (id, kind, x) =>
      page.locator('#viewport canvas').dispatchEvent('pointer' + kind, {
        pointerType: 'touch',
        pointerId: id,
        isPrimary: id === 23,
        clientX: x,
        clientY: 300,
        button: 0,
        bubbles: true,
      });
    await pointer(23, 'down', 170);
    await pointer(24, 'down', 220);
    await pointer(24, 'move', 200);
    await pointer(24, 'cancel', 200);
    await pointer(23, 'up', 170);
    assert.equal(await selected(), 2);
    const start = await tick();
    await tap('#cmd-send');
    await page.waitForFunction(() => document.querySelector('#cmd-result').textContent.includes('pending'));
    await step();
    await page.waitForFunction(() => document.querySelector('#cmd-result').textContent.includes('accepted'));
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    // The order and the step each have a separate, asynchronous transaction.
    // Await the stepped snapshot before checking the delivered locks.
    const until = Date.now() + 35000;
    let saved;
    do {
      saved = await checkpoint();
      if (saved?.tick === start + 1) break;
      await page.evaluate(() => new Promise(requestAnimationFrame));
    } while (Date.now() < until);
    assert.equal(saved?.tick, start + 1, 'saved the stepped tick on pagehide');
    if (field) {
      assert.equal(saved.setup, 'v4_wooded_valley');
      assert.equal(saved.field, 'profiles-v8');
      assert.deepEqual(saved.vision, ['fair-reports', 'fair-reports']);
    }
    assert.equal(saved.orders.length, 2);
    assert.deepEqual(
      saved.orders.map((o) => [o.tick, o.order]),
      [
        [start + 1, 'hold'],
        [start + 1, 'hold'],
      ],
    );
    assert.equal(saved.ui.controlledSide, 1);
    assert.deepEqual(
      saved.orders.map((o) => o.group),
      saved.ui.selectedGroupIds,
    );
    assert.equal(saved.locks.filter((l) => l === 'hold').length, 2);
    assert.ok(saved.decisions.every((n) => n > 0));
    console.log(name, 'two orders confirmed', start + 1, saved.decisions);
    await page.reload();
    await tap('#launch-continue');
    await page.waitForSelector('#take-command-hud:not([hidden])');
    await wait(saved.tick);
    assert.equal(await tick(), saved.tick);
    assert.equal(await selected(), 2);
    console.log(name, 'continued saved tick', saved.tick);
    assert.equal(await page.inputValue('#cmd-side'), 'play-1');
    await step();
    await choose('#cmd-order', 'release');
    await tap('#cmd-send');
    await step();
    await page.waitForFunction(() => document.querySelector('#cmd-result').textContent.includes('achieved'));
    await step();
    const latest = await tick();
    await tap('#cmd-history summary');
    // The native <details> toggle is queued after the tap. The summary and
    // the four rows are written together by its debrief handler.
    await page.waitForFunction(
      () =>
        document.querySelector('#cmd-history').open &&
        document.querySelector('#cmd-summary').textContent.startsWith('4 delivered'),
    );
    assert.equal((await page.innerText('#cmd-log')).match(/Hold here/g)?.length, 2);
    assert.equal((await page.innerText('#cmd-log')).match(/Hand back/g)?.length, 2);
    await tap('#cmd-previous');
    await page.waitForFunction(() => document.querySelector('#cmd-send').textContent.includes('Branch'));
    const branchTick = await tick();
    assert.equal(branchTick, saved.tick + 1);
    await tap('#cmd-latest');
    await wait(latest);
    await tap('#cmd-previous');
    await page.waitForFunction(() => document.querySelector('#cmd-send').textContent.includes('Branch'));
    await choose('#cmd-order', 'join');
    await tap('#cmd-send');
    await page.waitForFunction(() => !document.querySelector('#cmd-send').textContent.includes('Branch'));
    await step();
    console.log(name, 'forked at', branchTick);
    await tap('#cmd-save');
    await page.waitForSelector('#m-branches:not([hidden])');
    assert.match(
      await page.locator('#m-branch').evaluate((s) => s.selectedOptions[0]?.textContent),
      new RegExp('tick ' + branchTick),
    );
    await tap('#m-branch-json');
    const previous = JSON.parse(await page.inputValue('#m-payload'));
    assert.deepEqual(
      previous.mission.orders.map((o) => o.order),
      ['hold', 'hold', 'release', 'release'],
    );
    await tap('#m-export');
    const current = JSON.parse(await page.inputValue('#m-payload'));
    assert.deepEqual(
      current.mission.orders.map((o) => o.order),
      ['hold', 'hold', 'join', 'join'],
    );
    assert.equal(current.seed, previous.seed);
    await capture('branch');
    assert.deepEqual(errors, []);
    console.log(name, 'continue, release, rewind, latest, fork, both order tapes passed', branchTick);
  } catch (e) {
    console.error(name, errors, (await page.locator('body').innerText()).slice(0, 780));
    await capture('error');
    throw e;
  } finally {
    await page.close();
  }
}

try {
  for (const engine of process.argv.includes('--webkit-only')
    ? [webkit]
    : process.argv.includes('--webkit')
      ? [chromium, webkit]
      : [chromium]) {
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : {
            executablePath: process.env.CHROMIUM_PATH,
            args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
          },
    );
    try {
      await exercise(browser, false);
      await exercise(browser, true);
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
