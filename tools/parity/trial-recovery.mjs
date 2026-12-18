/** Serve the three playtest packages at one origin in a disposable browser.
 * The real owner playtest and personal browser data are never opened. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';

const [primary, trial, note, matchups] = process.argv.slice(2);
assert(primary && trial);
const origin = 'http://127.0.0.1:4291';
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
let rules;
for (const dir of [primary, trial, matchups].filter(Boolean)) {
  const manifest = JSON.parse(readFileSync(join(dir, 'build.json'), 'utf8'));
  if (rules) assert.equal(rules, manifest.rules);
  rules = manifest.rules;
  for (const [name, hash] of Object.entries(manifest.sha256)) {
    assert(!name.includes('..') && !name.startsWith('/'));
    const body = readFileSync(join(dir, name));
    assert.equal(createHash('sha256').update(body).digest('hex'), hash);
    const path =
      name === 'index.html'
        ? dir === primary
          ? '/'
          : dir === trial
            ? '/command.html'
            : '/matchups.html'
        : '/' + name;
    if (files.has(path)) assert.equal(files.get(path).hash, hash, path);
    const contentType = types[name.split('.').at(-1)];
    assert(contentType, name);
    files.set(path, { body, hash, contentType });
  }
  console.log(
    dir === primary ? 'primary' : dir === trial ? 'trial' : 'matchups',
    manifest.revision,
    manifest.rules,
  );
}
const regular = 'current-v3-r' + rules,
  isolated = 'command-trial/' + regular,
  separate = 'matchups/' + regular;
for (const engine of [chromium, webkit]) {
  const mobile = engine === webkit;
  const browser = await engine.launch(
    mobile
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  try {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      hasTouch: true,
      isMobile: mobile,
    });
    const errors = [];
    await context.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.protocol === 'blob:' || u.protocol === 'data:') return route.continue();
      const file = u.origin === origin && files.get(u.pathname);
      if (!file) {
        errors.push(u.pathname);
        return route.abort();
      }
      return route.fulfill({ body: file.body, contentType: file.contentType });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    page.on('pageerror', (e) => errors.push(e.message));
    const go = (path, options) => page.goto(origin + path + '?' + options + (mobile ? '&local' : ''));
    const waitTick = (t) =>
      page.waitForFunction((t) => document.getElementById('rewind-slider')?.valueAsNumber === t, t);
    const read = async () =>
      page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const r = indexedDB.open('battlelab-recovery', 1);
          r.onerror = () => reject(r.error);
          r.onsuccess = () => resolve(r.result);
        });
        try {
          return await new Promise((resolve, reject) => {
            const tx = db.transaction('sessions', 'readonly');
            const cur = tx.objectStore('sessions').openCursor();
            const result = {};
            cur.onerror = () => reject(cur.error);
            cur.onsuccess = () => {
              const row = cur.result;
              if (!row) {
                resolve(result);
                return;
              }
              const e = row.value;
              result[row.key] = [
                e.scenario.seed,
                e.snapshot.tick,
                JSON.stringify(e.snapshot),
                e.scenario.mission.generals[0],
                e.written,
              ];
              row.continue();
            };
          });
        } finally {
          db.close();
        }
      });
    const save = async (key, tick) => {
      const request = await page.evaluate(() => {
        const start = Date.now();
        window.dispatchEvent(new Event('pagehide'));
        return start;
      });
      const timeout = Date.now() + 30000;
      while (Date.now() < timeout) {
        const rows = await read();
        if (rows[key]?.[1] === tick && rows[key][4] >= request) {
          for (const r of Object.values(rows)) {
            r[2] = createHash('sha256').update(r[2]).digest('hex');
            r.pop();
          }
          return rows;
        }
        await page.waitForTimeout(200);
      }
      throw Error('No matching save ' + key + ' ' + tick);
    };
    // "court" is a seeded preset. Authored archive cards can have a fixed seed.
    const enter = async (path, seed, mode, n, key) => {
      await go(
        path,
        path === '/matchups.html'
          ? 'mission=v3_contested_ridge&field=profiles-v4&contest=points&seed=' +
              seed +
              '&generals=' +
              mode +
              '.balanced-v1'
          : 'mission=court&engine=command&seed=' + seed + '&generals=' + mode + '.fair',
      );
      await page.waitForSelector('#mission-open:visible');
      await waitTick(0);
      for (let j = 1; j <= n; j++) {
        await page.tap('#step-btn');
        await waitTick(j);
      }
      const p = await save(key, n);
      assert.equal(p[key][0], seed);
      assert.equal(p[key][3], mode);
      return p;
    };
    const a = await enter('/', 18170010, 'command-rules', 1, regular);
    assert.deepEqual(Object.keys(a), [regular]);
    const b = await enter('/command.html', 18170011, 'neural-v2', 2, isolated);
    assert.deepEqual(Object.keys(b).sort(), [regular, isolated].sort());
    assert.deepEqual(a[regular], b[regular]);
    const complete = matchups ? await enter('/matchups.html', 8952000, 'neural-v2', 3, separate) : b;
    if (matchups) {
      assert.deepEqual(Object.keys(complete).sort(), [regular, isolated, separate].sort());
      assert.deepEqual(complete[regular], a[regular]);
      assert.deepEqual(complete[isolated], b[isolated]);
    }
    for (const [path, slot, tick] of [
      ['/', regular, 1],
      ['/command.html', isolated, 2],
      ...(matchups ? [['/matchups.html', separate, 3]] : []),
    ]) {
      await go(path, 'setup');
      await page.waitForSelector('#launch-continue:visible');
      if (path !== '/') {
        assert.equal(await page.inputValue('#launch-general0'), 'neural-v2');
        const ridge = path === '/matchups.html';
        assert.equal(await page.inputValue('#launch-general1'), ridge ? 'balanced-v1' : 'command-rules');
        assert.equal(await page.inputValue('#launch-map'), ridge ? 'v3_contested_ridge' : 'v3_district');
        assert.equal(await page.inputValue('#launch-mode'), 'authored');
        await page.tap('#launch-swap');
        assert.equal(await page.inputValue('#launch-general1'), 'neural-v2');
        await page.tap('#launch-swap');
        assert(await page.locator('#launch-config').evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
        if (note && (!matchups || ridge))
          await page.screenshot({ path: note + '-' + engine.name() + '.png' });
      }
      await page.tap('#launch-continue');
      await waitTick(tick);
      const restored = await save(slot, tick);
      assert.deepEqual(restored, complete);
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), mobile ? 'local' : 'Worker', JSON.stringify(complete), 'all resumed');
    await context.close();
  } finally {
    await browser.close();
  }
}
