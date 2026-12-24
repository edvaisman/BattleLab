// Real-browser Chromium/Playwright E2E & WebGL/2D HUD smoke test for Delivery 133 Command Room v3.6
// and main BattleLab V3 apps/web bundle (preserving V2/V3 defaults on 4597e50 + D131/132/133/130).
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
      if (!c) return { found: false, width: 0, height: 0, renderer: '' };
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

async function runCommandRoomSmoke(browser, url) {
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
    await page.waitForSelector('#cr-ai-toggle');
    await page.waitForSelector('#cr-combined-ops-inspector');

    // 1. Verify initial 2D tactical canvas renders non-blank pixels
    const canvasCheck = await inspectCanvasColors(page, '#cr-map');
    assert.ok(canvasCheck.found && canvasCheck.width > 0 && canvasCheck.height > 0 && canvasCheck.colors > 5,
      `Command Room canvas blank: ${JSON.stringify(canvasCheck)}`);

    // 2. Verify all 7 AI doctrines cycle cleanly, ending on theater_meta_router_v2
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
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-doctrine'), 'theater_meta_router_v2');

    // 3. Toggle Refusal Gate & Combined-Ops subsystems (#cr-sub-refusal, #cr-sub-medic, #cr-sub-bridge)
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

    // 4. Advance ticks via Next Decision and verify telemetry counters & live playback
    await page.click('[data-action="next-decision"]');
    await page.click('[data-action="next-decision"]');
    const telemetry = await page.evaluate(() => ({
      rescues: document.querySelector('#cr-co-rescues')?.textContent?.trim() || '',
      refusals: document.querySelector('#cr-co-refusals')?.textContent?.trim() || '',
      deadlocks: document.querySelector('#cr-co-deadlocks')?.textContent?.trim() || '',
      supply: document.querySelector('#cr-co-supply')?.textContent?.trim() || '',
      stripText: document.querySelector('#cr-telemetry-strip')?.textContent?.trim() || '',
      tickPill: [...document.querySelectorAll('.cr-header-meta .cr-pill')].map((el) => el.textContent.trim()).join(' | '),
    }));
    assert.match(telemetry.rescues, /^\d+$/);
    assert.match(telemetry.refusals, /^\d+$/);
    assert.match(telemetry.deadlocks, /^\d+$/);
    assert.match(telemetry.supply, /^\d+%$/);
    assert.ok(!telemetry.stripText.includes('NaN'), `NaN in telemetry strip: ${telemetry.stripText}`);
    assert.match(telemetry.tickPill, /Tick 40\b/);

    // Test real rAF Play -> Pause progression
    await page.click('[data-action="toggle-pause"]');
    await page.waitForTimeout(350);
    await page.click('[data-action="toggle-pause"]');
    const tickAfterLive = await page.evaluate(() => {
      const m = document.querySelector('.cr-header-meta')?.textContent?.match(/Tick (\d+)/);
      return m ? Number(m[1]) : 0;
    });
    assert.ok(tickAfterLive > 40, `Live Play loop did not advance ticks past 40 (got ${tickAfterLive})`);

    // 5. Real Checkpoint Export -> Tamper Reject -> Mutate -> Valid Import Round-Trip
    await openCheckpointPanel(page);
    await page.click('#cr-export-checkpoint');
    // Note: main.ts calls render() which rewrites root.innerHTML and closes <details>; record whether panel stayed open
    const detailsStayedOpen = await page.locator('#cr-checkpoint-panel').evaluate((el) => el.open);
    await openCheckpointPanel(page);
    const exportedRaw = await page.inputValue('#cr-checkpoint-io');
    const parsedCp = JSON.parse(exportedRaw);
    assert.equal(parsedCp.aiDoctrine, 'theater_meta_router_v2');
    assert.equal(parsedCp.subsystems.refusalGateEnabled, true);
    assert.equal(parsedCp.subsystems.medicRescueEnabled, false);
    assert.equal(parsedCp.subsystems.bridgeArbitrationEnabled, true);
    assert.equal(parsedCp.tick, tickAfterLive);

    // Tamper test: flip medicRescueEnabled without re-signing checksum
    const tampered = structuredClone(parsedCp);
    tampered.subsystems.medicRescueEnabled = true;
    await page.fill('#cr-checkpoint-io', JSON.stringify(tampered));
    await page.click('#cr-import-checkpoint');
    await openCheckpointPanel(page);
    const tamperStatus = (await page.textContent('#cr-checkpoint-status'))?.trim() || '';
    assert.match(tamperStatus, /reject|invalid|mismatch|fail|checksum/i, `Tampered checkpoint was not rejected: ${tamperStatus}`);

    // Mutate state away, then import valid checkpoint and verify full restoration
    await page.click('#cr-ai-toggle'); // back to scripted
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-doctrine'), 'scripted');
    await page.click('#cr-sub-medic'); // back to ON
    assert.equal(await page.getAttribute('#cr-sub-medic', 'aria-pressed'), 'true');
    await page.click('[data-action="next-decision"]');

    await openCheckpointPanel(page);
    await page.fill('#cr-checkpoint-io', exportedRaw);
    await page.click('#cr-import-checkpoint');
    assert.equal(await page.getAttribute('#cr-ai-toggle', 'data-doctrine'), 'theater_meta_router_v2');
    assert.equal(await page.getAttribute('#cr-sub-medic', 'aria-pressed'), 'false');
    assert.equal(await page.getAttribute('#cr-sub-refusal', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#cr-sub-bridge', 'aria-pressed'), 'true');
    const restoredTick = await page.evaluate(() => {
      const m = document.querySelector('.cr-header-meta')?.textContent?.match(/Tick (\d+)/);
      return m ? Number(m[1]) : -1;
    });
    assert.equal(restoredTick, tickAfterLive, `Restored tick ${restoredTick} != exported ${tickAfterLive}`);

    if (capturesDir) {
      await page.screenshot({ path: join(capturesDir, 'desktop-1280-command-room-v36.png'), fullPage: true });
    }

    // 6. Switch through Rescue, Campaign, and Puzzle modes to verify all 4 modes render without errors
    const modeRouting = {};
    for (const mode of ['rescue', 'campaign', 'puzzle', 'standard']) {
      await page.click(`[data-action="switch-mode"][data-mode="${mode}"]`);
      modeRouting[mode] = {
        doctrine: await page.getAttribute('#cr-ai-toggle', 'data-doctrine'),
        resolved: await page.getAttribute('#cr-ai-toggle', 'data-resolved-doctrine'),
        digest: await page.getAttribute('#cr-ai-toggle', 'data-weight-digest'),
      };
    }

    // 7. Measure responsive overflow across desktop (1280), phone (390), and narrow (320)
    const layoutMetrics = {};
    for (const [label, vp] of [
      ['desktop-1280', { width: 1280, height: 800 }],
      ['phone-390', { width: 390, height: 844 }],
      ['narrow-320', { width: 320, height: 568 }],
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(80);
      const m = await page.evaluate(() => ({
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowPx: document.documentElement.scrollWidth - window.innerWidth,
        canvasW: document.querySelector('#cr-map')?.width || 0,
        canvasH: document.querySelector('#cr-map')?.height || 0,
      }));
      layoutMetrics[label] = m;
      if (label === 'phone-390' && capturesDir) {
        await page.screenshot({ path: join(capturesDir, 'phone-390-command-room-v36.png'), fullPage: true });
      }
    }

    assert.deepEqual(errors, [], `Command Room v3.6 browser errors: ${errors.join('; ')}`);
    console.log(`PASS command-room-v36-e2e canvas=${canvasCheck.width}x${canvasCheck.height} colors=${canvasCheck.colors} doctrines=7/7 liveTick=${tickAfterLive} cpRoundTrip=OK detailsStayedOpen=${detailsStayedOpen}`);
    console.log(`TELEMETRY rescues=${telemetry.rescues} refusals=${telemetry.refusals} deadlocks=${telemetry.deadlocks} supply=${telemetry.supply}`);
    console.log(`ROUTER_V2_MODES ${JSON.stringify(modeRouting)}`);
    console.log(`LAYOUT ${JSON.stringify(layoutMetrics)}`);
  } finally {
    await context.close();
  }
}

const tempRoot = await mkdtemp(join(tmpdir(), 'battlelab-cr-v36-'));
const crOutDir = join(tempRoot, 'dist-cr');
if (capturesDir) await mkdir(capturesDir, { recursive: true });

// Build isolated production Command Room v3.6 bundle without modifying apps/web/vite.config.ts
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
  preview: { host: '127.0.0.1', port: 4294, strictPort: true },
});
const crServer = await preview({
  configFile: false,
  root: tempRoot,
  base: '/',
  build: { outDir: crOutDir },
  preview: { host: '127.0.0.1', port: 4295, strictPort: true },
});

const browser = await launchChromium();
try {
  await runMainWebGlSmoke(browser, 'http://127.0.0.1:4294/');
  await runCommandRoomSmoke(browser, 'http://127.0.0.1:4295/');
} finally {
  await browser.close();
  await mainServer.close();
  await crServer.close();
  await rm(tempRoot, { recursive: true, force: true });
}
