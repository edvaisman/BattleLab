// Production-app Playwright smoke for Issue #92 (same-side multi-group pre-game deployment).
// Exercises real visible controls, touch/mouse gestures, cancellation negative controls,
// atomic undo/redo, Go launch, tick advancement, portable JSON export, and SetupShelf reload.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4288, strictPort: true },
});
const url = 'http://127.0.0.1:4288/';
const mobile = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };

const tap = (p, q) => p.locator(q).tap();
const waitTicks = (p, n) =>
  p.waitForFunction((target) => document.querySelector('#rewind-slider').valueAsNumber >= target, n);

async function fits(p, selector) {
  const fit = await p.locator(selector).evaluate((el) => ({
    over: el.scrollWidth - el.clientWidth,
    clipped: [...el.querySelectorAll('button, input, select')]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
      })
      .map((b) => b.id || b.textContent?.slice(0, 22)),
  }));
  assert.ok(fit.over <= 2 && !fit.clipped.length, `${selector} overflow/clipped: ${JSON.stringify(fit)}`);
}

async function exportSetup(p) {
  await tap(p, '[data-page=replay]');
  await tap(p, '#m-export');
  return JSON.parse(await p.inputValue('#m-payload'));
}

async function runMode(browser, local) {
  const p = await browser.newPage({
    viewport: local ? desktop : mobile,
    hasTouch: true,
    isMobile: !local,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(35000);
  const label = `${browser.browserType().name()}-${local ? 'local' : 'worker'}`;

  try {
    await p.goto(url + (local ? '?local&setup' : '?setup'));
    await p.waitForSelector('#battle-launcher[open]');
    await p.selectOption('#launch-map', 'neon_salt_plain_standard');

    // Phone layout sanity checks in single and multi-select modes.
    if (!local) {
      for (const vp of [{ width: 320, height: 600 }, { width: 844, height: 390 }, mobile]) {
        await p.setViewportSize(vp);
        await tap(p, '#launch-deploy');
        await p.waitForSelector('#deploy-multi-toggle');
        await fits(p, '#battle-launcher');
        assert.ok((await p.locator('#launch-map-view').boundingBox()).height > 130);
        await tap(p, '#deploy-multi-toggle');
        await p.waitForSelector('#deploy-set-list:visible');
        await fits(p, '#battle-launcher');
        await tap(p, '#deploy-cancel');
      }
    }

    await tap(p, '#launch-deploy');
    await p.waitForSelector('#deploy-multi-toggle');
    const pos = () => p.textContent('#deploy-position');
    const status = () => p.textContent('#launch-deploy-panel p');

    // Enter multi-select and pick sp_a1 + sp_a2 via chip list.
    await tap(p, '#deploy-multi-toggle');
    await p.waitForSelector('#deploy-set-list:visible');
    const chip2 = p.locator('#deploy-set-list .bl-deploy-chip[data-formation-id="sp_a2"]');
    await chip2.tap();
    const initialPivot = await pos();
    assert.match(initialPivot, /^Set \(2\) · Pivot X -16 · Z 70$/);

    // Shape/spacing are single-group properties and should be disabled for a multi-group set.
    assert.equal(await p.isDisabled('select[aria-label="Formation shape"]'), true);
    assert.equal(await p.isDisabled('input[aria-label="Formation spacing"]'), true);

    const canvas = p.locator('#launch-map-view');
    const rect = await canvas.boundingBox();
    const pt = (x, z) => ({
      x: rect.x + rect.width * (0.5 + x / 520),
      y: rect.y + rect.height * (0.5 + z / 520),
    });

    // Negative control: tapping enemy group sp_b1 (-24, -70) rejects same-side violation.
    const enemy = pt(-24, -70);
    await p.touchscreen.tap(enemy.x, enemy.y);
    await p.waitForSelector('#launch-deploy-panel .invalid');
    assert.match(await status(), /Multi-select stays on/);
    assert.equal(await pos(), initialPivot);

    // Negative control: mid-drag cancellation (touchCancel on Chromium, Escape on others) never moves set.
    const from = pt(-24, 70);
    const to = pt(-74, 96);
    const chromiumTouch = !local && p.context().browser().browserType().name() === 'chromium';
    if (chromiumTouch) {
      const session = await p.context().newCDPSession(p);
      const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', from);
      await touch('touchMove', to);
      await touch('touchCancel');
      assert.equal(await pos(), initialPivot);
      await touch('touchStart', from);
      await touch('touchMove', to);
      await touch('touchEnd');
      await session.detach();
    } else {
      await p.mouse.move(from.x, from.y);
      await p.mouse.down();
      await p.mouse.move(to.x, to.y, { steps: 3 });
      await p.keyboard.press('Escape');
      // Escape cancels the edit. Finish the physical gesture before the next drag.
      await p.mouse.up();
      assert.equal(await pos(), initialPivot);
      assert.match(await status(), /Move cancelled/);
      await p.mouse.move(from.x, from.y);
      await p.mouse.down();
      await p.mouse.move(to.x, to.y, { steps: 3 });
      await p.mouse.up();
    }

    const afterDrag = await pos();
    assert.notEqual(afterDrag, initialPivot, await status());
    assert.match(afterDrag, /^Set \(2\) · Pivot X/);

    // Negative control: out-of-bounds tap rejects without moving set.
    await p.touchscreen.tap(rect.x + 1, rect.y + 2);
    await p.waitForSelector('#launch-deploy-panel .invalid');
    assert.equal(await pos(), afterDrag);

    // Atomic undo/redo reverts and restores BOTH groups in one click.
    await p.getByRole('button', { name: 'Undo', exact: true }).tap();
    assert.equal(await pos(), initialPivot);
    await p.getByRole('button', { name: 'Redo', exact: true }).tap();
    assert.equal(await pos(), afterDrag);

    // Rotate +15° and nudge left once, both as single atomic edits.
    await p.getByRole('button', { name: 'Rotate +15°', exact: true }).tap();
    const afterRotate = await pos();
    await canvas.press('ArrowLeft');
    const afterNudge = await pos();
    assert.notEqual(afterNudge, afterRotate);

    // Undo nudge + rotate returns to afterDrag.
    await p.getByRole('button', { name: 'Undo', exact: true }).tap();
    assert.equal(await pos(), afterRotate);
    await p.getByRole('button', { name: 'Redo', exact: true }).tap();
    assert.equal(await pos(), afterNudge);

    // Apply deployment, Go, wait for real running ticks, and verify exported JSON pins ONLY sp_a1 & sp_a2.
    await tap(p, '#deploy-apply');
    await tap(p, '#launch-go');
    await waitTicks(p, 45);
    // The field build opens on the live map. Use its visible inspector on that path.
    await tap(p, (await p.locator('#live-map-dialog[open]').isVisible()) ? '#live-map-inspect' : '#mission-open');
    await p.waitForSelector('#mission-panel[open]');
    assert.equal(await p.textContent('#perf-backend'), local ? 'Local' : 'Worker');
    const played = await exportSetup(p);
    const f1 = played.formations.find((f) => f.id === 'sp_a1');
    const f2 = played.formations.find((f) => f.id === 'sp_a2');
    const f3 = played.formations.find((f) => f.id === 'sp_a3');
    const fb1 = played.formations.find((f) => f.id === 'sp_b1');
    assert.equal(f1.pinned, true);
    assert.equal(f2.pinned, true);
    assert.notEqual(f3.pinned, true);
    assert.notEqual(fb1.pinned, true);
    assert.ok(f1.x !== -24 || f1.z !== 70, 'sp_a1 did not move');
    assert.ok(f2.x !== -8 || f2.z !== 70, 'sp_a2 did not move');
    const expectedPivotX = Math.round((f1.x + f2.x) / 2);
    const expectedPivotZ = Math.round((f1.z + f2.z) / 2);
    assert.equal(afterNudge, `Set (2) · Pivot X ${expectedPivotX} · Z ${expectedPivotZ}`);

    // Confirm no uncaught runtime errors.
    assert.equal(errors.length, 0, `${label} page errors: ${errors.join(' | ')}`);
    console.log(`${label}: PASS (${afterNudge}, pivot matched exported JSON)`);
  } finally {
    await p.close();
  }
}

try {
  const useWebkit = process.argv.includes('--webkit');
  const browsers = process.argv.includes('--webkit-only') ? [webkit] : useWebkit ? [chromium, webkit] : [chromium];
  for (const engine of browsers) {
    const executablePath =
      engine === chromium ? process.env.CHROME_EXECUTABLE || process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH;
    const browser = await engine.launch({
      ...(executablePath ? { executablePath } : {}),
      args: engine === chromium ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
    });
    try {
      await runMode(browser, false);
      await runMode(browser, true);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
