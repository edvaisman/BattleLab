// Production build with the ordinary simulation worker and WebGL2 renderer.
import { strict as assert } from 'node:assert';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const port = 4211;
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port, strictPort: true },
});
const url = 'http://127.0.0.1:' + port + '/';

async function run(engine) {
  const browser = await engine.launch(
    engine === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : {
          executablePath: process.env.CHROMIUM_PATH,
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
  );
  const errors = [];
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const tap = (sel) => p.locator(sel).tap();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const capture = async (label) => {
    if (process.env.V3_CAPTURES)
      await p.screenshot({ path: process.env.V3_CAPTURES + '/' + engine.name() + '-' + label + '.png' });
  };
  const fit = async () => {
    const layout = await p.locator('#battle-launcher').evaluate((d) => ({
      overflow: d.scrollWidth - d.clientWidth,
      right: d.getBoundingClientRect().right - window.innerWidth,
      clip: [...d.querySelectorAll('button,input,select')]
        .filter((b) => b.offsetWidth && b.getBoundingClientRect().right > innerWidth + 1)
        .map((b) => b.id),
      h: d.scrollHeight - d.clientHeight,
    }));
    assert.ok(layout.overflow <= 2 && layout.right <= 1 && !layout.clip.length, JSON.stringify(layout));
    return layout;
  };
  const launch = async () => {
    await p.goto(url);
    await p.waitForSelector('#battle-launcher[open]');
    assert.equal(await p.inputValue('#launch-mode'), 'deathmatch');
  };
  try {
    await launch();
    for (const [width, height] of [
      [320, 600],
      [844, 390],
      [1280, 800],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForFunction(() => document.querySelector('#launch-map-view').width > 0);
      const shape = await fit();
      console.log(engine.name(), 'setup', width, height, shape);
      assert.ok(shape.h <= 2);
      await capture('setup-' + width);
    }
    assert.ok((await p.locator('#preset-select option').count()) <= 7);
    await tap('#launch-go');
    await p.waitForFunction(() => document.querySelector('#mission-open').innerText.includes('active'));
    await p.waitForFunction(() => document.querySelector('#perf-backend').textContent.includes('Worker'));
    await tap('#mission-open');
    assert.equal(await p.textContent('#m-kind'), 'Last side standing');
    assert.equal(await p.textContent('#m-measure'), 'Active');
    assert.equal(await p.inputValue('#m-cast'), 'bellstone');
    assert.doesNotMatch(await p.innerText('#mission-overview'), /inside|[Cc]ircle|[Rr]ings mark|[Ll]eft at/i);
    await p.check('#m-cover');
    assert.match(await p.textContent('#m-cover-key'), /24 solid blocks/);
    assert.match(await p.getAttribute('#m-open-field', 'href'), /#battle=/);
    await tap('[data-page=groups]');
    assert.equal(await p.locator('#m-chips button').count(), 4);
    await tap('#m-chips button:nth-child(2)');
    assert.match(await p.textContent('#m-cover-result'), /Birch/);
    assert.doesNotMatch(await p.innerText('#mission-groups'), /On objective|Contest the circle/);
    await tap('#m-follow-group');
    await p.waitForSelector('#squad-dock:not([hidden])');
    assert.match(await p.textContent('#squad-name'), /Birch/);
    assert.equal(await p.locator('.cam-btn.active').getAttribute('data-cam'), 'follow');
    await p.keyboard.press('w');
    assert.equal(await p.locator('.cam-btn.active').getAttribute('data-cam'), 'free');
    assert.match(await p.textContent('#squad-name'), /Birch/);
    await tap('#squad-follow');
    await tap('#play-pause-btn');
    await p.waitForTimeout(650);
    await capture('follow');
    // Synthetic pointer events also exercise failed pointer capture. A
    // two-finger adjustment keeps the tracked target. A one-finger pan releases it.
    const touch = (id, type, x, y) =>
      p.locator('#viewport canvas').dispatchEvent(type, {
        pointerType: 'touch',
        pointerId: id,
        isPrimary: id === 6,
        clientX: x,
        clientY: y,
        bubbles: true,
      });
    await touch(6, 'pointerdown', 150, 390);
    await touch(7, 'pointerdown', 230, 390);
    await touch(7, 'pointermove', 250, 415);
    await touch(7, 'pointercancel', 250, 415);
    assert.equal(await p.locator('.cam-btn.active').getAttribute('data-cam'), 'follow');
    await touch(6, 'pointermove', 195, 408);
    await touch(6, 'pointerup', 195, 408);
    assert.equal(await p.locator('.cam-btn.active').getAttribute('data-cam'), 'free');
    assert.match(await p.textContent('#squad-name'), /Birch/);
    await tap('#squad-close');
    assert.ok(await p.locator('#squad-dock').isHidden());
    await tap('#mission-open');
    await tap('[data-page=settings]');
    assert.ok(await p.locator('#m-radius').isHidden());
    assert.ok(await p.locator('#m-limit').isHidden());
    assert.equal(await p.locator('.m-scroll > section:visible').count(), 1);
    assert.ok(await p.locator('#mission-settings').isVisible());
    // Setup is intentionally locked once a battle starts.
    assert.ok(await p.isDisabled('#m-goal'));
    await tap('#mission-close');
    await tap('#reset-btn');
    await tap('#mission-open');
    await tap('[data-page=settings]');
    await p.selectOption('#m-goal', 'hold');
    assert.equal(await p.inputValue('#m-limit'), '360');
    assert.equal(await p.inputValue('#m-sustain'), '20');
    await p.selectOption('#m-goal', 'withdraw');
    assert.ok(await p.locator('#m-radius').isHidden());
    await tap('#m-new');
    await p.selectOption('#launch-mode', 'authored');
    await p.selectOption('#launch-side0', 'host');
    assert.match(await p.textContent('#launch-count'), /1,000 vs 40/);
    await tap('#launch-go');
    await p.waitForFunction(() => document.querySelector('#mission-open').innerText.includes('wards'));
    assert.equal(await p.isChecked('#m-cover'), false);
    await tap('#mission-open');
    assert.equal(await p.textContent('#m-kind'), 'Defend the town');
    for (const side of [0, 1]) assert.equal(await p.inputValue('#m-gen-' + side), 'fair');
    await tap('#mission-close');
    await p.selectOption('#preset-select', 'new');
    await p.selectOption('#launch-map', 'neon_salt_plain_standard');
    assert.equal(await p.inputValue('#launch-mode'), 'deathmatch');
    await p.selectOption('#launch-side0', 'han');
    await p.selectOption('#launch-side1', 'riders');
    assert.match(await p.textContent('#launch-count'), /40 vs 100/);
    await tap('#launch-custom');
    await p.waitForSelector('#left-drawer:not(.collapsed)');
    assert.equal(await p.inputValue('#army0-faction-select'), 'han_dynasty');
    assert.equal(await p.inputValue('#army1-faction-select'), 'steppe_nomads');
    await tap('#toggle-left-btn');
    await p.selectOption('#preset-select', 'more');
    await fit();
    await p.fill('#launch-search', 'Lantern Train');
    assert.equal(await p.locator('#launch-list button').count(), 2);
    await p.waitForFunction(
      () =>
        document.querySelectorAll('#launch-list img').length === 2 &&
        [...document.querySelectorAll('#launch-list img')].every((i) => i.complete && i.naturalWidth > 0),
    );
    await capture('archive');
    await tap('[data-game=neon_d3_lantern_train_standard]');
    await tap('#mission-open');
    assert.equal(await p.textContent('#m-kind'), 'Escort the cart');
    const pair = new URL(await p.getAttribute('#m-pair', 'href'));
    assert.equal(pair.searchParams.get('mission'), 'neon_d3_lantern_train_hard');
    assert.equal(pair.searchParams.get('generals'), 'fair.fair');
    for (const side of [0, 1]) assert.equal(await p.inputValue('#m-gen-' + side), 'fair');
    await tap('#mission-close');
    await p.selectOption('#preset-select', 'v3_district');
    await p.waitForFunction(() => document.querySelector('#m-gen-0').value === 'fair');
    assert.equal(await p.inputValue('#m-gen-1'), 'fair');
    await tap('#mission-open');
    assert.equal(await p.textContent('#m-measure'), 'Goal 480 pts');
    assert.match(await p.textContent('#m-lead'), /squares.*per second/);
    await tap('[data-page=settings]');
    assert.equal(await p.inputValue('#m-scoring'), 'cumulative');
    assert.equal(await p.inputValue('#m-sustain'), '480');
    await p.selectOption('#m-scoring', 'continuous');
    assert.equal(await p.inputValue('#m-sustain'), '20');
    await p.selectOption('#m-scoring', 'cumulative');
    assert.equal(await p.inputValue('#m-sustain'), '480');
    await p.selectOption('#m-goal', 'hold');
    assert.ok(await p.locator('#m-scoring').isHidden());
    assert.equal(await p.inputValue('#m-sustain'), '20');
    await p.selectOption('#m-goal', 'control');
    assert.equal(await p.inputValue('#m-sustain'), '120');
    await p.selectOption('#m-goal', 'plazas');
    await p.fill('#m-sustain', '320');
    await tap('#m-apply');
    await p.waitForFunction(() => document.querySelector('#m-measure').textContent === 'Goal 320 pts');
    await p.goto(url + '?mission=district&engine=command&generals=fair.fair');
    await tap('#mission-open');
    assert.equal(await p.inputValue('#m-scoring'), 'continuous');
    assert.equal(await p.inputValue('#m-sustain'), '20');
    await p.goto(url + '?mission=neon_b3_road_porters');
    await p.waitForSelector('#mission-open');
    assert.ok(await p.locator('#battle-launcher').isHidden());
    assert.equal(await p.inputValue('#preset-select'), 'neon_b3_road_porters');
    for (const side of [0, 1]) assert.equal(await p.inputValue('#m-gen-' + side), 'legacy');
    await tap('#mission-open');
    assert.equal(await p.inputValue('#m-cast'), 'wear_porter');
    await p.selectOption('#m-outfit-side', '1');
    await p.selectOption('#m-cast', 'wear_heian');
    await p.selectOption('#m-outfit-side', '-1');
    assert.equal(await p.inputValue('#m-outfit-side'), '-1');
    await p.selectOption('#m-cast', 'stock');
    assert.ok(await p.locator('#m-outfit-field').isHidden());
    await p.goto(url + '?mission=neon_b2_sahel_caravan');
    await tap('#mission-open');
    assert.equal(await p.inputValue('#m-cast'), 'wear_sahel');
    assert.equal(await p.locator('#m-cast option[value="wear_heian"]').count(), 0);
    await p.selectOption('#m-cast', 'wear_roman');
    await tap('#mission-close');
    await p.waitForTimeout(700);
    await capture('costume');
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      'new games, archive, custom sides, optional scenarios and direct links passed',
    );
  } catch (e) {
    console.error(errors, (await p.locator('body').innerText()).slice(0, 460));
    await capture('failure');
    throw e;
  } finally {
    await browser.close();
  }
}
try {
  await run(chromium);
  if (process.argv.includes('--webkit')) await run(webkit);
} finally {
  await server.close();
}
