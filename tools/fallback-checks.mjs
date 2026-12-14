import assert from 'node:assert/strict';

// For this isolated page only, prevent the Worker from initializing and serve
// invalid GLBs. A normal smoke run still fails on any real asset load error.
export async function checkFallbacks(browser, url) {
  const unsupported = await browser.newPage();
  await unsupported.addInitScript(() => {
    const old = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : old.call(this, kind, ...args);
    };
  });
  await unsupported.goto(url);
  assert.match(await unsupported.locator('.graphics-help').innerText(), /WebGL 2/);
  await unsupported.close();
  console.log('Verified no-WebGL explanation');
  const p = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  p.setDefaultTimeout(45000);
  const errors = [],
    warnings = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
  let workers = 0,
    art = 0;
  await p.route('**/playback.worker-*.js', (r) => {
    workers++;
    return r.fulfill({
      status: 200,
      contentType: 'text/javascript',
      body: "throw new Error('Testing startup recovery')",
    });
  });
  await p.route('**/*.glb', (r) => {
    art++;
    return r.fulfill({ status: 200, contentType: 'model/gltf-binary', body: 'unreadable model' });
  });
  await p.goto(url);
  await p.waitForFunction(() => document.querySelector('#perf-backend').textContent === 'Local');
  await p.locator('#toggle-left-btn').tap();
  await p.locator('#library summary').tap();
  await p.locator('#save-template').tap();
  assert.equal(await p.locator('#library-list option').count(), 1);
  await p.locator('#toggle-left-btn').tap();
  await p.locator('#step-btn').tap();
  await p.waitForFunction(() => document.querySelector('#rewind-slider').max === '1');
  assert.ok(Number((await p.textContent('#acc-rendered')).replaceAll(',', '')) > 0);
  assert.equal(await p.textContent('#perf-art'), '0');
  assert.ok(art > 0 && warnings.some((m) => m.includes('Using built-in geometry')));
  assert.equal(workers, 1);
  assert.deepEqual(errors, []);
  console.log('Verified touch editor, automatic local fallback and procedural fallback', { workers, art });
  await p.close();
}
