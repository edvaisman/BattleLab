// Real-browser Chromium/Playwright E2E & WebGL/2D HUD smoke test for Wave 43 (Delivery 190/191/192)
// Command Room v3.16 and main BattleLab V3 apps/web bundle (preserving V2/V3 defaults on 4597e50).
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const chromePath =
  process.env.CHROME_EXECUTABLE || process.env.CHROMIUM_PATH || '/usr/bin/google-chrome';
const capturesDir = process.env.V3_CAPTURES || '';

const EXPECTED_DOCTRINES = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
  'theater_meta_router_v3_hybrid',
  'theater_meta_router_v4',
];

const EXPECTED_SYM_ARENA_ROUTES = [
  {
    btnId: '#cr-sym-arena-crossing',
    arenaId: 'v4_true_symmetric_crossing',
    resolved: 'rules_baseline',
    digest: 'rules_baseline_0p',
  },
  {
    btnId: '#cr-sym-arena-supply',
    arenaId: 'v4_true_symmetric_supply',
    resolved: 'rules_baseline',
    digest: 'rules_baseline_0p',
  },
  {
    btnId: '#cr-sym-arena-ridge',
    arenaId: 'v4_true_symmetric_ridge',
    resolved: 'attention_v2',
    digest: '03471acd56ab9389',
  },
];

function launchChromium() {
  return chromium.launch({
    executablePath: chromePath,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
}

async function openCheckpointPanel(page) {
  const isOpen = await page.locator('#cr-checkpoint-panel').evaluate((el) => el.open);
  if (!isOpen) {
    await page.locator('#cr-checkpoint-panel > summary').click();
  }
}

async function inspectCanvasColors(page, selector) {
  return page.evaluate((sel) => {
    const canvas = document.querySelector(sel);
    if (!canvas) return { found: false, width: 0, height: 0, colors: 0 };
    const w = canvas.width;
    const h = canvas.height;
    if (w <= 0 || h <= 0) return { found: true, width: w, height: h, colors: 0 };
    const ctx2d = canvas.getContext('2d');
    if (ctx2d) {
      const data = ctx2d.getImageData(0, 0, w, h).data;
      const set = new Set();
      for (let i = 0; i < data.length; i += 64) {
        set.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
      return { found: true, kind: '2d', width: w, height: h, colors: set.size };
    }
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return { found: true, kind: gl ? 'webgl' : 'unknown', width: w, height: h, colors: gl ? -1 : 0 };
  }, selector);
}

async function runMainWebGlSmoke(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(`HTTP ${r.status()} ${r.url()}`);
  });
  try {
    await page.goto(url + '?mission=district&engine=command&generals=fair.fair', { waitUntil: 'load' });
    await page.waitForSelector('#mission-open:not([hidden])');
    await page.waitForFunction(() => (document.querySelector('#perf-backend')?.textContent || '').includes('Worker'));
    const liveClose = page.locator('#live-map-close');
    if (await liveClose.isVisible().catch(() => false)) {
      await liveClose.click();
    }
    const canvasInfo = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return { found: false, width: 0, height: 0, backend: '' };
      return {
        found: true,
        width: c.width,
        height: c.height,
        backend: document.querySelector('#perf-backend')?.textContent?.trim() || '',
      };
    });
    assert.ok(canvasInfo.found && canvasInfo.width > 0 && canvasInfo.height > 0, `Main WebGL canvas missing: ${JSON.stringify(canvasInfo)}`);
    if (capturesDir) {
      await page.screenshot({ path: join(capturesDir, 'desktop-1280-main-webgl.png') });
    }
    assert.deepEqual(errors, [], `Main apps/web errors: ${errors.join('; ')}`);
    console.log(`PASS main-apps-web-webgl canvas=${canvasInfo.width}x${canvasInfo.height} backend=${canvasInfo.backend}`);
  } finally {
    await context.close();
  }
}

async function runCommandRoomV316Smoke(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(`HTTP ${r.status()} ${r.url()}`);
  });

  try {
    await page.goto(url + 'command-room.html', { waitUntil: 'load' });
    await page.waitForSelector('#cr-map');
    assert.equal(await page.locator('h1').innerText(), 'Contested Ridge');
    assert.equal(await page.locator('[data-action="select-group"]').count(), 10);
    assert.equal(await page.locator('#cr-combined-ops-inspector').count(), 0);
    await page.click('[data-group="1"][data-action="select-group"]');
    await page.click('[data-order="hold"]');
    assert.match(await page.locator('#desk-status').innerText(), /1 of 1 queued/);
    await page.click('[data-action="next-decision"]');
    assert.equal(await page.getAttribute('.desk-time', 'data-tick'), '20');
    await page.selectOption('#desk-map-select', 'standard');
    await page.click('[data-action="toggle-spectator"]');
    await page.click('#desk-research > summary');
    await page.waitForSelector('#cr-ai-toggle');
    await page.waitForSelector('#cr-combined-ops-inspector');
    await page.waitForSelector('#cr-d188-marathon-triad-badge');

    // 0. Verify V4 title and archived v3.16 content and D188/D184/D180/D169 badges
    const title = await page.title();
    assert.match(title, /V4 Command Room/i, `Expected V4 Command Room title, got: ${title}`);
    const d188Text = (await page.textContent('#cr-d188-marathon-triad-badge')) || '';
    assert.ok(d188Text.includes('20,619'), `D188 badge missing 20,619 triad casualties: ${d188Text}`);
    assert.ok(d188Text.includes('16/16'), `D188 badge missing 16/16 chained checkpoints: ${d188Text}`);
    assert.ok(d188Text.includes('4b1417ef3e18c821'), `D188 badge missing report digest: ${d188Text}`);
    for (const badgeId of ['#cr-d184-marathon-soak-badge', '#cr-d180-triad-soak-badge', '#cr-d169-dossier-badge', '#cr-d162-scorecard']) {
      assert.ok((await page.locator(badgeId).count()) === 1, `Missing expected badge ${badgeId}`);
    }

    // 1. Verify initial 2D tactical canvas renders non-blank pixels
    const canvasCheck = await inspectCanvasColors(page, '#cr-map');
    assert.ok(
      canvasCheck.found && canvasCheck.width > 0 && canvasCheck.height > 0 && canvasCheck.colors > 5,
      `Command Room v3.16 canvas blank: ${JSON.stringify(canvasCheck)}`,
    );

    // 2. Verify all 9 AI doctrines cycle cleanly, ending on theater_meta_router_v4
    const seenDoctrines = [];
    for (let i = 0; i < EXPECTED_DOCTRINES.length; i++) {
      const doc = await page.getAttribute('#cr-ai-toggle', 'data-doctrine');
      const resolved = await page.getAttribute('#cr-ai-toggle', 'data-resolved-doctrine');
      const digest = await page.getAttribute('#cr-ai-toggle', 'data-weight-digest');
      seenDoctrines.push({ doc, resolved, digest });
      assert.equal(doc, EXPECTED_DOCTRINES[i], `Doctrine step ${i} mismatch: got ${doc}`);
      assert.ok(resolved && resolved.length > 0, `Missing resolved doctrine for ${doc}`);
      assert.ok(digest && digest.length > 0, `Missing weight digest for ${doc}`);
      if (i < EXPECTED_DOCTRINES.length - 1) {
        await page.click('#cr-ai-toggle');
      }
    }
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-doctrine'), 'theater_meta_router_v4');
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-champion-verdict'), 'PROMOTE');

    // 3. Test True-Symmetric Arena Mode & all 3 symmetric arenas under theater_meta_router_v4
    assert.equal(await page.getAttribute('#cr-sym-toggle', 'aria-pressed'), 'false', 'Symmetric mode should default OFF');
    await page.click('#cr-sym-toggle');
    assert.equal(await page.getAttribute('#cr-sym-toggle', 'aria-pressed'), 'true', 'Symmetric mode should toggle ON');
    const symRouting = {};
    for (const spec of EXPECTED_SYM_ARENA_ROUTES) {
      await page.click(spec.btnId);
      const activeArena = (await page.textContent('#cr-sym-active-arena'))?.trim() || '';
      const resolved = await page.getAttribute('#cr-ai-toggle', 'data-resolved-doctrine');
      const digest = await page.getAttribute('#cr-ai-toggle', 'data-weight-digest');
      assert.equal(activeArena, spec.arenaId, `Active arena mismatch after ${spec.btnId}: ${activeArena}`);
      assert.equal(resolved, spec.resolved, `Router v4 resolved mismatch on ${spec.arenaId}: ${resolved}`);
      assert.equal(digest, spec.digest, `Router v4 digest mismatch on ${spec.arenaId}: ${digest}`);
      symRouting[spec.arenaId] = { resolved, digest };
    }
    const symModeLabel = (await page.textContent('#cr-sym-mode-label'))?.trim() || '';
    assert.match(symModeLabel, /symmetricExecution=true/, `Unexpected sym mode label: ${symModeLabel}`);

    // 4. Toggle Refusal Gate & Combined-Ops subsystems (#cr-sub-refusal, #cr-sub-medic, #cr-sub-bridge)
    await page.click('#cr-gate-toggle');
    assert.equal(await page.getAttribute('#cr-gate-toggle', 'aria-pressed'), 'true');
    for (const sel of ['#cr-sub-refusal', '#cr-sub-medic', '#cr-sub-bridge']) {
      assert.equal(await page.getAttribute(sel, 'aria-pressed'), 'true', `${sel} should default ON`);
      await page.click(sel);
      assert.equal(await page.getAttribute(sel, 'aria-pressed'), 'false', `${sel} should toggle OFF`);
    }
    // Leave refusal ON, medic OFF, bridge ON for distinctive checkpoint verification
    await page.click('#cr-sub-refusal');
    await page.click('#cr-sub-bridge');
    assert.equal(await page.getAttribute('#cr-sub-refusal', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#cr-sub-medic', 'aria-pressed'), 'false');
    assert.equal(await page.getAttribute('#cr-sub-bridge', 'aria-pressed'), 'true');

    // 5. Advance ticks via Next Decision and verify telemetry counters & live rAF playback
    await page.click('[data-action="next-decision"]');
    await page.click('[data-action="next-decision"]');
    const telemetry = await page.evaluate(() => ({
      rescues: document.querySelector('#cr-co-rescues')?.textContent?.trim() || '',
      refusals: document.querySelector('#cr-co-refusals')?.textContent?.trim() || '',
      deadlocks: document.querySelector('#cr-co-deadlocks')?.textContent?.trim() || '',
      supply: document.querySelector('#cr-co-supply')?.textContent?.trim() || '',
      ctrlDelta: document.querySelector('#cr-sym-ctrl-delta')?.textContent?.trim() || '',
      casDelta: document.querySelector('#cr-sym-cas-delta')?.textContent?.trim() || '',
      stripText: document.querySelector('#cr-telemetry-strip')?.textContent?.trim() || '',
      tickPill: 'Tick ' + document.querySelector('.desk-time')?.dataset.tick,
    }));
    assert.match(telemetry.rescues, /^\d+$/);
    assert.match(telemetry.refusals, /^\d+$/);
    assert.match(telemetry.deadlocks, /^\d+$/);
    assert.match(telemetry.supply, /^\d+%$/);
    assert.ok(!telemetry.stripText.includes('NaN'), `NaN in telemetry strip: ${telemetry.stripText}`);
    assert.match(telemetry.tickPill, /Tick 40\b/);

    // Test real rAF Play -> Pause progression
    await page.click('[data-action="toggle-pause"]');
    await page.waitForFunction(() => Number(document.querySelector('.desk-time')?.dataset.tick) > 40);
    await page.click('[data-action="toggle-pause"]');
    const tickAfterLive = await page.evaluate(() => {
      return Number(document.querySelector('.desk-time')?.dataset.tick);
    });
    assert.ok(tickAfterLive > 40, `Live Play loop did not advance ticks past 40 (got ${tickAfterLive})`);

    await page.click('#desk-research > summary');
    // 6. Real Checkpoint Export -> Tamper Reject -> Mutate -> Valid Import Round-Trip
    await openCheckpointPanel(page);
    await page.click('#cr-export-checkpoint');
    const detailsStayedOpen = await page.locator('#cr-checkpoint-panel').evaluate((el) => el.open);
    await openCheckpointPanel(page);
    const exportedRaw = await page.inputValue('#cr-checkpoint-io');
    const parsedCp = JSON.parse(exportedRaw);
    assert.equal(parsedCp.aiDoctrine, 'theater_meta_router_v4');
    assert.equal(parsedCp.symmetricArenaMode, true);
    assert.equal(parsedCp.symmetricArenaId, 'v4_true_symmetric_ridge');
    assert.equal(parsedCp.subsystems.refusalGateEnabled, true);
    assert.equal(parsedCp.subsystems.medicRescueEnabled, false);
    assert.equal(parsedCp.subsystems.bridgeArbitrationEnabled, true);
    assert.equal(parsedCp.tick, tickAfterLive);

    // Tamper test: flip medicRescueEnabled without re-signing checksum
    const tampered = structuredClone(parsedCp);
    tampered.subsystems.medicRescueEnabled = true;
    await page.fill('#cr-checkpoint-io', JSON.stringify(tampered));
    await page.click('#cr-import-checkpoint');
    await page.waitForSelector('#desk-cancel-restore', { state: 'hidden' });
    await openCheckpointPanel(page);
    const tamperStatus = (await page.textContent('#cr-checkpoint-status'))?.trim() || '';
    assert.match(tamperStatus, /reject|invalid|mismatch|fail|checksum/i, `Tampered checkpoint was not rejected: ${tamperStatus}`);

    // Mutate state away (doctrine -> scripted, medic -> ON, symmetric -> OFF, step ticks), then restore
    await page.click('#cr-ai-toggle'); // cycles theater_meta_router_v4 -> scripted
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-doctrine'), 'scripted');
    await page.click('#cr-sub-medic'); // back to ON
    assert.equal(await page.getAttribute('#cr-sub-medic', 'aria-pressed'), 'true');
    await page.click('#cr-sym-toggle'); // symmetric OFF
    assert.equal(await page.getAttribute('#cr-sym-toggle', 'aria-pressed'), 'false');
    await page.click('[data-action="next-decision"]');

    await openCheckpointPanel(page);
    await page.fill('#cr-checkpoint-io', exportedRaw);
    await page.click('#cr-import-checkpoint');
    await page.waitForSelector('#desk-cancel-restore', { state: 'hidden' });
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-doctrine'), 'theater_meta_router_v4');
    assert.equal(await page.getAttribute('#cr-sym-toggle', 'aria-pressed'), 'true');
    assert.equal((await page.textContent('#cr-sym-active-arena'))?.trim(), 'v4_true_symmetric_ridge');
    assert.equal(await page.getAttribute('#cr-sub-medic', 'aria-pressed'), 'false');
    assert.equal(await page.getAttribute('#cr-sub-refusal', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#cr-sub-bridge', 'aria-pressed'), 'true');
    const restoredTick = await page.evaluate(() => {
      return Number(document.querySelector('.desk-time')?.dataset.tick);
    });
    assert.equal(restoredTick, tickAfterLive, `Restored tick ${restoredTick} != exported ${tickAfterLive}`);

    if (capturesDir) {
      await page.screenshot({ path: join(capturesDir, 'desktop-1280-command-room-v316.png'), fullPage: true });
    }

    // 7. Turn symmetric mode OFF cleanly, then cycle all 4 Command Room modes to verify zero errors & routing
    await page.click('#cr-sym-toggle');
    const modeRouting = {};
    for (const mode of ['rescue', 'campaign', 'puzzle', 'standard']) {
      await page.click(`[data-action="switch-mode"][data-mode="${mode}"]`);
      modeRouting[mode] = {
        doctrine: await page.getAttribute('#cr-ai-toggle', 'data-doctrine'),
        resolved: await page.getAttribute('#cr-ai-toggle', 'data-resolved-doctrine'),
        digest: await page.getAttribute('#cr-ai-toggle', 'data-weight-digest'),
      };
    }

    // 8. Measure responsive overflow & fold position across desktop (1280), phone (390), and narrow (320)
    const layoutMetrics = {};
    for (const [label, vp] of [
      ['desktop-1280', { width: 1280, height: 800 }],
      ['phone-390', { width: 390, height: 844 }],
      ['narrow-320', { width: 320, height: 568 }],
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(80);
      const m = await page.evaluate(() => {
        const mapRect = document.querySelector('#cr-map')?.getBoundingClientRect();
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          overflowPx: document.documentElement.scrollWidth - window.innerWidth,
          docHeight: document.documentElement.scrollHeight,
          mapTopPx: mapRect ? Math.round(mapRect.top + window.scrollY) : -1,
          canvasW: document.querySelector('#cr-map')?.width || 0,
          canvasH: document.querySelector('#cr-map')?.height || 0,
        };
      });
      layoutMetrics[label] = m;
      if (label === 'phone-390' && capturesDir) {
        await page.screenshot({ path: join(capturesDir, 'phone-390-command-room-v316.png'), fullPage: true });
      }
    }

    assert.deepEqual(errors, [], `Command Room v3.16 browser errors: ${errors.join('; ')}`);
    console.log(
      `PASS command-room-v316-e2e canvas=${canvasCheck.width}x${canvasCheck.height} colors=${canvasCheck.colors} doctrines=9/9 symArenas=3/3 liveTick=${tickAfterLive} cpRoundTrip=OK detailsStayedOpen=${detailsStayedOpen}`,
    );
    console.log(
      `TELEMETRY rescues=${telemetry.rescues} refusals=${telemetry.refusals} deadlocks=${telemetry.deadlocks} supply=${telemetry.supply} ctrlDelta="${telemetry.ctrlDelta}" casDelta="${telemetry.casDelta}"`,
    );
    console.log(`ROUTER_V4_SYM_ARENAS ${JSON.stringify(symRouting)}`);
    console.log(`ROUTER_V4_MODES ${JSON.stringify(modeRouting)}`);
    console.log(`LAYOUT ${JSON.stringify(layoutMetrics)}`);
  } finally {
    await context.close();
  }
}

const tempRoot = await mkdtemp(join(tmpdir(), 'battlelab-cr-v316-'));
const crOutDir = join(tempRoot, 'dist-cr');
if (capturesDir) await mkdir(capturesDir, { recursive: true });

// Build isolated production Command Room v3.16 bundle without modifying apps/web/vite.config.ts
await build({
  configFile: resolve('apps/web/vite.config.ts'),
  root: resolve('apps/web'),
  base: '/',
  logLevel: 'warn',
  build: {
    outDir: crOutDir,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        'command-room': resolve('apps/web/command-room.html'),
      },
    },
  },
});

const mainServer = await preview({
  configFile: false,
  root: resolve('apps/web'),
  base: '/',
  preview: { host: '127.0.0.1', port: 4296, strictPort: true },
});
const crServer = await preview({
  configFile: false,
  root: tempRoot,
  base: '/',
  build: { outDir: crOutDir },
  preview: { host: '127.0.0.1', port: 4297, strictPort: true },
});

const browser = await launchChromium();
try {
  await runMainWebGlSmoke(browser, 'http://127.0.0.1:4296/');
  await runCommandRoomV316Smoke(browser, 'http://127.0.0.1:4297/');
} finally {
  await browser.close();
  await mainServer.close();
  await crServer.close();
  await rm(tempRoot, { recursive: true, force: true });
}
