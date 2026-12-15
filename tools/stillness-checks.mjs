import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

// Probe actual WebGL view/projection matrices from the production bundle.
// Ignore offscreen impostor and shadow cameras. No app debug API is required.
export async function checkStillness(browser, url) {
  const page = await browser.newPage({ viewport: { width: 540, height: 440 } });
  page.setDefaultTimeout(45000);
  const errors = [],
    results = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
  });
  await page.addInitScript(() => {
    let frame = 0,
      sampled = -1;
    window.cameraTrace = [];
    const counter = () => {
      frame++;
      requestAnimationFrame(counter);
    };
    requestAnimationFrame(counter);
    for (const method of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const draw = WebGL2RenderingContext.prototype[method];
      WebGL2RenderingContext.prototype[method] = function (...args) {
        if (
          sampled !== frame &&
          this.canvas.parentElement?.id === 'viewport' &&
          !this.getParameter(this.FRAMEBUFFER_BINDING)
        ) {
          const program = this.getParameter(this.CURRENT_PROGRAM);
          const view = this.getUniformLocation(program, 'viewMatrix');
          const project = this.getUniformLocation(program, 'projectionMatrix');
          if (view && project) {
            const a = this.getUniform(program, view),
              b = this.getUniform(program, project);
            window.cameraTrace.push([...a, ...b]);
            if (window.cameraTrace.length > 150) window.cameraTrace.shift();
            sampled = frame;
          }
        }
        return draw.apply(this, args);
      };
    }
  });
  const sample = async (n) => {
    await page.evaluate(() => {
      window.cameraTrace.length = 0;
    });
    await page.waitForFunction((n) => window.cameraTrace.length >= n, n);
    const views = await page.evaluate(() => window.cameraTrace);
    assert.ok(views.every((m) => m.length === 32 && m.every(Number.isFinite)));
    return {
      frames: views.length,
      peak: Math.max(...views.flatMap((m) => m.map((v, i) => Math.abs(v - views[0][i])))),
      matrix: views[0],
    };
  };
  try {
    await mkdir('test-results', { recursive: true });
    await page.goto(url);
    await page.selectOption('#preset-select', 'era_encounter');
    await page.waitForFunction(() => document.querySelector('#perf-art').textContent === '192');
    await page.click('[data-speed="0.25"]');
    await page.click('#hide-hud');
    await page.mouse.move(5, 5);
    const matrices = new Set();
    for (const [i, mode] of ['free', 'ground', 'topdown', 'follow', 'orbit'].entries()) {
      await page.keyboard.press('Digit' + (i + 1));
      await page.waitForFunction((m) => document.querySelector('.cam-btn.active')?.dataset.cam === m, mode);
      // Wait for the new target and any pending GPU uploads.
      await sample(3);
      const a = await page.screenshot();
      const { frames, peak, matrix } = await sample(5);
      const b = await page.screenshot();
      assert.ok(a.equals(b), mode + ' moved while paused');
      assert.equal(peak, 0, mode + ' matrix drifted');
      matrices.add(JSON.stringify(matrix));
      console.log('Paused WebGL camera and frame stable', mode);
      results.push({ mode, playing: false, frames, peak, samePixels: true });
    }
    assert.equal(matrices.size, 5);
    // Underlying crowd changes while the untracked camera stays stationary.
    const orbitFrame = await page.screenshot();
    await page.keyboard.press('Digit1');
    await sample(3);
    assert.ok(orbitFrame.equals(await page.screenshot()), 'Unlocking the camera displaced the view');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Space');
    await page.waitForFunction(() => Number(document.querySelector('#rewind-slider').max) > 3);
    for (const [i, mode] of ['free', 'ground', 'topdown'].entries()) {
      await page.keyboard.press('Digit' + (i + 1));
      await sample(3);
      const a = await page.screenshot();
      const start = await page.inputValue('#rewind-slider');
      const { frames, peak } = await sample(6);
      await page.waitForFunction(
        (tick) => Number(document.querySelector('#rewind-slider').value) > Number(tick),
        start,
      );
      const b = await page.screenshot();
      assert.equal(peak, 0, mode + ' tracked a moving target while stationary');
      assert.ok(!a.equals(b), mode + ' failed to animate the active world');
      console.log('Live WebGL camera fixed with moving crowd', mode);
      results.push({ mode, playing: true, frames, peak, samePixels: false });
    }
    assert.deepEqual(errors, []);
    console.log('Measured camera stability', results);
    await writeFile('test-results/stillness.json', JSON.stringify(results, null, 2) + '\n');
  } finally {
    if (errors.length) console.error(errors);
    await page.close();
  }
}
