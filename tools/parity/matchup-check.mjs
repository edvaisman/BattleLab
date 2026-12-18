/** Exercise the two actual packages with isolated browser profiles, a Worker
 * and local playback. Compare the browser's own save with the headless game. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  FIELD_RULES,
  FIRST_FIELD,
  profileGame,
  PROFILE_MODES,
  PROFILE_RULES,
  RALLY_FIELD,
} from '@battlelab/scenario-schema';
import { readLaunch } from '../../apps/web/src/missionLinks.js';
import { mapOrder } from '../../apps/web/src/command/commandTree.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { checkpoint, equalState } from './checkpoint.mjs';
const root = resolve(process.argv[2]);
const captures = resolve(process.argv[3]);
mkdirSync(captures, { recursive: true });
const origin = 'http://127.0.0.1:4289',
  flags = new Set(process.argv.slice(4));
const release = flags.has('--field');
// --upgrade starts in the archived build and continues in the new package on
// the same origin. Exercise the actual IndexedDB save, including its rule ID.
const upgrade = flags.has('--upgrade');
const crossing = flags.has('--crossing');
const watchRiders = flags.has('--watch-riders');
const finish = flags.has('--finish');
if (finish) assert(watchRiders && !upgrade, 'Use --field --direct --watch-riders --finish');
if (watchRiders) assert(release && !crossing && flags.has('--direct'));
if (upgrade || crossing) assert(release && !flags.has('--offline') && !flags.has('--all'));
const releasedRules = upgrade ? FIRST_FIELD : FIELD_RULES;
const entry = release ? 'index.html' : 'matchups.html';
const build = JSON.parse(readFileSync(join(root, 'dist/build.json')));
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  glb: 'model/gltf-binary',
  json: 'application/json',
  mp3: 'audio/mpeg',
  txt: 'text/plain',
};
const files = new Map();
const hash = (data) => createHash('sha256').update(data).digest('hex');
for (const [name, digest] of Object.entries(build.sha256)) {
  assert(!name.includes('..') && !name.startsWith('/'));
  const body = readFileSync(join(root, 'dist', name));
  assert.equal(hash(body), digest);
  const contentType = types[name.split('.').at(-1)];
  assert(contentType);
  files.set('/' + (name === 'index.html' ? entry : name), { body, contentType });
}
if (upgrade) {
  const archive = JSON.parse(readFileSync(join(root, 'dist/build-valley-v7.json')));
  assert.notEqual(archive.revision, build.revision);
  for (const [name, digest] of Object.entries(archive.sha256)) {
    assert(!name.includes('..') && !name.startsWith('/'));
    const body = readFileSync(join(root, 'dist', name));
    assert.equal(hash(body), digest);
    const contentType = types[name.split('.').at(-1)];
    assert(contentType);
    if (files.has('/' + name)) assert.equal(hash(files.get('/' + name).body), digest);
    files.set('/' + name, { body, contentType });
  }
  assert(files.has('/valley-v7.html'));
}
const portable = join(root, release ? 'BattleLab-Field.html' : 'BattleLab-Matchups.html');
console.log('source', build.revision, 'offline', hash(readFileSync(portable)));
const holdFile = process.argv.find((t) => t.startsWith('--hold-links='))?.split('=')[1];
const cases = holdFile
  ? readFileSync(holdFile, 'utf8')
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s))
  : [null];
if (holdFile)
  assert.deepEqual(cases.map((x) => x.board + '/' + x.seat).sort(), [
    'challenge/0',
    'challenge/1',
    'mixed/0',
    'mixed/1',
    'peer/0',
    'peer/1',
  ]);
async function inspect(engine, browser, mobile, offline, hold) {
  const id = [
    engine.name(),
    mobile ? 'phone' : 'desktop',
    offline ? 'portable' : 'web',
    ...(hold ? [hold.board, String(hold.seat)] : []),
  ].join('-');
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const p = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile });
  const errors = [];
  p.on('crash', () => console.error('Page crashed', id));
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message.slice(0, 250));
  });
  p.setDefaultTimeout(95000);
  const rawFile = offline && (engine === webkit || flags.has('--file')) && !flags.has('--http');
  const url = rawFile ? pathToFileURL(portable).href : origin + '/' + (upgrade ? 'valley-v7.html' : entry);
  await p.route(/^https?:/, (route) => {
    const u = new URL(route.request().url());
    if (u.origin === origin) {
      if (offline && u.pathname === '/' + entry)
        return route.fulfill({ path: portable, contentType: 'text/html; charset=utf-8' });
      if (!offline && files.has(u.pathname)) return route.fulfill(files.get(u.pathname));
    }
    errors.push('Unexpected request ' + u.origin + u.pathname);
    return route.abort();
  });
  const press = (s) => (mobile ? p.tap(s) : p.click(s));
  const steppe = release && !watchRiders && mobile !== flags.has('--opposite');
  const other = hold ? hold.seat === 1 : flags.has('--opposite');
  const side = release ? (steppe || watchRiders ? 1 : 0) : other ? 1 : 0;
  const local = mobile && !flags.has('--worker');
  const suffix = local ? '&local' : '';
  const opts = release
    ? steppe
      ? ['maneuvering-v1', 'neural-v2']
      : ['daring-v1', 'disciplined-v1']
    : hold
      ? other
        ? ['fair', 'neural-v2']
        : ['neural-v2', 'fair']
      : other
        ? ['daring-v1', 'neural-v2']
        : ['neural-v2', 'balanced-v1'];
  const preview = async () => p.goto(url + '?setup' + suffix);
  const launch = hold ? new URL(hold.suffix, origin + '/matchups.html') : undefined;
  const field = release
    ? profileGame(crossing ? 'v3_mixed_crossing' : steppe ? 'v4_open_steppe' : 'v4_wooded_valley')
    : launch
      ? await readLaunch(launch)
      : undefined;
  if (release) {
    field.mission.generals = opts;
    field.mission.commandRules = releasedRules;
  }
  try {
    if (release) {
      await preview();
      await p.waitForSelector('#launch-map');
      assert.equal(await p.inputValue('#launch-map'), 'v4_wooded_valley');
      assert.equal(await p.inputValue('#launch-general0'), 'daring-v1');
      assert.equal(await p.inputValue('#launch-general1'), 'disciplined-v1');
      assert.equal(await p.inputValue('#launch-role'), 'watch');
      assert.match(await p.textContent('#launch-count'), /1,500 vs 1,500.*20 groups/);
      for (const role of ['watch-3d', 'play-0', 'play-1', 'watch']) {
        await p.selectOption('#launch-role', role);
        assert.equal(await p.inputValue('#launch-role'), role);
      }
      for (const key of ['v4_open_steppe', 'v3_contested_ridge', 'v3_mixed_crossing', field.id]) {
        await p.selectOption('#launch-map', key);
        assert.equal(await p.inputValue('#launch-mode'), 'authored');
      }
      for (const s of [0, 1]) {
        const box = '#launch-general' + s;
        for (const name of [...PROFILE_MODES, 'neural-v2', opts[s]]) {
          await p.selectOption(box, name);
          assert.equal(await p.inputValue(box), name);
        }
      }
      await press('#launch-swap');
      assert.equal(await p.inputValue('#launch-general1'), opts[0]);
      await press('#launch-swap');
      assert(await p.locator('#launch-config').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await p.screenshot({ path: join(captures, id + '-setup.png') });
      if (flags.has('--direct')) {
        const link =
          '?field=' +
          releasedRules +
          '&contest=points&mission=' +
          field.id +
          '&seed=' +
          field.seed +
          '&generals=' +
          opts.join('.') +
          '&view=map&group=side' +
          side +
          (watchRiders ? '_10' : '_9');
        await p.goto(url + link + suffix);
        await p.waitForSelector('#live-map-dialog[open]');
        await press('#live-map-play');
      } else await press('#launch-go');
      await p.waitForSelector('#live-map-dialog[open]');
      await p.waitForFunction(() => document.querySelector('#live-map-groups')?.options.length === 20);
      assert.equal(await p.inputValue('#live-map-groups'), watchRiders ? '19' : steppe ? '18' : '8');
      assert.match(
        await p.textContent('#live-map-sides'),
        steppe ? /Maneuvering.*Trained pair/ : /Daring.*Disciplined/,
      );
    } else if (hold) {
      assert(launch.origin === origin && launch.pathname === '/matchups.html' && field?.mission);
      assert.equal(hold.seed, 31000000);
      assert.equal(hold.field ?? PROFILE_RULES, flags.has('--rally') ? RALLY_FIELD : PROFILE_RULES);
      assert.equal(field.mission.commandRules, hold.field ?? PROFILE_RULES);
      await p.goto(url + launch.search + suffix);
      await p.waitForSelector('#live-map-dialog[open]');
      await p.waitForFunction(
        (n) => document.querySelector('#live-map-groups')?.options.length === n,
        field.formations.length,
      );
      const first = field.formations.findIndex((f) => f.armyId === side);
      assert.equal(launch.searchParams.get('group'), field.formations[first].id);
      assert.equal(await p.inputValue('#live-map-groups'), String(first));
      assert.match(await p.textContent('#live-map-sides'), /Trained pair/);
      await press('#live-map-play');
    } else {
      await preview();
      await p.waitForSelector('#launch-map');
      assert.equal(await p.inputValue('#launch-map'), 'v3_contested_ridge');
      assert.equal(await p.inputValue('#launch-mode'), 'authored');
      assert.equal(await p.textContent('#launch-title'), 'Team trial');
      for (const s of [0, 1]) {
        const box = '#launch-general' + s;
        const before = await p.inputValue(box);
        assert.equal(before, s === 0 ? 'neural-v2' : 'balanced-v1');
        for (const name of [...PROFILE_MODES, 'neural-v2']) {
          await p.selectOption(box, name);
          assert.equal(await p.inputValue(box), name);
        }
        await p.selectOption(box, before);
      }
      await press('#launch-swap');
      assert.equal(await p.inputValue('#launch-general1'), 'neural-v2');
      if (other) await p.selectOption('#launch-general0', 'daring-v1');
      else await press('#launch-swap');
      assert(await p.locator('#launch-config').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await p.screenshot({ path: join(captures, id + '-setup.png') });
      if (other) {
        await p.goto(
          url +
            '?field=profiles-v4&contest=points&mission=v3_contested_ridge&seed=8952000&generals=' +
            opts.join('.') +
            '&view=map&group=side1_9' +
            suffix,
        );
        await p.waitForSelector('#live-map-dialog[open]');
        await press('#live-map-play');
      } else await press('#launch-go');
      await p.waitForSelector('#live-map-dialog[open]');
      await p.waitForFunction(() => document.querySelector('#live-map-groups')?.options.length === 20);
      assert.equal(await p.inputValue('#live-map-groups'), side ? '18' : '8');
      assert.match(
        await p.textContent('#live-map-sides'),
        side ? /Daring.*Trained pair/ : /Trained pair.*Balanced/,
      );
    }
    assert(await p.locator('#live-map-dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
    await p.selectOption('#live-map-speed', '4');
    if (finish) {
      // Reopen Valley from setup. WebKit used to exit while drawing the
      // cavalry. Waiting for Replay also catches a stall after that point.
      await p.waitForFunction(() => document.querySelector('#live-map-play').textContent === 'Replay', null, {
        timeout: 540000,
      });
      // Victory closes the map. Check the result the player sees, as the
      // hidden map can still contain the score on its penultimate repaint.
      await p.waitForSelector('#victory-banner:visible');
      assert.equal(await p.textContent('#victory-title'), 'Indigo wins');
      const tick = Number(await p.inputValue('#rewind-slider'));
      assert.equal(tick, 5938);
      assert.equal(await p.inputValue('#live-map-groups'), '19');
      const readout = await p.textContent('#victory-summary');
      assert.match(readout, /^Control points 0–120\n/);
      assert.match(readout, /Elapsed 04:56\.9$/);
      await p.screenshot({ path: join(captures, id + '-finish.png') });
      const backend = await p.textContent('#perf-backend');
      if (!rawFile || local) assert.equal(backend, local ? 'Local' : 'Worker');
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ id, backend, tick, readout, revision: build.revision }));
      return;
    }
    const target = watchRiders ? 986 : flags.has('--review') ? (other ? 821 : 1021) : release ? 121 : 31;
    const traceProgress = flags.has('--progress');
    for (let step = traceProgress ? 100 : target; ; step += 100) {
      await p.waitForFunction((t) => document.querySelector('#rewind-slider').valueAsNumber >= t, Math.min(step, target), {
        timeout: 210000,
      });
      if (traceProgress)
        console.log(id, 'tick', await p.inputValue('#rewind-slider'), 'rewind', await p.textContent('#perf-history'));
      if (step >= target) break;
    }
    await press('#live-map-play');
    await p.waitForFunction(() => document.querySelector('#live-map-play').textContent === 'Resume');
    // Resume reflects the click. The Worker still has to deliver the final
    // paused tick at 4x. Wait for the clock to settle before changing views.
    const tick = await p.evaluate(async () => {
      const slider = document.getElementById('rewind-slider');
      let stable = performance.now(),
        last = slider.valueAsNumber;
      const limit = stable + 10000;
      while (performance.now() - stable < 600) {
        if (performance.now() > limit) throw Error('Map clock did not stop');
        await new Promise(requestAnimationFrame);
        if (last !== slider.valueAsNumber) {
          stable = performance.now();
          last = slider.valueAsNumber;
        }
      }
      return last;
    });
    const selected = Number(await p.inputValue('#live-map-groups'));
    const label = await p.textContent('#live-map-selected');
    const order = await p.textContent('#live-map-orders');
    if (!hold) assert.match(label, watchRiders ? /Indigo Reserve Wardens/ : /Reserve Spears/);
    assert.match(order, /Now /);
    await p.screenshot({ path: join(captures, id + '-map.png') });
    await press('#live-map-close');
    await p.waitForFunction(() =>
      ['Local', 'Worker'].includes(document.querySelector('#perf-backend')?.textContent),
    );
    const backend = await p.textContent('#perf-backend');
    // On a file URL WebKit can reject blob Workers. The app then switches
    // to local simulation. Require a Worker for every hosted desktop check.
    console.log('backend', id, rawFile ? 'file' : 'http', backend, tick);
    if (!rawFile || local) assert.equal(backend, local ? 'Local' : 'Worker');
    assert.equal(+(await p.inputValue('#rewind-slider')), tick);
    const saved = await checkpoint(p, tick);
    assert.equal(saved.scenario.seed, field?.seed ?? 8952000);
    assert.equal(saved.scenario.mission.commandRules, release ? releasedRules : (hold?.field ?? PROFILE_RULES));
    assert.deepEqual(saved.scenario.mission.generals, opts);
    const mem = saved.snapshot.mission.generalDecision.sides[side];
    // Profiles have no neural fallback flag. A trained team must explicitly keep its network.
    assert.equal(mem.neuralFallback, opts[side] === 'neural-v2' ? false : undefined);
    if (!hold && opts[side] === 'neural-v2') {
      assert.equal(mem.chain.memory.length, 40);
      assert.ok(mem.chain.commanders.some((c) => c.memory?.length === 24));
    } else {
      assert.equal(mem.vision, 'fair-reports');
      assert(mem.chain && mem.lastReviewTick >= 20);
    }
    const game = field ?? loadGame('v3_contested_ridge');
    if (!field) {
      game.seed = 8952000;
      game.mission.generals = opts;
    }
    const sim = new BattleSimulation(game, true);
    assert.equal(digestState(sim.scenario), digestState(saved.scenario), 'same setup');
    while (sim.tick < tick) sim.step();
    assert.equal(sim.formations[selected].armyId, side);
    assert.equal(order, mapOrder(sim, selected, null), 'order shown for the paused formation');
    if (watchRiders) {
      const active = sim.mission.current.groups[selected].field.order;
      assert.equal(active.method, 'sweep');
      assert.equal(active.tick, 820);
    }
    const snapshot = sim.captureSnapshot();
    equalState(saved, { snapshot, digest: digestState(snapshot) }, id);
    if (upgrade) await p.goto(origin + '/' + entry + '?setup' + suffix);
    else await preview();
    await p.waitForSelector('#launch-continue:visible');
    await press('#launch-continue');
    await p.waitForFunction((t) => document.querySelector('#rewind-slider')?.valueAsNumber === t, tick);
    const recovered = await checkpoint(p, tick, saved.written);
    assert.equal(digestState(recovered.scenario), digestState(saved.scenario), 'retained original rules');
    equalState(recovered, saved, id + ' resumed');
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        id,
        tick,
        opts,
        backend,
        transport: rawFile ? 'file' : 'http',
        seed: saved.scenario.seed,
        ...(field ? { board: field.id, field: saved.scenario.mission.commandRules } : {}),
        digest: saved.digest,
        restored: true,
        ...(upgrade ? { continuedIn: build.revision } : {}),
        people: sim.agentCount,
        label,
        selected,
        order,
      }),
    );
  } catch (e) {
    console.error(
      id,
      await p
        .locator('#live-map-readout')
        .textContent({ timeout: 1500 })
        .catch(() => ''),
      errors.slice(0, 3),
    );
    await p.screenshot({ path: join(captures, id + '-error.png'), timeout: 10000 }).catch(() => {});
    throw e;
  } finally {
    await p.close();
  }
}
for (const engine of [chromium, webkit]) {
  if (flags.has('--webkit') && engine !== webkit) continue;
  if (flags.has('--chromium') && engine !== chromium) continue;
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  try {
    const screens = flags.has('--all') || flags.has('--sizes') ? [false, true] : [engine === webkit];
    const formats = flags.has('--all') ? [false, true] : [flags.has('--offline')];
    for (const offline of formats)
      for (const mobile of screens)
        for (const sample of cases) await inspect(engine, browser, mobile, offline, sample);
  } finally {
    await browser.close();
  }
}
