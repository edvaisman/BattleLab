// Production-app Playwright smoke for Issue #97 (Keep personal deployments intact through setup changes).
// Exercises desktop (1280x800) and phone touch (390x844, 320x600, 844x390), Worker and Local,
// real Deploy -> change side/general/rule -> Customize -> back -> Go, in-place conflict preview,
// Cancel focus/state retention, Confirm clean replacement, fresh start after JSON import, and More battles.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const port = 4289;
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port, strictPort: true },
});
const url = 'http://127.0.0.1:' + port + '/';
const mobile = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };

if (process.env.V3_CAPTURES) mkdirSync(process.env.V3_CAPTURES, { recursive: true });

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

async function openMission(p) {
  const liveMapOpen = await p.locator('#live-map-dialog[open]').isVisible();
  await tap(p, liveMapOpen ? '#live-map-inspect' : '#mission-open');
  await p.waitForSelector('#mission-panel[open]');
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
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  p.setDefaultTimeout(35000);
  const label = `${browser.browserType().name()}-${local ? 'local-desktop' : 'worker-phone'}`;
  const capture = async (name) => {
    if (process.env.V3_CAPTURES) {
      await p.screenshot({ path: `${process.env.V3_CAPTURES}/${label}-${name}.png` });
    }
  };

  try {
    // 1. Ordinary unedited start stays short, zero warning, zero overflow across viewports.
    await p.goto(url + (local ? '?local&setup' : '?setup'));
    await p.waitForSelector('#battle-launcher[open]');
    assert.equal(await p.locator('#launch-change-warning').isVisible(), false);
    if (!local) {
      for (const vp of [{ width: 320, height: 600 }, { width: 844, height: 390 }, mobile]) {
        await p.setViewportSize(vp);
        await fits(p, '#battle-launcher');
      }
    } else {
      await fits(p, '#battle-launcher');
    }

    // Unedited map/side switch triggers zero warnings.
    await p.selectOption('#launch-map', 'neon_salt_plain_standard');
    assert.equal(await p.locator('#launch-change-warning').isVisible(), false);

    // 2. Deploy Side B formation sp_b1 (index 4), then replace Side A -> sp_b1 shifts index 4 -> 0 and stays intact!
    await tap(p, '#launch-deploy');
    await p.waitForSelector('#deploy-group');
    await p.selectOption('#deploy-group', '4');
    const b1Initial = await p.textContent('#deploy-position');
    const canvas = p.locator('#launch-map-view');
    await canvas.focus();
    await canvas.press('Shift+ArrowLeft');
    await canvas.press('e');
    await p.locator('#launch-deploy-panel input[type=range]').press('ArrowRight');
    const b1EditedPos = await p.textContent('#deploy-position');
    assert.notEqual(b1EditedPos, b1Initial);
    await tap(p, '#deploy-apply');
    await p.waitForSelector('#launch-deploy-panel', { state: 'hidden' });

    // Change Side A (other side!) -> NO warning, Side B sp_b1 preserved by stable ID despite index shift 4 -> 0!
    await p.selectOption('#launch-side0', 'han');
    assert.equal(await p.locator('#launch-change-warning').isVisible(), false);
    assert.equal(await p.inputValue('#launch-side0'), 'han');
    assert.match(await p.textContent('#launch-count'), /40 vs 40/);

    // Verify sp_b1 moved to index 0 and kept its exact edited position/rotation/spacing.
    await tap(p, '#launch-deploy');
    await p.waitForSelector('#deploy-group');
    await p.selectOption('#deploy-group', '0');
    assert.equal(await p.textContent('#deploy-position'), b1EditedPos);
    await tap(p, '#deploy-cancel');
    await p.waitForSelector('#launch-deploy-panel', { state: 'hidden' });

    // Change General, Swap Generals, and change Objective -> ALL apply cleanly with zero warning!
    await p.selectOption('#launch-general0', 'daring-v1');
    await tap(p, '#launch-swap');
    await p.selectOption('#launch-mode', 'hold');
    assert.equal(await p.locator('#launch-change-warning').isVisible(), false);
    assert.equal(await p.inputValue('#launch-general1'), 'daring-v1');
    assert.equal(await p.inputValue('#launch-mode'), 'hold');

    // 3. Genuinely conflicting change (map switch) -> in-place preview, no stale label, Cancel retains everything + focus!
    await p.selectOption('#launch-map', 'v3_bellstone');
    await p.waitForSelector('#launch-change-warning:visible');
    // Crucial: #launch-map label never shows a stale roster while warning is up!
    assert.equal(await p.inputValue('#launch-map'), 'neon_salt_plain_standard');
    const warnText = await p.textContent('#launch-change-warning');
    assert.match(warnText, /Bellstone/);
    assert.match(warnText, /Side B/);
    assert.match(warnText, /pinned/i);
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'launch-warning-cancel');
    await fits(p, '#battle-launcher');
    const warnVisible = await p.evaluate(() => {
      const footer = document.querySelector('#launch-actions').getBoundingClientRect();
      const cancel = document.querySelector('#launch-warning-cancel').getBoundingClientRect();
      const confirm = document.querySelector('#launch-warning-confirm').getBoundingClientRect();
      return {
        cancelAboveFooter: cancel.bottom <= footer.top + 1 && cancel.top >= 0,
        confirmAboveFooter: confirm.bottom <= footer.top + 1 && confirm.top >= 0,
      };
    });
    assert.deepEqual(warnVisible, { cancelAboveFooter: true, confirmAboveFooter: true });
    await capture('conflict-warning');

    // Escape cancels ONLY the warning (keeps dialog open) and restores focus to #launch-map!
    await p.keyboard.press('Escape');
    await p.waitForSelector('#launch-change-warning', { state: 'hidden' });
    assert.equal(await p.locator('#battle-launcher[open]').isVisible(), true);
    assert.equal(await p.inputValue('#launch-map'), 'neon_salt_plain_standard');
    assert.equal(await p.inputValue('#launch-side0'), 'han');
    assert.equal(await p.inputValue('#launch-mode'), 'hold');
    assert.equal(await p.inputValue('#launch-general1'), 'daring-v1');
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'launch-map');

    // Replacing the EDITED side (Side B -> riders) triggers in-place warning; Cancel button restores #launch-side1 + focus!
    await p.selectOption('#launch-side1', 'riders');
    await p.waitForSelector('#launch-change-warning:visible');
    assert.equal(await p.inputValue('#launch-side1'), 'default');
    assert.match(await p.textContent('#launch-warning-list'), /Side B/);
    await tap(p, '#launch-warning-cancel');
    await p.waitForSelector('#launch-change-warning', { state: 'hidden' });
    assert.equal(await p.inputValue('#launch-side1'), 'default');
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'launch-side1');

    // 4. Customize -> edit sp_b1 count & stance -> back to Setup -> Go -> verify played tick-0 & saved JSON agree!
    await tap(p, '#launch-custom');
    await p.waitForSelector('#left-drawer:not(.collapsed)');
    // sp_b1 is formation index 0 (Side 1 first after replacing Side 0 with Han).
    assert.equal(await p.isChecked('#pin-formation'), true);
    await p.selectOption('#edit-form-stance', 'hold');
    await p.locator('#edit-form-count').evaluate((el) => {
      el.value = '14';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    if (!local) await tap(p, '#toggle-left-btn');

    // Return to Setup ("back") -> edits hydrated cleanly!
    await p.selectOption('#preset-select', 'new');
    await p.waitForSelector('#battle-launcher[open]');
    assert.equal(await p.inputValue('#launch-map'), 'neon_salt_plain_standard');
    assert.equal(await p.inputValue('#launch-side0'), 'han');
    assert.equal(await p.inputValue('#launch-mode'), 'hold');
    assert.equal(await p.inputValue('#launch-general1'), 'daring-v1');
    assert.match(await p.textContent('#launch-count'), /40 vs 44/);
    await capture('after-customize-return');

    // Launch via Go, wait for real simulation ticks, verify backend and exported JSON!
    await tap(p, '#launch-go');
    await waitTicks(p, 35);
    await openMission(p);
    assert.equal(await p.textContent('#perf-backend'), local ? 'Local' : 'Worker');
    const played = await exportSetup(p);
    const spB1 = played.formations.find((f) => f.id === 'sp_b1');
    assert.ok(spB1, 'sp_b1 missing from played export');
    assert.equal(spB1.pinned, true);
    assert.equal(spB1.count, 14);
    assert.equal(spB1.stance, 'hold');
    assert.equal(spB1.spacing, 1.01);
    assert.ok(b1EditedPos.includes(`X ${Math.round(spB1.x)} · Z ${Math.round(spB1.z)}`), b1EditedPos);
    assert.equal(played.armies[0].factionId, 'han_dynasty');
    assert.equal(played.mission.kind, 'hold');
    assert.deepEqual(played.mission.generals, ['fair', 'daring-v1']);

    // 5. Negative control: Confirming a map change clears stale roster cleanly behind the new Bellstone label.
    await tap(p, '[data-page=settings]');
    await tap(p, '#m-new');
    await p.waitForSelector('#battle-launcher[open]');
    await p.selectOption('#launch-map', 'v3_bellstone');
    await p.waitForSelector('#launch-change-warning:visible');
    await tap(p, '#launch-warning-confirm');
    await p.waitForSelector('#launch-change-warning', { state: 'hidden' });
    assert.equal(await p.inputValue('#launch-map'), 'v3_bellstone');
    assert.equal(await p.inputValue('#launch-side0'), 'default');
    assert.equal(await p.inputValue('#launch-side1'), 'default');
    assert.doesNotMatch(await p.textContent('#launch-count'), /40 vs 44/);

    // 6. Fresh start after an imported JSON + canceled navigation negative control + More battles path.
    await tap(p, '#launch-close');
    await openMission(p);
    await tap(p, '[data-page=replay]');
    if (!(await p.locator('#m-entry').isVisible())) await tap(p, '#m-paste');
    const imported = structuredClone(played);
    imported.id = 'imported_custom_97';
    imported.name = 'Imported Ambush Fixture';
    imported.formations[0].id = 'imp_custom_b1';
    imported.formations[0].name = 'Imported Guard';
    await p.fill('#m-entry', JSON.stringify(imported));
    await tap(p, '#m-check-text');
    assert.equal(await p.isVisible('#m-load-text'), true, await p.textContent('#m-checked'));
    await tap(p, '#m-load-text');
    await p.waitForFunction(() => document.querySelector('#mission-title').textContent === 'Imported Ambush Fixture');

    // Open New battle after import -> clean fresh start with zero warning and zero stale roster!
    await tap(p, '[data-page=settings]');
    await tap(p, '#m-new');
    await p.waitForSelector('#battle-launcher[open]');
    assert.equal(await p.locator('#launch-change-warning').isVisible(), false);
    assert.equal(await p.inputValue('#launch-side0'), 'default');
    assert.equal(await p.inputValue('#launch-side1'), 'default');

    // Negative control: Canceled navigation (Close) leaves the imported battle untouched on the field!
    await tap(p, '#launch-close');
    await p.waitForSelector('#battle-launcher', { state: 'hidden' });
    await openMission(p);
    assert.equal(await p.textContent('#mission-title'), 'Imported Ambush Fixture');
    await tap(p, '#mission-close');

    // Fresh start via Go on Salt Plain -> zero leftover imported/pinned formations in played JSON!
    await p.selectOption('#preset-select', 'new');
    await p.waitForSelector('#battle-launcher[open]');
    await p.selectOption('#launch-map', 'neon_salt_plain_standard');
    assert.equal(await p.locator('#launch-change-warning').isVisible(), false);
    await tap(p, '#launch-go');
    await waitTicks(p, 20);
    await openMission(p);
    const freshPlayed = await exportSetup(p);
    assert.equal(freshPlayed.formations.some((f) => f.id === 'imp_custom_b1' || f.pinned), false);
    assert.equal(freshPlayed.armies[0].factionId !== 'han_dynasty', true);
    await tap(p, '#mission-close');

    // Keep #91 More battles path passing.
    await p.selectOption('#preset-select', 'more');
    await p.waitForSelector('#launch-archive:visible');
    await p.fill('#launch-search', 'Lantern Train');
    assert.equal(await p.locator('#launch-list button').count(), 2);
    await tap(p, '[data-game=neon_d3_lantern_train_standard]');
    await openMission(p);
    assert.equal(await p.textContent('#m-kind'), 'Escort the cart');

    assert.deepEqual(errors, []);
    console.log(`${label}: PASS (Deploy->SideA->General->Mode->ConflictCancel->Customize->Back->Go->Confirm->ImportFresh->MoreBattles)`);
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
