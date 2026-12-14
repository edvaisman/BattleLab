import assert from 'node:assert/strict';
import { preview } from 'vite';
import { writeFile } from 'node:fs/promises';

// Decode the actual browser screenshot, independent of WebGL's discarded back
// buffer. Exclude the page chrome, edges of the map and the restore-HUD button.
async function contrast(page, path) {
  const image = await page.screenshot({ path });
  return page.evaluate(async (bytes) => {
    const frame = await createImageBitmap(new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))]));
    const canvas = document.createElement('canvas');
    const w = (canvas.width = Math.floor(frame.width * 0.36)),
      h = (canvas.height = Math.floor(frame.height * 0.6));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(frame, -Math.floor((frame.width - w) / 2), -Math.floor((frame.height - h) / 2));
    frame.close();
    const pixels = ctx.getImageData(0, 0, w, h).data;
    let sum = 0,
      squares = 0,
      chroma = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2];
      const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
      sum += y;
      squares += y * y;
      chroma += Math.max(r, g, b) - Math.min(r, g, b);
    }
    const count = w * h;
    return { rms: Math.sqrt(squares / count - (sum / count) ** 2), chroma: chroma / count };
  }, image.toString('base64'));
}

export async function checkPresentation(browser, url) {
  const capture = async (url, label) => {
    const p = await browser.newPage({ viewport: { width: 960, height: 640 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    try {
      await p.goto(url);
      await p.waitForFunction(() => Number(document.querySelector('#perf-art').textContent) > 0);
      await p.locator('[data-cam=topdown]').click();
      await p.locator('#hide-hud').click();
      const screen = async (zoom) => {
        // Let the real animation loop finish any zoom easing before sampling.
        await p.waitForTimeout(1200);
        return contrast(p, 'test-results/' + label + '-' + zoom + '.png');
      };
      const start = await screen('overview');
      await p.evaluate(() => {
        const c = document.querySelector('#viewport canvas');
        for (let i = 0; i < 6; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 130 }));
      });
      const far = await screen('far');
      const held = await screen('held');
      // Flat dry terrain, no wind-blown flags and a paused world.
      assert.ok(Math.abs(held.rms - far.rms) < 0.1, 'Paused overhead scene drifted');
      assert.ok(far.rms > 1 && far.chroma > 1, 'Overview has no detail');
      assert.deepEqual(errors, []);
      return { start, far };
    } finally {
      await p.close();
    }
  };
  const metrics = { current: await capture(url, 'overview') };
  if (process.env.BATTLELAB_BASELINE) {
    const reference = await preview({
      configFile: false,
      root: 'apps/web',
      build: { outDir: process.env.BATTLELAB_BASELINE },
      base: '/BattleLab/',
      preview: { port: 4176, host: '127.0.0.1', strictPort: true },
    });
    try {
      metrics.v20 = await capture('http://127.0.0.1:4176/BattleLab/', 'reference');
    } finally {
      await reference.close();
    }
    for (const level of ['start', 'far']) {
      assert.ok(metrics.current[level].rms > metrics.v20[level].rms * 1.04, JSON.stringify(metrics));
      assert.ok(metrics.current[level].chroma > metrics.v20[level].chroma, JSON.stringify(metrics));
    }
  }
  console.log('Overhead contrast and color spread', metrics);
  await writeFile('test-results/contrast.json', JSON.stringify(metrics, null, 2) + '\n');
}
