// Offline movement recording postgame review smoke test (#95).
// Exercises both generated offline single-file HTML artifacts (Track A, file:// with strict network block)
// and downloads produced by the built app in Worker, phone-touch, and local fallback modes (Track B).
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';
import {
  MOTION_BYTES,
  Recorder,
  measureRecordingArtifact,
} from '@battlelab/analytics';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.ts';
import { exercise } from '../v3-review-smoke.mjs';

const viewerTemplate = await readFile('apps/web/src/review.html', 'utf8');
const capturesDir = process.env.V3_CAPTURES || '';
const chromePath =
  process.env.CHROME_EXECUTABLE || process.env.CHROMIUM_PATH || '/usr/bin/google-chrome';

function launchChromium() {
  return chromium.launch({
    executablePath: chromePath,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
}

function recordMatch(sim, maxTick, onTick) {
  const startTick = sim.tick;
  const recorder = new Recorder(sim);
  const snapshots = new Map();
  const snap = () => {
    const score = sim.mission.current.score;
    snapshots.set(sim.tick, {
      alive: sim.formations.map((f) => f.aliveCount),
      cohesionPct: sim.formations.map((f) => Math.round(Math.round(f.cohesion * 1000) / 10)),
      energyPct: sim.formations.map((f) => Math.round(Math.round(f.avgStamina * 1000) / 10)),
      ...(score.controlTicks ? { points: [...controlPoints(score.controlTicks)] } : {}),
    });
  };
  snap();
  while (sim.tick < maxTick && sim.winnerArmyId === -1) {
    onTick?.(sim.tick);
    sim.step();
    recorder.capture(sim);
    if ((sim.tick - startTick) % recorder.interval === 0 || sim.tick === maxTick || sim.winnerArmyId !== -1) {
      snap();
    }
  }
  // Ensure final tick snapshot is always captured
  snap();
  return { recorder, recording: recorder.export(sim), snapshots };
}

async function checkLayout(page, expectedWidth, label) {
  const metrics = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const short = [...document.querySelectorAll('button,select')]
      .filter((el) => el.offsetHeight < 40 || el.offsetWidth < 34)
      .map((el) => `${el.id || el.tagName}(${el.offsetWidth}x${el.offsetHeight})`);
    return {
      width: innerWidth,
      over: document.documentElement.scrollWidth - innerWidth,
      short,
      storageKeys: {
        local: (() => {
          try {
            return localStorage.length;
          } catch {
            return 0;
          }
        })(),
        session: (() => {
          try {
            return sessionStorage.length;
          } catch {
            return 0;
          }
        })(),
      },
    };
  });
  assert.equal(metrics.width, expectedWidth, `${label}: unexpected viewport width ${metrics.width}`);
  assert.ok(metrics.over <= 1, `${label}: horizontal overflow ${metrics.over}px`);
  assert.deepEqual(metrics.short, [], `${label}: undersized controls: ${metrics.short.join(', ')}`);
  assert.equal(metrics.storageKeys.local, 0, `${label}: localStorage must stay empty`);
  assert.equal(metrics.storageKeys.session, 0, `${label}: sessionStorage must stay empty`);
}

async function openOfflineFile(browser, filePath, viewport, { hasTouch = false, isMobile = false } = {}) {
  const fileUrl = pathToFileURL(filePath).href;
  const context = await browser.newContext({
    viewport,
    hasTouch,
    isMobile,
    offline: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  const blocked = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  await page.route('**/*', (route) => {
    const reqUrl = route.request().url();
    if (reqUrl === fileUrl) return route.continue();
    blocked.push(reqUrl);
    return route.abort('blockedbyclient');
  });
  page.on('request', (req) => {
    const reqUrl = req.url();
    if (reqUrl !== fileUrl) blocked.push(`request:${reqUrl}`);
  });
  await page.goto(fileUrl, { waitUntil: 'load' });
  await page.waitForSelector('#title');
  return {
    context,
    page,
    errors,
    blocked,
    async verifyClean(label) {
      assert.deepEqual(blocked, [], `${label}: unexpected network requests: ${blocked.join(', ')}`);
      assert.deepEqual(errors, [], `${label}: unexpected errors: ${errors.join('; ')}`);
    },
    async close() {
      await context.close();
    },
  };
}

async function readDetailNumbers(page) {
  return page.evaluate(() => {
    const map = {};
    for (const div of document.querySelectorAll('#numbers > div')) {
      const k = div.querySelector('dt')?.textContent?.trim();
      const v = div.querySelector('dd')?.textContent?.trim();
      if (k) map[k] = v;
    }
    return {
      tick: document.querySelector('#seek').valueAsNumber,
      selectedId: document.querySelector('#detail').dataset.selectedGroupId,
      inside0: document.querySelector('#inside0').textContent.trim(),
      inside1: document.querySelector('#inside1').textContent.trim(),
      sampleStatus: document.querySelector('#sample-status').textContent.trim(),
      numbers: map,
    };
  });
}

async function runTrackA(browser, tempDir) {
  // Byte counts & source fixtures
  const districtSetup = loadGame('v3_district');
  assert.ok(districtSetup, 'v3_district setup missing');
  districtSetup.mission.generals = ['command-rules', 'command-rules'];
  const districtSim = new BattleSimulation(districtSetup, false);
  const districtData = recordMatch(districtSim, 1100, (t) => {
    if (t === 0) districtSim.mission.queue(districtSim, 0, 'hold');
  });
  const districtStats = measureRecordingArtifact(viewerTemplate, districtData.recording);
  const districtPath = join(tempDir, 'district-cumulative.html');
  await writeFile(districtPath, districtStats.html, 'utf8');

  // Case 1: Cumulative match offline verification (with real non-zero score change)
  {
    const session = await openOfflineFile(browser, districtPath, { width: 1280, height: 800 });
    try {
      const { page } = session;
      const targetGroup = districtData.recording.groups[1];
      await page.waitForFunction(() => document.querySelector('#group').options.length > 1);
      const optValue = await page.locator(`#group option[data-group-id="${targetGroup.id}"]`).getAttribute('value');
      assert.ok(optValue !== null, 'stable group option not found');
      await page.selectOption('#group', optValue);
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);

      // Step forward & back with #next-sample / #prev-sample
      await page.click('#next-sample');
      const sample1 = await readDetailNumbers(page);
      await page.click('#next-sample');
      const afterTwo = await readDetailNumbers(page);
      assert.ok(afterTwo.tick > sample1.tick, `expected afterTwo.tick (${afterTwo.tick}) > sample1.tick (${sample1.tick})`);
      await page.click('#prev-sample');
      const steppedBack = await readDetailNumbers(page);
      assert.equal(steppedBack.tick, sample1.tick, 'prev-sample did not return to previous sample');

      // Filter moments to score-change, verify real score changes exist, and jump to one preserving selection
      await page.selectOption('#moment-filter', 'score-change');
      const scoreCount = await page.locator('#list button').count();
      assert.ok(scoreCount > 0, 'expected non-zero score-change moments in 1100-tick district match');
      await page.locator('#list button').first().click();
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);

      // Also check decision filter and prev/next moment buttons preserve selection
      await page.selectOption('#moment-filter', 'decision');
      const decCount = await page.locator('#list button').count();
      assert.ok(decCount > 0, 'expected decision moments in district match');
      await page.selectOption('#moment-filter', 'score-change');
      await page.locator('#list button').first().click();
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);
      if (!(await page.isDisabled('#prev-moment'))) {
        await page.click('#prev-moment');
        assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);
      }
      if (!(await page.isDisabled('#next-moment'))) {
        await page.click('#next-moment');
        assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);
      }

      // Seek to the latest recorded sample and verify non-zero cumulative pts against source simulation snapshots
      await page.locator('#seek').evaluate((e) => {
        e.value = e.max;
        e.dispatchEvent(new Event('input'));
      });
      const sample2 = await readDetailNumbers(page);
      assert.ok(sample2.tick > sample1.tick, `expected sample2.tick (${sample2.tick}) > sample1.tick (${sample1.tick})`);
      const sample2Frame = districtData.recording.frames.find((f) => f.tick === sample2.tick);
      assert.ok(sample2Frame?.points && sample2Frame.points[0] + sample2Frame.points[1] > 0, 'expected non-zero cumulative points at sample2');

      for (const s of [sample1, sample2]) {
        const frame = districtData.recording.frames.find((f) => f.tick === s.tick);
        assert.ok(frame, `frame not found in source recording for tick ${s.tick}`);
        const k = 1 * districtData.recording.groupStride;
        const expectedAlive = frame.buffer[k + 3];
        const expectedCoh = Math.round(frame.buffer[k + 4] / 10);
        const expectedEn = Math.round(frame.buffer[k + 5] / 10);
        assert.equal(s.numbers['Present'], `${expectedAlive} / ${targetGroup.initial}`);
        assert.equal(s.numbers['Cohesion'], `${expectedCoh}%`);
        assert.equal(s.numbers['Energy'], `${expectedEn}%`);
        assert.match(s.inside0, /pts$/);
        assert.match(s.inside1, /pts$/);
        if (frame.points) {
          assert.equal(s.inside0.replace(/,/g, ''), `${frame.points[0]} pts`);
          assert.equal(s.inside1.replace(/,/g, ''), `${frame.points[1]} pts`);
        }
        const srcSnap = districtData.snapshots.get(s.tick);
        if (srcSnap) {
          assert.equal(expectedAlive, srcSnap.alive[1]);
          assert.equal(expectedCoh, srcSnap.cohesionPct[1]);
          assert.equal(expectedEn, srcSnap.energyPct[1]);
        }
        assert.equal(s.selectedId, targetGroup.id);
      }

      // Before / After compare around a post-scoring tick + jump before/after without losing selection
      await page.click('#cmp-around');
      const cmpText = await page.textContent('#compare-body');
      assert.match(cmpText, /Tick \d+ .* → Tick \d+/);
      assert.match(cmpText, /Score \(pts\)/);
      assert.match(cmpText, /\d+\.\d m/);
      assert.ok(cmpText.includes(targetGroup.id), 'compare panel should show stable group ID');
      assert.ok(!(await page.isDisabled('#cmp-before')));
      assert.ok(!(await page.isDisabled('#cmp-after')));
      await page.click('#cmp-before');
      const beforeTick = await page.locator('#seek').evaluate((e) => e.valueAsNumber);
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);
      await page.click('#cmp-after');
      const afterTick = await page.locator('#seek').evaluate((e) => e.valueAsNumber);
      assert.ok(afterTick >= beforeTick, 'afterTick should be >= beforeTick');
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);

      // Pin Before at score-change moment, step to end so compare spans actual score delta
      await page.click('#cmp-pin');
      await page.selectOption('#moment-filter', 'score-change');
      const firstScoreBtn = page.locator('#list button').last();
      await firstScoreBtn.click();
      await page.click('#cmp-pin');
      await page.locator('#seek').evaluate((e) => {
        e.value = e.max;
        e.dispatchEvent(new Event('input'));
      });
      const pinCmpText = await page.textContent('#compare-body');
      assert.match(pinCmpText, /Score \(pts\)/);
      assert.match(pinCmpText, /\(\+\d+\/|\(-\d+\/|\/\+\d+\)|\/-\d+\)/);
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);

      await checkLayout(page, 1280, 'case1-desktop-1280');
      if (capturesDir) {
        await page.screenshot({ path: join(capturesDir, 'desktop-1280-offline-compare.png'), fullPage: true });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await checkLayout(page, 390, 'case1-phone-390');
      if (capturesDir) {
        await page.screenshot({ path: join(capturesDir, 'phone-390-offline-compare.png'), fullPage: true });
      }
      await page.setViewportSize({ width: 320, height: 568 });
      await checkLayout(page, 320, 'case1-narrow-320');
      await session.verifyClean('case1-cumulative');
      console.log(`PASS track-a-case1-cumulative frames=${districtData.recording.frames.length} samples=${sample1.tick}->${sample2.tick} pts=${sample2Frame.points.join('-')}`);
    } finally {
      await session.close();
    }
  }

  // Case 2: Non-scoring match (deathmatch)
  const dmSetup = createMission('court');
  dmSetup.mission.kind = 'deathmatch';
  dmSetup.mission.engine = 'command-v1';
  const dmSim = new BattleSimulation(dmSetup, false);
  const dmData = recordMatch(dmSim, 140);
  const dmStats = measureRecordingArtifact(viewerTemplate, dmData.recording);
  const dmPath = join(tempDir, 'deathmatch.html');
  await writeFile(dmPath, dmStats.html, 'utf8');
  {
    const session = await openOfflineFile(browser, dmPath, { width: 1280, height: 800 });
    try {
      const { page } = session;
      const targetGroup = dmData.recording.groups[0];
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);
      await page.click('#next-sample');
      const s1 = await readDetailNumbers(page);
      await page.click('#next-sample');
      const s2 = await readDetailNumbers(page);
      assert.ok(s2.tick > s1.tick);
      assert.match(s1.inside0, /active$/);
      assert.doesNotMatch(s1.inside0, /pts$/);
      assert.match(s2.inside1, /active$/);
      for (const s of [s1, s2]) {
        const frame = dmData.recording.frames.find((f) => f.tick === s.tick);
        assert.ok(frame);
        assert.equal(s.numbers['Present'], `${frame.buffer[3]} / ${targetGroup.initial}`);
      }
      await page.click('#cmp-around');
      const cmpText = await page.textContent('#compare-body');
      assert.match(cmpText, /Score \(active\)/);
      assert.doesNotMatch(cmpText, /pts/);
      assert.equal(await page.getAttribute('#detail', 'data-selected-group-id'), targetGroup.id);
      await checkLayout(page, 1280, 'case2-deathmatch-1280');
      await session.verifyClean('case2-deathmatch');
      console.log(`PASS track-a-case2-deathmatch frames=${dmData.recording.frames.length} unit=active`);
    } finally {
      await session.close();
    }
  }

  // Case 3: Hostile untrusted labels & Unicode
  {
    const hostileLong = '</script><script>window.__xss=1</script><img src=x onerror="window.__xss=2"> <!-- --> $& $$ 💠 עברית';
    const hostileShort = '</script><script>window.__xss=1</script> $& $$ 💠 עברית';
    const setup = createMission('district');
    setup.name = hostileLong;
    setup.armies[0].name = hostileShort;
    setup.formations[0].name = hostileShort;
    const sim = new BattleSimulation(setup, false);
    sim.mission.current.entries.push({ tick: 0, group: 0, kind: 'order', text: hostileLong });
    const rec = new Recorder(sim).export(sim);
    const hostileHtml = measureRecordingArtifact(viewerTemplate, rec).html;
    const hostilePath = join(tempDir, 'hostile.html');
    await writeFile(hostilePath, hostileHtml, 'utf8');

    const session = await openOfflineFile(browser, hostilePath, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
    try {
      const { page } = session;
      const xss = await page.evaluate(() => window.__xss);
      assert.equal(xss, undefined, 'hostile payload executed script');
      assert.equal(await page.textContent('#title'), hostileLong);
      assert.equal(await page.textContent('#army0'), hostileShort);
      const listText = await page.textContent('#list');
      assert.ok(listText.includes(hostileLong), 'event text was not rendered verbatim');
      await checkLayout(page, 390, 'case3-hostile-390');
      await session.verifyClean('case3-hostile');
      console.log('PASS track-a-case3-hostile-xss');
    } finally {
      await session.close();
    }
  }

  // Case 4a: Omitted opening + middle gap + corrupt buffer + truncated tail + droppedEvents
  {
    const setup = createMission('court');
    const sim = new BattleSimulation(setup, true);
    while (sim.tick < 40) sim.step();
    const rec = new Recorder(sim);
    while (sim.tick < 100) {
      sim.step();
      rec.capture(sim);
    }
    const tampered = structuredClone(rec.export(sim));
    tampered.frames.splice(2, 1); // middle gap
    tampered.frames[2].buffer = [0, 1, 2]; // corrupt buffer
    tampered.frames.pop(); // truncated tail < declared end
    tampered.provenance.droppedEvents = 17;
    const tamperedPath = join(tempDir, 'tampered.html');
    await writeFile(tamperedPath, measureRecordingArtifact(viewerTemplate, tampered).html, 'utf8');

    const session = await openOfflineFile(browser, tamperedPath, { width: 1280, height: 800 });
    try {
      const { page } = session;
      assert.equal(await page.locator('#integrity').isVisible(), true);
      const notice = await page.textContent('#integrity');
      assert.match(notice, /Omitted history/);
      assert.match(notice, /Sample gap/);
      assert.match(notice, /Truncated sample tail/);
      assert.match(notice, /Missing or damaged sample data/);
      assert.match(notice, /17 older event/);
      await page.click('#next-sample');
      await page.click('#cmp-around');
      assert.match(await page.textContent('#compare-body'), /Tick \d+/);
      if (capturesDir) {
        await page.screenshot({ path: join(capturesDir, 'offline-truncated-hostile.png'), fullPage: true });
      }
      await checkLayout(page, 1280, 'case4a-tampered-1280');
      await session.verifyClean('case4a-tampered');
      console.log('PASS track-a-case4a-tampered-integrity');
    } finally {
      await session.close();
    }
  }

  // Case 4b: Legacy pre-#95 recording lacking groups[].id, scoring, scoreUnit, provenance
  {
    const setup = createMission('court');
    const sim = new BattleSimulation(setup, false);
    const { recording } = recordMatch(sim, 60);
    const legacy = structuredClone(recording);
    delete legacy.scoring;
    delete legacy.scoreUnit;
    delete legacy.provenance;
    legacy.groups = recording.groups.map(({ id: _omit, ...rest }) => rest);
    const legacyPath = join(tempDir, 'legacy.html');
    await writeFile(legacyPath, measureRecordingArtifact(viewerTemplate, legacy).html, 'utf8');

    const session = await openOfflineFile(browser, legacyPath, { width: 1280, height: 800 });
    try {
      const { page } = session;
      assert.equal(await page.locator('#integrity').isVisible(), true);
      const notice = await page.textContent('#integrity');
      assert.match(notice, /Older recording format/);
      assert.match(notice, /groups\[\]\.id/);
      assert.match(notice, /scoring/);
      assert.match(notice, /scoreUnit/);
      assert.match(notice, /provenance/);
      await page.click('#next-sample');
      await page.click('#cmp-around');
      assert.match(await page.textContent('#compare-body'), /group-0/);
      await session.verifyClean('case4b-legacy');
      console.log('PASS track-a-case4b-legacy-compat');
    } finally {
      await session.close();
    }
  }

  // Case 5: Ordinary and large 10k byte counts
  const courtSim = new BattleSimulation(createMission('court'), false);
  const courtRec = recordMatch(courtSim, 200).recording;
  const courtStats = measureRecordingArtifact(viewerTemplate, courtRec);

  const grandSetup = loadGame('v3_grand');
  assert.ok(grandSetup, 'v3_grand setup missing');
  const grandSim = new BattleSimulation(grandSetup, false);
  const grandRec = recordMatch(grandSim, 100).recording;
  const grandStats = measureRecordingArtifact(viewerTemplate, grandRec);
  const grandRawBytes = grandRec.frames.length * grandRec.frames[0].buffer.byteLength;
  assert.ok(grandRawBytes <= MOTION_BYTES, `grand raw bytes ${grandRawBytes} > ${MOTION_BYTES}`);
  assert.ok(districtStats.htmlBytes < 2_000_000);
  assert.ok(courtStats.htmlBytes < 2_000_000);
  assert.ok(grandStats.htmlBytes < 2_000_000);
  console.log(
    `BYTES ordinary-district: span=${districtData.recording.start}-${districtData.recording.end} json=${districtStats.jsonBytes} html=${districtStats.htmlBytes} frames=${districtStats.frameCount}`,
  );
  console.log(
    `BYTES ordinary-court: span=${courtRec.start}-${courtRec.end} json=${courtStats.jsonBytes} html=${courtStats.htmlBytes} frames=${courtStats.frameCount}`,
  );
  console.log(
    `BYTES large-10k-grand: span=${grandRec.start}-${grandRec.end} json=${grandStats.jsonBytes} html=${grandStats.htmlBytes} frames=${grandStats.frameCount} rawMotion=${grandRawBytes}`,
  );

  // Case 6: Existing tools/v3-review-smoke.mjs compatibility across all 5 viewports
  const compat = await exercise(browser, districtStats.html);
  console.log(`PASS track-a-case6-legacy-exercise end=${compat.end} viewports=${compat.checks.length}`);
}

async function runTrackB(browser, baseUrl, tempDir, label, query, viewport, touchOpts = {}) {
  const context = await browser.newContext({
    viewport,
    acceptDownloads: true,
    ...touchOpts,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  try {
    await page.goto(baseUrl + query);
    await page.waitForSelector('#mission-open:not([hidden])');
    const expectWorker = !query.includes('local');
    await page.waitForFunction(
      (wantWorker) => {
        const txt = document.querySelector('#perf-backend')?.textContent || '';
        return wantWorker ? txt.includes('Worker') : /local|main/i.test(txt);
      },
      expectWorker,
    );
    const liveClose = page.locator('#live-map-close');
    if (await liveClose.isVisible().catch(() => false)) {
      await liveClose.click();
    }
    const interact = async (sel) => {
      if (touchOpts.hasTouch) await page.locator(sel).tap();
      else await page.locator(sel).click();
    };
    await interact('[data-speed="4"]');
    const playBtn = page.locator('#play-pause-btn');
    if (await playBtn.isVisible().catch(() => false)) {
      const playText = (await playBtn.textContent())?.trim() || '';
      if (/Start|Resume|Play/i.test(playText)) {
        await interact('#play-pause-btn');
      }
    } else {
      await interact('#mission-open');
      await page.waitForSelector('#mission-panel[open]');
      await interact('#m-play');
    }
    await page.waitForFunction(() => {
      const slider = document.querySelector('#rewind-slider');
      return slider && slider.valueAsNumber >= 45;
    });
    if (await playBtn.isVisible().catch(() => false)) {
      const afterPlayText = (await playBtn.textContent())?.trim() || '';
      if (/Pause/i.test(afterPlayText)) {
        await interact('#play-pause-btn');
      }
    }
    if (!(await page.locator('#mission-panel[open]').isVisible().catch(() => false))) {
      await interact('#mission-open');
      await page.waitForSelector('#mission-panel[open]');
    }
    await interact('[data-page="replay"]');
    const downloadPromise = page.waitForEvent('download');
    await interact('#m-recording');
    const download = await downloadPromise;
    const filename = download.suggestedFilename();
    assert.match(filename, /^battlelab-movement-.*\.html$/, `${label}: bad filename ${filename}`);
    const savedPath = join(tempDir, `${label}-${filename}`);
    await download.saveAs(savedPath);

    // Open downloaded artifact completely offline via file://
    const offline = await openOfflineFile(browser, savedPath, viewport, touchOpts);
    try {
      const rp = offline.page;
      await rp.waitForFunction(() => document.querySelector('#group').options.length > 0);
      const firstId = await rp.locator('#group option').first().getAttribute('data-group-id');
      assert.ok(firstId, `${label}: downloaded recording missing data-group-id`);
      assert.equal(await rp.getAttribute('#detail', 'data-selected-group-id'), firstId);
      if (!(await rp.isDisabled('#next-sample'))) {
        await rp.click('#next-sample');
      }
      await rp.click('#cmp-around');
      assert.match(await rp.textContent('#compare-body'), /Tick \d+/);
      assert.equal(await rp.getAttribute('#detail', 'data-selected-group-id'), firstId);
      await checkLayout(rp, viewport.width, `${label}-offline`);
      await offline.verifyClean(`${label}-offline`);
    } finally {
      await offline.close();
    }
    assert.deepEqual(errors, [], `${label}: app errors: ${errors.join('; ')}`);
    console.log(`PASS track-b-${label} file=${filename}`);
  } finally {
    await context.close();
  }
}

const tempDir = await mkdtemp(join(tmpdir(), 'battlelab-review-95-'));
if (capturesDir) await mkdir(capturesDir, { recursive: true });
const browser = await launchChromium();
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4291, strictPort: true },
});
try {
  await runTrackA(browser, tempDir);
  const baseUrl = 'http://127.0.0.1:4291/';
  await runTrackB(
    browser,
    baseUrl,
    tempDir,
    'desktop-1280-worker',
    '?mission=district&engine=command&generals=fair.fair',
    { width: 1280, height: 800 },
  );
  await runTrackB(
    browser,
    baseUrl,
    tempDir,
    'phone-390-worker',
    '?mission=district&engine=command&generals=fair.fair',
    { width: 390, height: 844 },
    { hasTouch: true, isMobile: true },
  );
  await runTrackB(
    browser,
    baseUrl,
    tempDir,
    'desktop-1280-local',
    '?local&mission=district&engine=command&generals=fair.fair',
    { width: 1280, height: 800 },
  );
} finally {
  await server.close();
  await browser.close();
  await rm(tempDir, { recursive: true, force: true });
}
