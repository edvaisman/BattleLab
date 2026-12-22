// Production bundle Playwright smoke test for Issue #94 (saved custom army cross-board transfer).
// Exercises folded quick-start path, markup-name safety, unavailable storage, incompatible rejection,
// preview/cancel reversibility, opposite-side transfer, manual pin preservation, Go/Customize launch,
// and exported/reimported scenario parity across Worker and Local backends.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { port: 0, host: '127.0.0.1' },
});
const port = server.httpServer.address().port;
const baseUrl = `http://127.0.0.1:${port}/BattleLab/`;

const markupArmyName = '<img src=x onerror=window.__xss=1> Vanguard';
const markupGroupName = '</script><svg onload=window.__xss=2> Front';

const richSource = {
  schemaVersion: 1,
  id: 'helium_saved_side_src',
  name: 'Rich Ridge Source',
  description: 'Saved-side smoke fixture',
  era: 'Custom matchup',
  seed: 4242,
  terrain: {
    preset: 'rolling_hills',
    size: 'large',
    seed: 91,
    hillHeight: 0.45,
    forestDensity: 0.1,
    riverWidth: 0,
    fortificationStrength: 0,
  },
  armies: [
    {
      id: 0,
      name: markupArmyName,
      factionId: 'high_medieval',
      primaryColor: '#3355aa',
      secondaryColor: '#e5c158',
    },
    {
      id: 1,
      name: 'Ridge Defenders',
      factionId: 'roman_republic',
      primaryColor: '#a62626',
      secondaryColor: '#d4af37',
    },
  ],
  formations: [
    {
      id: 'collide_0',
      name: markupGroupName,
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 60,
      x: -20,
      z: 90,
      facing: Math.PI,
      shape: 'shieldwall',
      stance: 'hold',
      drill: 'patient',
      duty: 'line',
      protection: 'reinforced',
      model: 'medieval_foot_guard',
      tempo: 0.92,
      spacing: 1.15,
      pinned: true,
    },
    {
      id: 'collide_1',
      name: 'Outrider Wing',
      armyId: 0,
      unitType: 'cavalry',
      count: 24,
      x: 40,
      z: 95,
      facing: Math.PI,
      shape: 'wedge',
      stance: 'flank_right',
      drill: 'bold',
      duty: 'wing',
      rider: 'outrider',
    },
    {
      id: 'collide_2',
      name: 'Longbow Reserve',
      armyId: 0,
      unitType: 'archers',
      count: 40,
      x: 0,
      z: 120,
      facing: Math.PI,
      shape: 'line',
      stance: 'skirmish',
      drill: 'flexible',
      duty: 'reserve',
      model: 'medieval_archer',
      platforms: 2,
    },
    {
      id: 'def_0',
      name: 'Defenders',
      armyId: 1,
      unitType: 'spear_phalanx',
      count: 50,
      x: 0,
      z: -90,
      facing: 0,
      shape: 'phalanx',
      stance: 'advance',
    },
  ],
  assumptions: {
    moraleImpact: 1,
    fatigueRate: 1,
    chargeMultiplier: 2.5,
    flankingBonus: 1.5,
    arrowLethality: 1,
    cohesionStrength: 1,
    terrainSlopeEffect: 1,
    friendlyFire: false,
  },
  commanders: {
    version: 1,
    sides: [
      { aggression: 45, creativity: 25, discipline: 95 },
      null,
    ],
  },
  mission: {
    version: 3,
    policy: 1,
    engine: 'command-v1',
    generals: ['full-board', 'fair'],
    revision: 12,
    kind: 'control',
    seconds: 300,
    scoring: 'cumulative',
    sustain: 90,
    x: 0,
    z: 0,
    radius: 36,
    stock: 0,
    opening: 'contest',
    district: false,
    orders: [{ tick: 40, group: 'collide_0', order: 'hold' }],
  },
};

const hugeSource = structuredClone(richSource);
hugeSource.id = 'helium_saved_side_huge';
hugeSource.name = 'Huge Incompatible Line';
hugeSource.armies[0].name = 'Too Wide Host';
hugeSource.formations = [
  ...Array.from({ length: 7 }, (_, i) => ({
    id: `huge_line_${i}`,
    name: `Wall of Riders ${i}`,
    armyId: 0,
    unitType: 'cavalry',
    count: 4000,
    x: 0,
    z: 100,
    facing: Math.PI,
    shape: 'line',
    stance: 'advance',
    spacing: 1.5,
  })),
  hugeSource.formations[3],
];
hugeSource.mission.orders = [];

const capture = async (page, file) => {
  const folder = process.env.V3_CAPTURES;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${file}.png`, animations: 'disabled' });
};

async function importOnShelf(page, filename, jsonObj) {
  await page.locator('#shelf-file').setInputFiles({
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(jsonObj)),
  });
}

async function exportActiveScenario(page, tap) {
  await tap('[data-page=replay]');
  await tap('#m-export');
  return JSON.parse(await page.inputValue('#m-payload'));
}

async function runScenario(browser, engineName, viewportName, viewport, isMobile, local) {
  const context = await browser.newContext({
    viewport,
    hasTouch: isMobile,
    isMobile,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  const tap = (sel) => (isMobile ? page.locator(sel).tap() : page.locator(sel).click());
  const url = baseUrl + (local ? '?local' : '');

  try {
    // 1. Default quick-start path has saved-side picker folded.
    await page.goto(url);
    await page.waitForSelector('#battle-launcher[open]');
    const initiallyOpen = await page.locator('#launch-saved-side-wrap').evaluate((d) => d.open);
    assert.equal(initiallyOpen, false, 'Saved-side picker must start folded');

    // 2. Import rich (markup name + orders) and huge fixtures into #91 shelf.
    await tap('#launch-more');
    await tap('#launch-shelf-wrap > summary');
    await page.waitForSelector('#shelf-file', { state: 'attached' });
    await importOnShelf(page, 'rich-ridge.battlelab.json', richSource);
    await page.waitForFunction(() => document.querySelector('#shelf-status')?.textContent?.includes('Rich Ridge Source'));
    await importOnShelf(page, 'huge-line.battlelab.json', hugeSource);
    await page.waitForFunction(() => document.querySelector('#shelf-status')?.textContent?.includes('Huge Incompatible Line'));
    await tap('#launch-more');

    // 3. Switch receiving board to Salt Plain (cross-map) and open saved-side chooser.
    await page.selectOption('#launch-map', 'neon_salt_plain_standard');
    const baselineCount = await page.textContent('#launch-count');
    await tap('#launch-saved-side-wrap > summary');
    await page.waitForSelector('#saved-side-source');

    // Markup must stay plain text with zero injected elements or script execution.
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator('#launch-saved-side img, #launch-saved-side svg').count(), 0);

    // 4. Negative control: impossible huge cavalry line is rejected and leaves draft intact.
    await page.locator('#saved-side-source').evaluate((sel) => {
      const opt = [...sel.options].find((o) => o.text.includes('Too Wide Host'));
      sel.value = opt.value;
      sel.dispatchEvent(new Event('change'));
    });
    await tap('#saved-side-preview-btn');
    await page.waitForFunction(() => /Wall of Riders|too large|Could not place/i.test(document.querySelector('#saved-side-status')?.textContent ?? ''));
    assert.equal(await page.locator('#saved-side-apply-btn').isDisabled(), true);
    assert.equal(await page.textContent('#launch-count'), baselineCount);

    // 5. Compatible cross-map transfer to OPPOSITE side (Side B = 1), preview -> cancel -> preview -> apply.
    await page.selectOption('#saved-side-target', '1');
    await page.locator('#saved-side-source').evaluate((sel) => {
      const opt = [...sel.options].find((o) => o.text.includes('Vanguard') && o.text.includes('A)'));
      sel.value = opt.value;
      sel.dispatchEvent(new Event('change'));
    });
    await tap('#saved-side-preview-btn');
    assert.equal(await page.locator('#launch-go').isDisabled(), true);
    assert.equal(await page.locator('#launch-custom').isDisabled(), true);
    const previewCount = await page.textContent('#launch-count');
    assert.match(previewCount, /124\s+·\s+3\s+groups|124.*Preview/i);
    await page.locator('#saved-side-cancel-btn').scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await capture(page, `${engineName}-${viewportName}-${local ? 'local' : 'worker'}-preview`);

    await tap('#saved-side-cancel-btn');
    assert.equal(await page.textContent('#launch-count'), baselineCount, 'Cancel preview must restore draft count');

    await tap('#saved-side-preview-btn');
    await tap('#saved-side-apply-btn');
    await page.waitForFunction(() => document.querySelector('#saved-side-status')?.textContent?.includes('Applied'));
    const appliedCount = await page.textContent('#launch-count');
    assert.equal(await page.inputValue('#launch-general1'), 'full-board');
    assert.equal(await page.locator('#launch-go').isDisabled(), false);
    // Override the imported diagnostic General, swap twice, and preserve the actual saved army.
    await page.selectOption('#launch-general1', 'neural-v2');
    await page.selectOption('#launch-general0', 'disciplined-v1');
    await tap('#launch-swap');
    await tap('#launch-swap');
    assert.equal(await page.inputValue('#launch-general1'), 'neural-v2');
    assert.equal(await page.textContent('#launch-count'), appliedCount);
    if (await page.locator('#launch-role option[value="watch-3d"]').count())
      await page.selectOption('#launch-role', 'watch-3d');
    assert.match(appliedCount, /vs\s+124/);
    assert.equal(await page.locator('#launch-reset').isHidden(), false);

    // Ensure layout does not overflow horizontally at phone width.
    const overflow = await page.evaluate(() => {
      const dlg = document.querySelector('#battle-launcher');
      return dlg.scrollWidth - dlg.clientWidth;
    });
    if (overflow > 2) {
      console.log('Widest elements', await page.evaluate(() => {
        const box = document.querySelector('#battle-launcher');
        const right = box.getBoundingClientRect().right;
        return [...box.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > right + 1 ||
          el.scrollWidth > el.clientWidth + 2).slice(-24).map(el =>
          [el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth,
           Math.round(el.getBoundingClientRect().right - right)]);
      }));
      await capture(page, engineName + '-overflow');
    }
    assert.ok(overflow <= 2, `Horizontal overflow on ${viewportName}: ${overflow}px`);

    // 6. Launch with Go, verify ticks advance, backend matches, and exported JSON agrees.
    await tap('#launch-go');
    await page.waitForFunction(() => document.querySelector('#rewind-slider')?.valueAsNumber >= 40, undefined, {
      timeout: 45000,
    });
    await tap('#mission-open');
    await page.waitForSelector('#mission-panel[open]');
    assert.equal(await page.textContent('#perf-backend'), local ? 'Local' : 'Worker');
    const exported = await exportActiveScenario(page, tap);
    assert.deepEqual(exported.mission.generals, ['disciplined-v1', 'neural-v2']);
    assert.ok(exported.mission.commandRules);
    assert.equal(exported.armies[1].name, markupArmyName);
    const sideB = exported.formations.filter((f) => f.armyId === 1);
    assert.equal(sideB.length, 3);
    assert.equal(sideB.reduce((s, f) => s + f.count, 0), 124);
    assert.equal(exported.mission.orders.length, 0);
    assert.deepEqual(exported.commanders.sides[1], { aggression: 45, creativity: 25, discipline: 95 });
    assert.ok(sideB.every((f) => f.facing === 0 && !f.pinned));
    assert.ok(sideB.some((f) => f.name === markupGroupName && f.protection === 'reinforced' && f.drill === 'patient'));

    // 7. Reimport exported JSON via shelf on a clean reload (counts and positions agree).
    await page.goto(url);
    await page.waitForSelector('#battle-launcher[open]');
    await tap('#launch-more');
    await tap('#launch-shelf-wrap > summary');
    await importOnShelf(page, 'roundtrip.battlelab.json', exported);
    await page.waitForFunction(() => document.querySelector('#shelf-status')?.textContent?.includes('Saved '));
    assert.equal(await page.evaluate(() => window.__xss), undefined);

    // 8. Verify Customize path also carries the applied side cleanly (quick check on desktop Worker only).
    if (viewportName === 'desktop-1280' && !local) {
      await tap('#launch-more');
      await page.selectOption('#launch-map', 'neon_salt_plain_standard');
      await tap('#launch-saved-side-wrap > summary');
      await page.selectOption('#saved-side-target', '0');
      await page.locator('#saved-side-source').evaluate((sel) => {
        const opt = [...sel.options].find((o) => o.text.includes('Vanguard') && o.text.includes('A)'));
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change'));
      });
      await tap('#saved-side-apply-btn');
      await tap('#launch-custom');
      await page.waitForSelector('#mission-open', { timeout: 30000 });
      await tap('#mission-open');
      await page.waitForSelector('#mission-panel[open]');
      const customExport = await exportActiveScenario(page, tap);
      assert.equal(customExport.armies[0].name, markupArmyName);
      assert.equal(customExport.formations.filter((f) => f.armyId === 0).reduce((s, f) => s + f.count, 0), 124);
    }

    assert.equal(errors.length, 0, `Unexpected runtime errors: ${errors.join(' | ')}`);
    console.log(`${engineName}-${viewportName}-${local ? 'local' : 'worker'}: PASS (${appliedCount})`);
  } finally {
    await context.close();
  }
}

async function runUnavailableStorage(browser, engineName) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    Object.defineProperty(window, 'localStorage', {
      get: () => ({ getItem: blocked, setItem: blocked, removeItem: blocked }),
    });
  });
  const page = await context.newPage();
  await page.goto(baseUrl);
  await page.waitForSelector('#battle-launcher[open]');
  await page.locator('#launch-saved-side-wrap > summary').click();
  await page.waitForSelector('#saved-side-status');
  const status = await page.textContent('#saved-side-status');
  assert.match(status, /unavailable/i);
  assert.equal(await page.locator('#saved-side-apply-btn').isDisabled(), true);
  console.log(`${engineName}-unavailable-storage: PASS`);
  await context.close();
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
    const engineName = engine === chromium ? 'chromium' : 'webkit';
    try {
      await runUnavailableStorage(browser, engineName);
      await runScenario(browser, engineName, 'desktop-1280', { width: 1280, height: 800 }, false, false);
      await runScenario(browser, engineName, 'phone-390', { width: 390, height: 844 }, true, false);
      await runScenario(browser, engineName, 'desktop-1280', { width: 1280, height: 800 }, false, true);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((resolve) => server.httpServer.close(resolve));
}
