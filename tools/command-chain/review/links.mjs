/** Follow the links in the actual report against a local copy of the three
 * isolated players. Browser requests never go to a signed-in Site. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';

const [report, dist] = process.argv.slice(2);
assert(report && dist);
const origin = 'https://battlelab-v3-playtest.edvaisman.chatgpt.site';
const pages = new Map([['/command-report.html', readFileSync(report)]]);
const sha = (body) => createHash('sha256').update(body).digest('hex');
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  glb: 'model/gltf-binary',
  json: 'application/json',
  mp3: 'audio/mpeg',
  txt: 'text/plain',
};
for (const [name, revision] of [
  ['build.json', '84f9f22497c7950d02ec393ce419b176999c0247'],
  ['build-command.json', 'fdb4f565f0c68327f554f4721099273b5d65723a'],
  ['build-matchups.json', '60ecb839edcc24f542005ee74c772e30c014e003'],
]) {
  const man = JSON.parse(readFileSync(join(dist, name)));
  assert.equal(man.revision, revision);
  for (const [f, h] of Object.entries(man.sha256)) {
    assert(!f.includes('..') && !f.startsWith('/'));
    const body = readFileSync(join(dist, f));
    assert.equal(sha(body), h, f);
    const path = '/' + f;
    if (pages.has(path)) assert.equal(sha(pages.get(path)), h);
    pages.set(path, body);
  }
}
for (const f of ['ridge-orders.html', 'profiles.html']) pages.set('/' + f, readFileSync(join(dist, f)));
console.log('Verified three player manifests. Report SHA-256', sha(pages.get('/command-report.html')));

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
    const ctx = await browser.newContext({
      hasTouch: true,
      isMobile: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      serviceWorkers: 'block',
    });
    const errors = [];
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    await ctx.route('**/*', async (r) => {
      const url = new URL(r.request().url());
      if (url.protocol === 'blob:' || url.protocol === 'data:') return r.continue();
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      if (url.origin !== origin || !pages.has(path)) {
        errors.push('unexpected ' + url.pathname);
        return r.abort();
      }
      return r.fulfill({ body: pages.get(path), contentType: types[path.split('.').at(-1)] });
    });
    const main = await ctx.newPage();
    await main.goto(origin + '/command-report.html');
    await main.waitForSelector('.trails a');
    for (const [sel, path] of [
      ['header .external', '/command.html'],
      ['.trails a[href*="matchups.html"]', '/matchups.html'],
      ['.trails a[href*="mission=v3_contested_ridge"]', '/'],
      ['.trails a[href*="ridge-orders.html"]', '/ridge-orders.html'],
    ]) {
      const popup = ctx.waitForEvent('page', { timeout: 30000 });
      const link = main.locator(sel);
      const href = await link.getAttribute('href');
      if (mobile) await link.tap();
      else await link.click();
      const p = await popup;
      p.setDefaultTimeout(60000);
      await p.waitForURL(href);
      assert.equal(new URL(p.url()).pathname, path);
      if (path === '/') {
        await p.waitForSelector('#live-map-dialog[open]');
        await p.waitForFunction(() => document.querySelector('#live-map-groups')?.options.length === 20);
        assert.equal(await p.inputValue('#live-map-groups'), '14');
        assert.match(await p.textContent('#live-map-sides'), /Disciplined.*Daring/);
        await p.tap('#live-map-play');
        await p.waitForFunction(() => document.querySelector('#rewind-slider')?.valueAsNumber >= 30);
        await p.tap('#live-map-play');
        assert.match(await p.textContent('#live-map-orders'), /Center · Cover/);
      } else if (path === '/ridge-orders.html') {
        assert.match(await p.title(), /Should the spears move/);
        await p.waitForSelector('#gamesBody a');
        assert.equal(await p.locator('#gamesBody a').count(), 10);
      } else {
        await p.waitForSelector('#launch-map');
        const trained = path === '/matchups.html';
        assert.equal(await p.inputValue('#launch-map'), trained ? 'v3_contested_ridge' : 'v3_district');
        assert.equal(await p.inputValue('#launch-general0'), 'neural-v2');
        assert.equal(await p.inputValue('#launch-general1'), trained ? 'balanced-v1' : 'command-rules');
        assert(await p.locator('#launch-go').isEnabled());
      }
      console.log(engine.name(), path, 'opened');
      await p.close();
      assert.deepEqual(errors, []);
    }
    await main.locator('footer a[href*="profiles.html#league"]').click();
    await main.waitForURL(origin + '/profiles.html#league');
    await main.waitForSelector('#league');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'league opened');
    await ctx.close();
  } finally {
    await browser.close();
  }
}
