// Force repeated GPU context loss on a real production scene. A resource that
// belonged to an earlier context generation is invalid even on the same canvas.
import { webkit, chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/BattleLab/',
  preview: { host: '127.0.0.1', port: 4194, strictPort: true },
});
const name = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const b = await (name === 'webkit'
  ? webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    }));
try {
  const p = await b.newPage({ viewport: { width: 420, height: 720 }, hasTouch: true, isMobile: true });
  const failures = [];
  p.on('console', (m) => {
    if (m.type() === 'error') {
      failures.push(m.text());
      if (failures.length <= 7) console.log(m.text().slice(0, 600));
    }
  });
  p.on('pageerror', (e) => failures.push(e.message));
  await p.addInitScript(() => {
    const seen = new WeakMap(),
      epochs = new WeakMap(),
      api = WebGL2RenderingContext.prototype;
    document.addEventListener(
      'webglcontextrestored',
      (e) => epochs.set(e.target, (epochs.get(e.target) || 0) + 1),
      true,
    );
    for (const key of [
      'Texture',
      'Buffer',
      'Framebuffer',
      'Renderbuffer',
      'VertexArray',
      'Shader',
      'Program',
    ]) {
      const create = api['create' + key],
        dispose = api['delete' + key];
      api['create' + key] = function (...args) {
        const object = create.apply(this, args);
        if (object) seen.set(object, epochs.get(this.canvas) || 0);
        return object;
      };
      api['delete' + key] = function (object) {
        if (object && seen.has(object) && seen.get(object) !== (epochs.get(this.canvas) || 0))
          console.error('Stale ' + key + ' ' + new Error().stack);
        return dispose.call(this, object);
      };
    }
  });
  await p.goto('http://127.0.0.1:4194/BattleLab/?mission=court');
  const wait = async (fn, arg) => p.waitForFunction(fn, arg, { timeout: 60000 });
  await wait(
    () =>
      Number(document.querySelector('#perf-art').dataset.mounted) > 0 &&
      document.querySelector('#perf-art').dataset.fortress === 'true',
  );
  const tick = () => p.locator('#rewind-slider').evaluate((s) => s.valueAsNumber);
  const step = async () => {
    const t = await tick();
    await p.locator('#step-btn').tap();
    await wait((t) => document.querySelector('#rewind-slider').valueAsNumber > t, t);
  };
  for (let i = 0; i < 3; i++) {
    await p.locator(i === 1 ? '[data-cam=free]' : '[data-cam=topdown]').tap();
    await step();
    const loss = await p.evaluate(
      () =>
        new Promise((resolve) => {
          const gl = document.querySelector('#viewport canvas').getContext('webgl2');
          const ext = gl.getExtension('WEBGL_lose_context');
          if (!ext) return resolve(false);
          gl.canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 200), {
            once: true,
          });
          gl.canvas.addEventListener('webglcontextrestored', () => resolve(true), { once: true });
          ext.loseContext();
        }),
    );
    assert.ok(loss);
    await wait(() => document.querySelector('#viewport').dataset.graphics === 'restored');
    await step();
    await p.selectOption('#preset-select', 'more');
    await p.locator('[data-game="' + (i === 1 ? 'siege_10k' : 'v3_court') + '"]').click();
    await wait(
      (n) => Number(document.querySelector('#acc-total').textContent.replace(/\D/g, '')) === n,
      i === 1 ? 10000 : 48,
    );
    await step();
    console.log(name, 'cycle', i + 1, 'errors', failures.length);
  }
  assert.deepEqual(failures.slice(0, 3), []);
} finally {
  await b.close();
  await server.close();
}
