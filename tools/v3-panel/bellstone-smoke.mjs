// Use only an isolated local build. Never navigate to the owner's playtest.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const dir = process.argv[2];
if (!dir) throw Error('Pass the directory created by pnpm v3:bellstone --base http://127.0.0.1:4198/');
const html = await readFile(join(dir, 'Bellstone-Watch.html'));
const server = createServer((req, res) => {
  if (req.url !== '/') {
    res.writeHead(204);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' });
  res.end(html);
});
const app = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4198, strictPort: true },
});
const base = 'http://127.0.0.1:4198/';
async function run(engine) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const errors = [];
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    const p = await ctx.newPage();
    await p.goto('http://127.0.0.1:' + server.address().port + '/');
    for (const width of [320, 390, 820, 1140]) {
      await p.setViewportSize({ width, height: 844 });
      await p.locator('#results summary').click();
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Overflow at ' + width,
      );
      await p.locator('#results summary').click();
      if (process.env.BELLSTONE_CAPTURES)
        await p.screenshot({
          path: join(process.env.BELLSTONE_CAPTURES, engine.name() + width + '.png'),
          fullPage: true,
        });
    }
    await p.setViewportSize({ width: 390, height: 844 });
    const names = new Set();
    const rows = JSON.parse(await p.locator('#data').textContent());
    for (const ref of rows.cards) {
      assert.deepEqual(
        JSON.parse(await readFile(join(dir, 'scenarios', ref.s.id + '.battlelab.json'), 'utf-8')),
        ref.s,
      );
      assert.equal(ref.frames.at(-1).tick, ref.main.tick);
    }
    for (let i = 0; i < 5; i++) {
      await p.selectOption('#case', { index: i });
      for (const label of ['left', 'right']) {
        await p.locator('#' + label).tap();
        const name = (await p.getAttribute('#download', 'download')).split('.')[0];
        names.add(name);
        const card = rows.cards.find((c) => c.s.id === name);
        assert.equal(await p.getAttribute('#play', 'href'), card.href);
        assert.equal(
          await p.textContent('#launches'),
          card.main.squads.reduce((n, g) => n + g.launches, 0).toLocaleString('en-US'),
        );
        await p.locator('#forward').tap();
        assert.match(await p.textContent('#clock'), /^1 s$/);
        await p.locator('#back').tap();
        await p.locator('#zoom').tap();
        assert.equal(await p.getAttribute('#zoom', 'aria-pressed'), 'true');
        await p.locator('#zoom').tap();
      }
    }
    assert.equal(names.size, 9);
    await p.selectOption('#case', { index: 0 });
    for (const [i, squad] of rows.cards[0].main.squads.entries()) {
      await p.selectOption('#focus', String(i));
      await p.locator('#first').tap();
      assert.equal(await p.textContent('#tick'), 'Tick ' + squad.firstLaunchTick.toLocaleString('en-US'));
    }
    const before = Number(await p.inputValue('#scrub'));
    await p.locator('#animate').tap();
    await p.waitForFunction((t) => document.querySelector('#scrub').valueAsNumber > t, before);
    await p.locator('#animate').tap();
    assert.equal(await p.getAttribute('#animate', 'aria-pressed'), 'false');
    const href = await p.getAttribute('#play', 'href');
    assert.ok(href.startsWith(base + '#battle='), 'Generate the test deck with the local base');
    const dl = p.waitForEvent('download');
    await p.locator('#download').tap();
    const input = await (await dl).path();
    const setup = JSON.parse(await readFile(input, 'utf8'));
    assert.equal(setup.id, 'bellstone_square_1000');
    const open = ctx.waitForEvent('page');
    await p.locator('#play').tap();
    const game = await open;
    game.setDefaultTimeout(90000);
    await game.waitForSelector('#mission-open:not([hidden])');
    const tap = (selector) => game.locator(selector).tap();
    async function check(s) {
      await game.waitForFunction(
        (n) => Number(document.querySelector('#acc-total').textContent.replace(/\D/g, '')) === n,
        s.formations.reduce((n, f) => n + f.count, 0),
      );
      await game.waitForFunction(() =>
        document.querySelector('#perf-backend').textContent.includes('Worker'),
      );
      await tap('#mission-open');
      assert.equal(await game.textContent('#mission-title'), s.name);
      assert.match(await game.textContent('#m-build'), /Command trial/);
      await tap('[data-page="groups"]');
      await game.selectOption('#m-group', '0');
      assert.match(await game.textContent('#m-stats'), /Shots left240/);
    }
    await check(setup);
    await tap('#m-play');
    await tap('[data-speed="4"]');
    await game.waitForFunction(() => document.querySelector('#rewind-slider').valueAsNumber >= 24);
    await game.setInputFiles(
      '#import-file-input',
      join(dir, 'scenarios', 'bellstone_arrival_250.battlelab.json'),
    );
    await check(rows.cards.find((c) => c.s.id === 'bellstone_arrival_250').s);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      browser.version(),
      names.size,
      'launch choices, JSON download, town link, Worker playback and arrival import passed',
    );
  } finally {
    await browser.close();
  }
}
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  await run(chromium);
  if (process.argv.includes('--webkit')) await run(webkit);
} finally {
  server.close();
  await app.close();
}
