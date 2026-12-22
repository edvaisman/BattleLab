// Built app verification for #98: Command replay order bookmarks across Worker and Local modes,
// desktop (1280x800) keyboard and phone (390x844) touch, trained-team neural-v2 traces,
// side limits, >5s stepping, branch suffix divergence, 10k bounds, and portable reload ID identity.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4289, strictPort: true },
});
const url = 'http://127.0.0.1:4289/';
const desktop = { width: 1280, height: 800 };
const mobile = { width: 390, height: 844 };
const capturesDir = process.env.V3_CAPTURES || '';
if (capturesDir) await mkdir(capturesDir, { recursive: true });

const tap = (p, q) => p.locator(q).tap();
const tick = (p) => p.locator('#rewind-slider').evaluate((el) => el.valueAsNumber);
const historyBounds = (p) =>
  p.locator('#rewind-slider').evaluate((el) => ({ min: Number(el.min), max: Number(el.max), value: el.valueAsNumber }));
const waitTick = (p, n) =>
  p.waitForFunction((target) => document.querySelector('#rewind-slider').valueAsNumber >= target, n, {
    timeout: 45000,
  });
async function setPlayingState(p, wantPlaying) {
  const txt = (await p.textContent('#play-pause-btn')) ?? '';
  const isPlaying = txt.includes('Pause');
  if (wantPlaying !== isPlaying) await p.locator('#play-pause-btn').click();
}

async function fits(p, selector) {
  const fit = await p.locator(selector).evaluate((el) => ({
    over: el.scrollWidth - el.clientWidth,
    clipped: [...el.querySelectorAll('button, input, select')]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
      })
      .map((b) => b.dataset.orderAction || b.dataset.cmdOrderAction || b.id || b.textContent.slice(0, 22)),
  }));
  assert.ok(fit.over <= 2 && !fit.clipped.length, selector + ' overflow: ' + JSON.stringify(fit));
}

async function exportPortable(p) {
  await p.locator('[data-page="replay"]').click();
  await p.locator('#m-export').click();
  const payload = await p.inputValue('#m-payload');
  return JSON.parse(payload);
}

async function importPortable(p, setupObj) {
  await p.locator('[data-page="replay"]').click();
  await p.locator('#m-paste').click();
  await p.locator('#m-entry').fill(JSON.stringify(setupObj));
  await p.locator('#m-check-text').click();
  await p.waitForSelector('#m-load-text:not([hidden])');
  await p.locator('#m-load-text').click();
  await p.waitForSelector('#mission-panel[open]');
}

async function verifyBookmarkFlow(browser, { local, phone, name }) {
  const context = await browser.newContext({
    viewport: phone ? mobile : desktop,
    hasTouch: phone,
    isMobile: phone,
  });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });

  const cap = async (suffix) => {
    if (capturesDir) await p.screenshot({ path: `${capturesDir}/${name}-${suffix}.png` });
  };

  try {
    // 1. Launch trained team (neural-v2) on Side A vs command-rules on Side B in objective (authored) mode
    await p.goto(url + (local ? '?local&setup' : '?setup'));
    await p.waitForSelector('#battle-launcher:not([hidden])');
    await p.selectOption('#launch-map', 'v3_district');
    await p.selectOption('#launch-mode', 'authored');
    await p.selectOption('#launch-general0', 'neural-v2');
    await p.selectOption('#launch-general1', 'command-rules');
    await p.locator('#launch-go').click();

    // If Watch mode opened Live Map overlay on launch, close back cleanly so we open Take Command & Mission
    if (await p.locator('#live-map-dialog[open]').count()) {
      await p.locator('#live-map-close').click();
      await p.waitForSelector('#live-map-dialog', { state: 'hidden' });
    }

    await p.waitForSelector('#command-open:not([hidden])');
    await setPlayingState(p, false);
    await p.waitForFunction(() => !(document.querySelector('#play-pause-btn')?.textContent ?? '').includes('Pause'));
    await p.waitForTimeout(120);
    await p.locator('.speed-btn[data-speed="4"]').click().catch(() => {});

    // Open Take Command and lead Side A (side limit!)
    await (phone ? tap(p, '#command-open') : p.locator('#command-open').click());
    await p.waitForSelector('#take-command-hud:not([hidden])');
    await p.selectOption('#cmd-side', 'play-0');
    await p.locator('#cmd-groups button').first().click();
    await p.selectOption('#cmd-order', 'hold');
    await p.locator('#cmd-send').click();
    await p.waitForFunction(() => (document.querySelector('#cmd-result')?.textContent ?? '').trim().length > 0);

    // Close drawer before resuming play so nothing intercepts header controls on mobile
    await (phone ? tap(p, '#command-open') : p.locator('#command-open').click());

    // Resume play until tick >= 145 (> 7.25s, well beyond one 5s general command interval past tick 20)
    await setPlayingState(p, true);
    await waitTick(p, 145);
    await setPlayingState(p, false);
    await p.waitForFunction(() => !(document.querySelector('#play-pause-btn')?.textContent ?? '').includes('Pause'));
    await p.waitForTimeout(150);

    const playheadBeforeInspect = await tick(p);
    const boundsBefore = await historyBounds(p);
    assert.ok(playheadBeforeInspect >= 145, 'Expected match past 7.25s, got tick ' + playheadBeforeInspect);

    // 2. Open Mission panel & inspect #m-timeline
    await (phone ? tap(p, '#mission-open') : p.locator('#mission-open').click());
    await p.waitForSelector('#mission-panel[open]');
    assert.equal(await p.textContent('#perf-backend'), local ? 'Local' : 'Worker');
    const tapeBefore = (await exportPortable(p)).mission.orders;

    await p.locator('[data-page="overview"]').click();
    const wrapOpen = await p.locator('#m-timeline-wrap').evaluate((el) => el.open);
    if (!wrapOpen) await p.locator('#m-timeline-wrap > summary').click();
    await p.waitForSelector('#m-timeline .bl-timeline-row[data-bookmark-id]');

    // Confirm zero canvas elements inside #m-timeline
    assert.equal(await p.locator('#m-timeline canvas').count(), 0);

    // Side limit check: Side B group orders must NOT appear when leading Side A
    const timelineRows = await p.locator('#m-timeline .bl-timeline-row[data-bookmark-id]').all();
    assert.ok(timelineRows.length >= 2, 'Expected both player and trained-team bookmarks');
    const allTexts = await p.locator('#m-timeline').innerText();
    assert.ok(allTexts.includes('Trained team'), 'Expected Trained team bookmark in timeline');
    assert.ok(allTexts.includes('Authoritative tape'), 'Expected Authoritative tape bookmark in timeline');
    assert.ok(!allTexts.includes('(Side B)'), 'Side B orders must never leak while leading Side A');

    // Find a seekable bookmark row (prefer earliest > 5s before playhead)
    const targetRow = p.locator('#m-timeline .bl-timeline-row[data-bookmark-id][data-seekable="true"]').first();
    const bookmarkTick = Number(await targetRow.getAttribute('data-tick'));
    assert.ok(playheadBeforeInspect - bookmarkTick > 100, `Expected >5s gap: ${playheadBeforeInspect} - ${bookmarkTick}`);

    // Select group 0 cleanly before inspecting to verify preservation across before/after/step/return
    await p.locator('[data-page="groups"]').click();
    await p.selectOption('#m-group', '0');
    const selectedBefore = await p.inputValue('#m-group');
    await p.locator('[data-page="overview"]').click();

    // Activate bookmark (keyboard Enter on desktop, tap on phone)
    if (phone) {
      await targetRow.tap();
    } else {
      await targetRow.focus();
      await p.keyboard.press('Enter');
    }
    await p.waitForSelector('#m-timeline .bl-order-bar');
    await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, bookmarkTick);

    if (phone) {
      await fits(p, '#mission-panel');
      const actionBoxes = await p.locator('#m-timeline .bl-order-actions button').evaluateAll((els) =>
        els.map((el) => ({ label: el.textContent, h: el.getBoundingClientRect().height })),
      );
      for (const ab of actionBoxes) assert.ok(ab.h >= 44, `Touch button too small: ${JSON.stringify(ab)}`);
    }

    const clickAction = (action) => {
      const sel = `#m-timeline button[data-order-action="${action}"]`;
      return phone ? tap(p, sel) : p.locator(sel).click();
    };

    if (bookmarkTick > boundsBefore.min) {
      await clickAction('before');
      await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, bookmarkTick - 1);
    }
    await clickAction('after');
    await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, bookmarkTick + 1);
    await clickAction('step-forward');
    await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, bookmarkTick + 2);
    await clickAction('step-back');
    await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, bookmarkTick + 1);

    await cap('timeline-bookmark');

    // Return to original playhead (not forced final tick on ongoing match!)
    await clickAction('return');
    await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, playheadBeforeInspect);

    // Check group selection preserved + history bounds & tape completely unchanged
    await p.locator('[data-page="groups"]').click();
    assert.equal(await p.inputValue('#m-group'), selectedBefore);
    const boundsAfter = await historyBounds(p);
    assert.equal(boundsAfter.min, boundsBefore.min);
    assert.equal(boundsAfter.max, boundsBefore.max);
    const tapeAfter = (await exportPortable(p)).mission.orders;
    assert.deepEqual(tapeAfter, tapeBefore);

    // Close Mission dialog and test #cmd-history recorded order list
    await (phone ? tap(p, '#mission-close') : p.locator('#mission-close').click());
    await p.waitForSelector('#mission-panel', { state: 'hidden' });

    if (await p.locator('#take-command-hud').evaluate((el) => el.hidden)) {
      await (phone ? tap(p, '#command-open') : p.locator('#command-open').click());
    }
    await p.waitForSelector('#take-command-hud:not([hidden])');
    const histOpen = await p.locator('#cmd-history').evaluate((el) => el.open);
    if (!histOpen) await (phone ? tap(p, '#cmd-history > summary') : p.locator('#cmd-history > summary').click());
    await p.waitForSelector('#cmd-log .cmd-bookmark-item');
    assert.equal(await p.locator('#cmd-log canvas').count(), 0);
    await (phone ? tap(p, '#cmd-log .cmd-bookmark-item >> nth=0') : p.locator('#cmd-log .cmd-bookmark-item').first().click());
    await p.waitForSelector('#cmd-log .cmd-bookmark-bar');
    const cmdBefore = p.locator('#cmd-log button[data-cmd-order-action="before"]');
    if (!(await cmdBefore.isDisabled())) await cmdBefore.click();
    await cap('cmd-history-bookmark');
    await (phone ? tap(p, '#cmd-latest') : p.locator('#cmd-latest').click());
    await p.waitForFunction((expected) => document.querySelector('#rewind-slider').valueAsNumber === expected, playheadBeforeInspect);

    // 3. Test branch + canceled-by-branch + different suffix + portable reload IDs on desktop
    if (!phone) {
      // Queue future order 'return' at playhead + 1 (without advancing), then rewind to tick 40 and branch with 'join' (Advance)
      await p.locator('#cmd-groups button').first().click();
      await p.selectOption('#cmd-order', 'return');
      await p.locator('#cmd-send').click();
      await p.waitForFunction(() => (document.querySelector('#cmd-result')?.textContent ?? '').includes('Queued'));
      await p.locator('#command-open').click();

      const branchTick = Math.max(boundsBefore.min + 5, playheadBeforeInspect - 12);
      await p.locator('#rewind-slider').fill(String(branchTick));
      await p.locator('#rewind-slider').dispatchEvent('input');
      await p.waitForFunction((bt) => document.querySelector('#rewind-slider').valueAsNumber <= bt + 5, branchTick);

      await p.locator('#command-open').click();
      await p.waitForSelector('#take-command-hud:not([hidden])');
      await p.locator('#cmd-groups button').first().click();
      await p.selectOption('#cmd-order', 'join');
      await p.locator('#cmd-send').click();
      await p.waitForFunction(() => (document.querySelector('#cmd-result')?.textContent ?? '').trim().length > 0);
      await p.locator('#command-open').click();
      await p.locator('#step-btn').click();
      await p.waitForFunction((bt) => document.querySelector('#rewind-slider').valueAsNumber >= bt + 1, branchTick);

      await p.locator('#mission-open').click();
      await p.waitForSelector('#mission-panel[open]');
      const branchedWrapOpen = await p.locator('#m-timeline-wrap').evaluate((el) => el.open);
      if (!branchedWrapOpen) await p.locator('#m-timeline-wrap > summary').click();
      await p.waitForSelector('#m-timeline .bl-timeline-row[data-bookmark-status="canceled-by-branch"]');
      const branchedRowsText = await p.locator('#m-timeline').innerText();
      assert.ok(branchedRowsText.includes('Advance'), 'Expected new branch suffix Advance in timeline');
      assert.ok(branchedRowsText.includes('Canceled by branch'), 'Expected canceled-by-branch status in timeline');

      // Verify portable JSON export + reload keeps identical bookmark IDs for active tape orders
      const exported = await exportPortable(p);
      await p.locator('[data-page="overview"]').click();
      const activeIdsBefore = await p.locator('#m-timeline .bl-timeline-row[data-bookmark-id]').evaluateAll((els) =>
        els.filter((e) => e.dataset.bookmarkId?.startsWith('ord:tape:')).map((e) => e.dataset.bookmarkId),
      );
      assert.ok(activeIdsBefore.length >= 2);
      await importPortable(p, exported);
      // Close dialog so #play-pause-btn is interactive, run to final tape tick + 2, reopen #m-timeline
      await p.locator('#mission-close').click();
      await p.waitForSelector('#mission-panel', { state: 'hidden' });
      const maxOrderTick = exported.mission.orders.reduce((mx, o) => Math.max(mx, o.tick), 0);
      await p.locator('.speed-btn[data-speed="4"]').click().catch(() => {});
      await setPlayingState(p, true);
      await waitTick(p, maxOrderTick + 2);
      await setPlayingState(p, false);

      await p.locator('#mission-open').click();
      await p.waitForSelector('#mission-panel[open]');
      await p.locator('[data-page="overview"]').click();
      if (!(await p.locator('#m-timeline-wrap').evaluate((el) => el.open))) {
        await p.locator('#m-timeline-wrap > summary').click();
      }
      await p.waitForSelector('#m-timeline .bl-timeline-row[data-bookmark-id]');
      const activeIdsAfter = await p.locator('#m-timeline .bl-timeline-row[data-bookmark-id]').evaluateAll((els) =>
        els.filter((e) => e.dataset.bookmarkId?.startsWith('ord:tape:')).map((e) => e.dataset.bookmarkId),
      );
      for (const tid of activeIdsBefore) {
        assert.ok(activeIdsAfter.includes(tid), `Missing reloaded bookmark ID ${tid} in ${JSON.stringify(activeIdsAfter)}`);
      }
    }

    assert.deepEqual(errors, [], `Console/page errors in ${name}: ${JSON.stringify(errors)}`);
    console.log('PASS', name);
  } finally {
    await p.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

async function verify10kSetup(browser) {
  const context = await browser.newContext({ viewport: desktop });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.goto(url + '?setup');
    await p.waitForSelector('#battle-launcher:not([hidden])');
    await p.selectOption('#launch-map', 'v3_grand');
    await p.locator('#launch-go').click();
    if (await p.locator('#live-map-dialog[open]').count()) {
      await p.locator('#live-map-close').click();
      await p.waitForSelector('#live-map-dialog', { state: 'hidden' });
    }
    await p.waitForSelector('#mission-open:not([hidden])');
    await p.locator('.speed-btn[data-speed="4"]').click().catch(() => {});
    await setPlayingState(p, true);
    await waitTick(p, 25);
    await setPlayingState(p, false);
    await p.waitForFunction(() => !(document.querySelector('#play-pause-btn')?.textContent ?? '').includes('Pause'));
    await p.locator('#mission-open').click();
    await p.waitForSelector('#mission-panel[open]');
    const wrapOpen = await p.locator('#m-timeline-wrap').evaluate((el) => el.open);
    if (!wrapOpen) await p.locator('#m-timeline-wrap > summary').click();
    await p.waitForSelector('#m-timeline .bl-timeline-head');
    const rowCount = await p.locator('#m-timeline .bl-timeline-row').count();
    assert.ok(rowCount > 0 && rowCount <= 240, '10k setup invalid row count: ' + rowCount);
    assert.equal(await p.locator('#m-timeline canvas').count(), 0);
    await fits(p, '#mission-panel');
    if (capturesDir) await p.screenshot({ path: `${capturesDir}/10k-setup-timeline.png` });
    assert.deepEqual(errors, []);
    console.log('PASS 10k-setup rows=' + rowCount);
  } finally {
    await p.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

try {
  for (const local of [false, true]) {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_EXECUTABLE || process.env.CHROMIUM_PATH || '/usr/bin/google-chrome',
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    try {
      await verifyBookmarkFlow(browser, {
        local,
        phone: false,
        name: local ? 'desktop-1280-local' : 'desktop-1280-worker',
      });
      if (!local) {
        await verifyBookmarkFlow(browser, {
          local: false,
          phone: true,
          name: 'phone-390-worker',
        });
        await verify10kSetup(browser);
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
