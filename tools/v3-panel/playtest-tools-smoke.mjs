// Built app. No application test hooks. Use the visible controls and portable
// export to verify the draft and the tape that actually made it into playback.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4287, strictPort: true },
});
const url = 'http://127.0.0.1:4287/';
const mobile = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };
const tap = (p, q) => p.locator(q).tap();
const wait = (p, ticks) =>
  p.waitForFunction((n) => document.querySelector('#rewind-slider').valueAsNumber >= n, ticks);
const tick = (p) => p.locator('#rewind-slider').evaluate((el) => el.valueAsNumber);
async function fits(p, selector) {
  const fit = await p.locator(selector).evaluate((el) => ({
    over: el.scrollWidth - el.clientWidth,
    clipped: [...el.querySelectorAll('button, input, select')]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
      })
      .map((b) => b.id || b.textContent.slice(0, 22)),
  }));
  assert.ok(fit.over <= 2 && !fit.clipped.length, selector + JSON.stringify(fit));
}
async function exportSetup(p) {
  await tap(p, '[data-page=replay]');
  await tap(p, '#m-export');
  return JSON.parse(await p.inputValue('#m-payload'));
}
async function deploy(p, local, capture) {
  const canvas = p.locator('#launch-map-view');
  const position = () => p.textContent('#deploy-position');
  if (!local)
    for (const viewport of [{ width: 320, height: 600 }, { width: 844, height: 390 }, mobile]) {
      await p.setViewportSize(viewport);
      await fits(p, '#battle-launcher');
      await tap(p, '#launch-deploy');
      await p.waitForSelector('#deploy-group');
      await fits(p, '#battle-launcher');
      assert.ok((await canvas.boundingBox()).height > 130);
      await capture('deploy-' + viewport.width);
      await tap(p, '#deploy-cancel');
    }
  await p.selectOption('#launch-map', 'neon_salt_plain_standard');
  await tap(p, '#launch-deploy');
  const initial = await position();
  assert.match(initial, /X -24 · Z 70/);
  const rect = await canvas.boundingBox();
  const pt = (x, z) => ({
    x: rect.x + rect.width * (0.5 + x / 520),
    y: rect.y + rect.height * (0.5 + z / 520),
  });
  const from = pt(-24, 70),
    to = pt(-95, 88);
  const chromiumTouch = !local && p.context().browser().browserType().name() === 'chromium';
  if (chromiumTouch) {
    const session = await p.context().newCDPSession(p);
    const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', from);
    await touch('touchMove', to);
    await touch('touchCancel');
    assert.equal(await position(), initial);
    await touch('touchStart', from);
    await touch('touchMove', to);
    await touch('touchEnd');
    await session.detach();
  } else {
    await p.mouse.move(from.x, from.y);
    await p.mouse.down();
    await p.mouse.move(to.x, to.y, { steps: 3 });
    await p.mouse.up();
  }
  const moved = await position();
  assert.notEqual(moved, initial, await p.textContent('#launch-deploy-panel p'));
  await p.getByRole('button', { name: 'Undo', exact: true }).tap();
  assert.equal(await position(), initial);
  await p.getByRole('button', { name: 'Redo', exact: true }).tap();
  assert.equal(await position(), moved);
  await canvas.press('ArrowLeft');
  await canvas.press('e');
  const changed = await position();
  assert.notEqual(changed, moved);
  await p.locator('#launch-deploy-panel input[type=range]').press('ArrowRight');
  const resized = await position();
  assert.match(resized, /×1.01/);
  await p.touchscreen.tap(rect.x + 1, rect.y + 2);
  await p.waitForSelector('#launch-deploy-panel .invalid');
  assert.equal(await position(), resized);
  p.once('dialog', (dialog) => dialog.dismiss());
  await p.keyboard.press('Escape');
  assert.equal(await position(), resized);
  await tap(p, '#deploy-apply');
  await tap(p, '#launch-more');
  await tap(p, '#launch-more');
  await p.selectOption('#launch-mode', 'authored');
  await p.selectOption('#launch-mode', 'deathmatch');
  await p.selectOption('#launch-map', { index: 0 });
  await p.waitForSelector('#launch-change-warning:visible');
  assert.equal(await p.inputValue('#launch-map'), 'neon_salt_plain_standard');
  await tap(p, '#launch-warning-cancel');
  await p.waitForSelector('#launch-change-warning', { state: 'hidden' });
  assert.equal(await p.inputValue('#launch-map'), 'neon_salt_plain_standard');
  // Changing the opposing side preserves Side A's applied deployment without warning.
  await p.selectOption('#launch-side1', { index: 1 });
  assert.equal(await p.locator('#launch-change-warning').isVisible(), false);
  assert.notEqual(await p.inputValue('#launch-side1'), 'default');
  await p.selectOption('#launch-side1', 'default');
  assert.equal(await p.inputValue('#launch-side1'), 'default');
  await tap(p, '#launch-deploy');
  assert.equal(await position(), resized);
  await tap(p, '#deploy-cancel');
  return resized;
}

async function play(p, local, capture, changed) {
  await tap(p, '#launch-go');
  await wait(p, 65);
  await tap(p, '#mission-open');
  await p.waitForSelector('#mission-panel[open]');
  assert.equal(await p.textContent('#perf-backend'), local ? 'Local' : 'Worker');
  const original = await exportSetup(p);
  const f = original.formations[0];
  assert.equal(f.pinned, true);
  assert.ok(changed.includes('X ' + Math.round(f.x) + ' · Z ' + Math.round(f.z)), changed);
  assert.equal(f.spacing, 1.01);
  await tap(p, '[data-page=overview]');
  await tap(p, '#m-timeline-wrap summary');
  await p.waitForSelector('.bl-timeline-row[data-seekable=true]');
  const end = await tick(p);
  const target = await p
    .locator('.bl-timeline-row[data-seekable=true]')
    .evaluateAll((els, tick) => els.map((e) => Number(e.dataset.tick)).find((t) => t < tick), end);
  assert.ok(Number.isFinite(target), 'no earlier event for ' + end);
  await capture('timeline');
  await fits(p, '#mission-panel');
  await p
    .locator('.bl-timeline-row[data-seekable=true][data-tick="' + target + '"]')
    .first()
    .tap();
  await p.waitForFunction((n) => document.querySelector('#rewind-slider').valueAsNumber === n, target);
  await tap(p, '.bl-timeline-head button');
  await wait(p, end);
  assert.equal(await tick(p), end);
  const after = await exportSetup(p);
  assert.deepEqual(after, original);
  console.log(local ? 'Local' : 'Worker', 'deployment, actual launch, event seek and return', target, end);
  return original;
}

async function loadMatch(p, match) {
  if (!(await p.locator('#m-entry').isVisible())) await tap(p, '#m-paste');
  await p.fill('#m-entry', JSON.stringify(match));
  await tap(p, '#m-check-text');
  assert.equal(await p.isVisible('#m-load-text'), true, await p.textContent('#m-checked'));
  await tap(p, '#m-load-text');
  await p.waitForFunction(
    (name) => document.querySelector('#mission-title').textContent === name,
    match.name,
  );
  await p.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber === 0);
}

async function resultReview(p, initial, capture) {
  // A short synthetic fixture drives the real end-of-match UI.
  const match = structuredClone(initial);
  match.name = 'Result review';
  const { x, z } = match.formations[0];
  Object.assign(match.mission, { kind: 'control', scoring: 'cumulative', sustain: 3, x, z, radius: 36 });
  await loadMatch(p, match);
  await tap(p, '#m-play');
  await p.waitForSelector('#victory-review-btn:visible');
  await fits(p, '#victory-banner');
  await capture('result');
  const end = await tick(p);
  assert.ok(end >= 60, 'expected the three-second point total');
  assert.match(await p.textContent('#victory-summary'), /Control points 3–0/);
  await tap(p, '#victory-review-btn');
  await p.waitForSelector('#mission-panel[open] #m-timeline-wrap[open]');
  const jump = p.getByRole('button', { name: 'Jump to final result' });
  assert.ok(await jump.isVisible());
  const events = p.getByLabel('Filter timeline by event');
  await events.selectOption('decisive');
  const rows = p.locator('.bl-timeline-row');
  assert.equal(await rows.count(), 1);
  assert.match(await rows.first().innerText(), /won/);
  await events.selectOption('all');
  const first = p.locator('.bl-timeline-row[data-seekable=true]').first();
  const selected = Number(await first.getAttribute('data-tick'));
  assert.ok(selected < end);
  await first.tap();
  await p.waitForFunction((n) => document.querySelector('#rewind-slider').valueAsNumber === n, selected);
  await jump.tap();
  await wait(p, end);
  assert.equal(await tick(p), end);
  assert.deepEqual(await exportSetup(p), match);
  console.log('Scored result, inspect event and return', end, selected);
  return match;
}

async function checkMap(p, local, capture, match) {
  // Starting from a real export at tick zero.
  await tap(p, '#mission-close');
  assert.equal(await tick(p), 0);
  const map = p.locator('#minimap-canvas');
  const open = async () => {
    await tap(p, '#live-map-open');
    await p.waitForSelector('#live-map-dialog[open] #minimap-canvas');
    await p.waitForFunction(() => document.querySelector('#live-map-groups').options.length > 0);
  };
  await open();
  await fits(p, '#live-map-dialog');
  if (!local) {
    await p.setViewportSize({ width: 844, height: 390 });
    await fits(p, '#live-map-dialog');
    await p.setViewportSize(mobile);
  }
  const box = await map.boundingBox();
  const scale = Math.min(box.width, box.height) / 520;
  const first = match.formations[0];
  await p.selectOption('#live-map-groups', '1');
  await p.waitForFunction(
    (name) => document.querySelector('#live-map-selected').textContent.includes(name),
    match.formations[1].name,
  );
  await p.touchscreen.tap(box.x + box.width / 2 + first.x * scale, box.y + box.height / 2 + first.z * scale);
  await p.waitForFunction(() => document.querySelector('#live-map-groups').value === '0');
  assert.ok((await p.textContent('#live-map-selected')).includes(first.name));
  await capture('map');
  const image = await map.evaluate((el) => el.toDataURL());
  await tap(p, '#live-map-center');
  await p.waitForFunction((prev) => document.querySelector('#minimap-canvas').toDataURL() !== prev, image);
  await tap(p, '#live-map-follow');
  await p.waitForSelector('.cam-btn.active[data-cam="follow"]');
  await open();
  if (local && p.context().browser().browserType().name() === 'chromium') {
    await p.locator('#live-map-groups').press('ArrowDown');
    await p.keyboard.press('Tab');
  } else await p.selectOption('#live-map-groups', '1');
  assert.equal(await p.inputValue('#live-map-groups'), '1');
  await p.waitForSelector('.cam-btn.active[data-cam="free"]');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#live-map-dialog', { state: 'hidden' });
  await open();
  await tap(p, '#live-map-inspect');
  await p.waitForSelector('#mission-panel[open] #m-group');
  assert.equal(await p.inputValue('#m-group'), '1');
  assert.equal(await tick(p), 0);
  assert.deepEqual(await exportSetup(p), match);
  console.log('Live map tap, recenter, follow, Escape, inspect and unchanged orders');
}

async function shelf(p, local, capture, match) {
  await tap(p, '#mission-close');
  if (await p.isVisible('#victory-dismiss-btn')) await tap(p, '#victory-dismiss-btn');
  await p.selectOption('#preset-select', 'more');
  const start = async () => {
    await tap(p, '#launch-shelf-wrap > summary');
    await p.waitForSelector('#shelf-name');
  };
  await start();
  await p.selectOption('#shelf-source', '1');
  assert.equal(await p.inputValue('#shelf-name'), match.name);
  const label = 'Match <img src=bad> & A';
  await p.fill('#shelf-name', label);
  await tap(p, '#launch-shelf-save');
  assert.match(await p.textContent('#shelf-status'), /Saved Match/);
  assert.equal(await p.locator('#launch-shelf img').count(), 0);
  const row = (name) => p.getByRole('article', { name, exact: true });
  const pick = (name, task) => row(name).getByRole('button', { name: task, exact: true }).tap();
  await row(label).locator('summary').tap();
  await pick(label, 'Duplicate');
  await row(label + ' copy')
    .locator('summary')
    .tap();
  await row(label + ' copy')
    .locator('input')
    .fill('Spare');
  await pick(label + ' copy', 'Rename');
  await row('Spare').locator('summary').tap();
  await pick('Spare', 'Remove');
  assert.equal(await row('Spare').count(), 0);
  await tap(p, '#shelf-undo');
  assert.equal(await row('Spare').count(), 1);
  const upload = (body) =>
    p.setInputFiles('#shelf-file', {
      name: 'setup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(body),
    });
  await upload('{invalid');
  await p.waitForFunction(() => !document.querySelector('#shelf-status').textContent.includes('Restored'));
  assert.equal(await p.locator('#launch-shelf article').count(), 2);
  const alt = structuredClone(match);
  alt.mission.sustain = 137;
  alt.name = 'Long play';
  await upload(JSON.stringify(alt));
  await pick(label, 'Compare');
  await pick(alt.name, 'Compare');
  assert.match(await p.textContent('#shelf-compare'), /137 points/);
  assert.equal(await p.locator('#shelf-compare tbody').count(), 1);
  await fits(p, '#battle-launcher');
  await capture('compare');
  await row(label).locator('summary').tap();
  const download = async (run) => {
    const [file] = await Promise.all([p.waitForEvent('download'), run()]);
    const json = await readFile(await file.path(), 'utf8');
    return JSON.parse(json);
  };
  assert.deepEqual(await download(() => pick(label, 'Export')), match);
  await p.goto(url + (local ? '?local&setup' : '?setup'));
  await tap(p, '#launch-more');
  await start();
  const search = p.locator('#shelf-search');
  await search.pressSequentially('Match <img');
  assert.equal(await search.inputValue(), 'Match <img');
  assert.equal(await p.locator('#launch-shelf article').count(), 1);
  await pick(label, 'Load');
  await p.waitForSelector('#battle-launcher', { state: 'hidden' });
  await tap(p, '#mission-open');
  assert.equal(await tick(p), 0);
  assert.deepEqual(await exportSetup(p), match);
  console.log('Save active game, duplicate, rename, undo, compare, download, reload and load clean setup');
  await checkMap(p, local, capture, match);
  if (!local) {
    await p.addInitScript(() =>
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage blocked', 'SecurityError');
        },
      }),
    );
    await p.goto(url + '?setup');
    await tap(p, '#launch-more');
    await start();
    await tap(p, '#launch-shelf-save');
    assert.match(await p.textContent('#shelf-status'), /temporary/);
    const data = await download(() => tap(p, '#shelf-download'));
    assert.equal(data.mission.kind, 'deathmatch');
    assert.deepEqual(data.mission.orders, []);
    console.log('Storage denied, explicit setup download works');
  }
}

async function run(browser, local) {
  const p = await browser.newPage({ viewport: local ? desktop : mobile, hasTouch: true, isMobile: !local });
  const prefix = browser.browserType().name() + '-' + (local ? 'local' : 'worker');
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(35000);
  const capture = async (label) => {
    if (process.env.V3_CAPTURES)
      await p.screenshot({ path: process.env.V3_CAPTURES + '/' + prefix + '-' + label + '.png' });
  };
  try {
    if (process.argv.includes('--progress')) {
      for (const field of ['profiles-motion-v1', 'profiles-v2']) {
        const mission = local ? 'v3_banner_250' : 'v3_contested_ridge';
        await p.goto(url + '?mission=' + mission + '&field=' + field + (local ? '&local' : ''));
        await tap(p, '#step-btn');
        await wait(p, 1);
        await tap(p, '#mission-open');
        await p.waitForSelector('#mission-panel[open]');
        assert.equal(await p.textContent('#perf-backend'), local ? 'Local' : 'Worker');
        await tap(p, '[data-page=groups]');
        await p.selectOption('#m-group', '0');
        await p.waitForSelector('#m-stats dt');
        const stats = await p.textContent('#m-stats');
        assert.equal(stats.includes('Last movement check'), field === 'profiles-motion-v1');
        await fits(p, '#mission-panel');
        if (field === 'profiles-motion-v1') await capture('progress');
        const portable = await exportSetup(p);
        assert.equal(portable.mission.commandRules, field);
        assert.equal(portable.id, mission);
        console.log(prefix, mission, field, 'stepped, inspected and exported');
      }
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes('--map')) {
      await p.goto(url + '?mission=neon_salt_plain_standard&engine=command' + (local ? '&local' : ''));
      await tap(p, '#mission-open');
      const game = await exportSetup(p);
      await checkMap(p, local, capture, game);
      assert.deepEqual(errors, []);
      return;
    }
    await p.goto(url + (local ? '?local&setup' : ''));
    await p.waitForSelector('#battle-launcher[open]');
    const changed = await deploy(p, local, capture);
    const initial = await play(p, local, capture, changed);
    const match = await resultReview(p, initial, capture);
    await shelf(p, local, capture, match);
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(prefix, errors, e);
    console.error(
      await p
        .locator('body')
        .innerText({ timeout: 2000 })
        .then((s) => s.slice(0, 550))
        .catch(() => 'No page available'),
    );
    await capture('failed').catch(() => {});
    throw e;
  } finally {
    await p.close().catch(() => {});
  }
}
try {
  const engines = process.argv.includes('--webkit-only')
    ? [webkit]
    : process.argv.includes('--webkit')
      ? [chromium, webkit]
      : [chromium];
  for (const engine of engines) {
    // Use independent processes. A crashed page or blocked storage in one
    // runtime must not silently affect the next browser context.
    for (const local of process.argv.includes('--quick')
      ? [false]
      : process.argv.includes('--local-only')
        ? [true]
        : [false, true]) {
      const browser = await engine.launch(
        engine === webkit
          ? { executablePath: process.env.WEBKIT_PATH }
          : {
              executablePath: process.env.CHROMIUM_PATH,
              args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
            },
      );
      try {
        await run(browser, local);
      } finally {
        await browser.close();
      }
    }
  }
} finally {
  await server.close();
}
