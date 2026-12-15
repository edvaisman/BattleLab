#!/usr/bin/env -S node --import tsx
/**
 * Optional standalone Playwright browser check for BattleLab save compatibility.
 *
 * Serves the local production subpath build (`VITE_BASE_PATH=/BattleLab/ pnpm build`),
 * exercises real UI import (`#import-file-input`) and re-export (`#export-scenario-btn`)
 * for at least one save per public release (v1.0.0, v2.0.0, v2.1.0), an edited-commander
 * V2.1 fixture, and rejected invalid saves — asserting that the previously loaded scenario
 * survives rejection completely intact and passes our exact offline comparator.
 *
 * Kept strictly separate from `tests/scenario-compat.test.ts` so ordinary CI tests
 * require no browser dependencies.
 *
 * Usage:
 *   VITE_BASE_PATH=/BattleLab/ pnpm build
 *   node --import tsx tools/scenario-compat/browser-check.mjs
 *
 * License: MIT.
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { compareOutcomeAgainstExpected, loadOfflineCorpusCases } from './checker';

const PORT = Number(process.env.SCENARIO_COMPAT_PORT ?? 4179);
const CHROMIUM_PATH =
  process.env.CHROMIUM_PATH ??
  (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

const VALID_CASE_IDS = [
  'v1.0.0/cannae_inspired',
  'v2.0.0/era_encounter',
  'v2.1.0/hilltop_siege',
  'v21_full_options_edited_commanders',
];

const INVALID_CASE_IDS = [
  'invalid_bad_commander_traits',
  'invalid_unsupported_schema_version',
];

async function run() {
  const distIndex = resolve('apps/web/dist/index.html');
  if (!existsSync(distIndex)) {
    throw new Error(
      'Missing apps/web/dist/index.html. Run `VITE_BASE_PATH=/BattleLab/ pnpm build` first.',
    );
  }

  const { cases } = loadOfflineCorpusCases();
  const byId = new Map(cases.map((c) => [c.caseId, c]));

  const server = await preview({
    configFile: false,
    root: 'apps/web',
    base: '/BattleLab/',
    preview: { port: PORT, host: '127.0.0.1', strictPort: true },
  });

  const url = `http://127.0.0.1:${PORT}/BattleLab/`;
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const consoleErrors = [];
  const results = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(45_000);
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (!res.ok() && res.status() !== 304) {
        consoleErrors.push(`http ${res.status()}: ${res.url()}`);
      }
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () =>
        document.querySelector('#acc-total')?.textContent !== '0' &&
        document.querySelector('#viewport canvas') !== null,
    );

    // Open Save / Load tab
    await page.locator('[data-tab=left-io]').click();

    const uploadCase = async (name, buffer) => {
      await page.setInputFiles('#import-file-input', {
        name,
        mimeType: 'application/json',
        buffer,
      });
    };

    const exportCurrentScenario = async () => {
      const dlPromise = page.waitForEvent('download');
      await page.locator('#export-scenario-btn').click();
      const dl = await dlPromise;
      const dlPath = await dl.path();
      assert.ok(dlPath, 'Browser download path was empty');
      return await readFile(dlPath, 'utf8');
    };

    let lastValidCase = null;

    for (const caseId of VALID_CASE_IDS) {
      const item = byId.get(caseId);
      assert.ok(item, `Missing corpus case ${caseId}`);
      await uploadCase(`${caseId.replace(/\//g, '__')}.battlelab.json`, item.rawBuffer);
      const expectedName = item.expected.explicitFields.name;
      await page.waitForFunction(
        (name) => {
          const st = document.querySelector('#io-status')?.textContent ?? '';
          const inp = document.querySelector('#scenario-name-input');
          return st.includes('successfully') && inp && inp.value === name;
        },
        expectedName,
      );

      const exportedText = await exportCurrentScenario();
      const cmp = compareOutcomeAgainstExpected(
        item.expected,
        { ok: true, exportedJson: exportedText },
        { rawSourceBuffer: item.rawBuffer },
      );
      assert.equal(
        cmp.ok,
        true,
        `Browser round-trip failed for ${caseId}: ${JSON.stringify(cmp.diffs)}`,
      );
      results.push({
        caseId,
        action: 'import_and_reexport',
        ok: cmp.ok,
        normalizations: cmp.normalizations.length,
        exportedBytes: Buffer.byteLength(exportedText, 'utf8'),
        counts: cmp.actualCounts,
      });
      lastValidCase = item;
    }

    // Now upload invalid files and verify UI rejects them AND the previous valid scenario survives intact!
    assert.ok(lastValidCase, 'Expected a loaded valid scenario before testing rejection');
    for (const invalidId of INVALID_CASE_IDS) {
      const badItem = byId.get(invalidId);
      assert.ok(badItem, `Missing invalid case ${invalidId}`);
      await uploadCase(`${invalidId}.battlelab.json`, badItem.rawBuffer);
      await page.waitForFunction(() =>
        (document.querySelector('#io-status')?.textContent ?? '').startsWith('Error:'),
      );
      const statusText = (await page.textContent('#io-status')) ?? '';
      const rejectCmp = compareOutcomeAgainstExpected(
        badItem.expected,
        { ok: false, errors: [statusText] },
        { rawSourceBuffer: badItem.rawBuffer },
      );
      assert.equal(
        rejectCmp.ok,
        true,
        `Browser rejection check failed for ${invalidId}: ${JSON.stringify(rejectCmp.diffs)}`,
      );

      // Re-export immediately after rejection and verify the previously loaded scenario survived untouched!
      const survivedText = await exportCurrentScenario();
      const survivedCmp = compareOutcomeAgainstExpected(
        lastValidCase.expected,
        { ok: true, exportedJson: survivedText },
        { rawSourceBuffer: lastValidCase.rawBuffer },
      );
      assert.equal(
        survivedCmp.ok,
        true,
        `Previous scenario (${lastValidCase.caseId}) mutated after rejecting ${invalidId}: ${JSON.stringify(survivedCmp.diffs)}`,
      );
      results.push({
        caseId: invalidId,
        action: 'reject_and_preserve_previous',
        ok: true,
        uiStatus: statusText,
        preservedPreviousCaseId: lastValidCase.caseId,
      });
    }

    assert.equal(
      consoleErrors.length,
      0,
      `Unexpected browser errors during subpath save-compat check: ${consoleErrors.join('; ')}`,
    );

    await mkdir('test-results', { recursive: true });
    const summary = {
      schemaVersion: 1,
      baseUrl: url,
      chromiumPath: CHROMIUM_PATH ?? 'playwright-bundled',
      ok: true,
      verified: [
        'Subpath production build (/BattleLab/) boots cleanly with zero console/page/HTTP errors.',
        'Real UI file upload (#import-file-input) and JSON download (#export-scenario-btn) for v1.0.0, v2.0.0, v2.1.0, and edited-commander V2.1 fixture.',
        'Re-exported browser downloads pass strict field-level semantic comparison against independent corpus expectations.',
        'Invalid saves (bad commander traits, unsupported schemaVersion) are rejected in UI (#io-status) while preserving the previously loaded valid scenario intact on subsequent re-export.',
      ],
      notVerified: [
        'Battle gameplay parity or simulation outcomes across versions (file round-trips verify save preservation only).',
        'Visual rendering appearance on hardware GPU (software SwiftShader WebGL2 used for automated check).',
        'Mobile touch file-picker dialogs or external user uploads.',
      ],
      results,
    };
    await writeFile(
      'test-results/scenario-compat-browser.json',
      JSON.stringify(summary, null, 2) + '\n',
      'utf8',
    );
    console.log(
      `[scenario-compat:browser] PASS (${results.length} browser checks across v1.0.0, v2.0.0, v2.1.0, edited commanders & rejection survival) -> test-results/scenario-compat-browser.json`,
    );
  } finally {
    await browser.close();
    server.httpServer.close();
  }
}

run().catch((err) => {
  console.error('[scenario-compat:browser] FAIL:', err);
  process.exit(1);
});
