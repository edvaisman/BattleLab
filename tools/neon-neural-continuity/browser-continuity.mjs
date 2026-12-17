// Production V3 build. Uses public UI controls and actual IndexedDB checkpoints
// (battlelab-recovery) with zero production hooks. Compares Worker and local
// playback across desktop and phone viewports on Salt Plain and Market District,
// covering command lock, hand-back, rewind, recovery and portable replay.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';

const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4289, strictPort: true },
});
const url = 'http://127.0.0.1:4289/';

const press = (page, selector, touch) =>
  touch ? page.locator(selector).tap() : page.locator(selector).click();
const at = (page, tick) =>
  page.waitForFunction((t) => document.querySelector('#rewind-slider')?.valueAsNumber === t, tick);
const step = async (page, tick, touch) => {
  await press(page, '#step-btn', touch);
  await at(page, tick);
};

async function checkpoint(page, tick, after = 0) {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const saved = await page.evaluateHandle(
    async ({ tick, after }) => {
      const get = () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('battlelab-recovery', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const query = db.transaction('sessions').objectStore('sessions').getAll();
            query.onerror = () => reject(query.error);
            query.onsuccess = () => {
              db.close();
              resolve(query.result.find((e) => e.written > after && e.snapshot.tick === tick));
            };
          };
        });
      const until = performance.now() + 30000;
      do {
        const data = await get();
        if (data) return data;
        await new Promise(requestAnimationFrame);
      } while (performance.now() < until);
      throw Error('Checkpoint was not written at tick ' + tick);
    },
    { tick, after },
  );
  const raw = await saved.evaluate((entry) =>
    JSON.stringify(entry, (_, v) => {
      if (v === undefined) return { $undefined: true };
      if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)))
        return { $number: Object.is(v, -0) ? '-0' : String(v) };
      if (!ArrayBuffer.isView(v)) return v;
      const data = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      let s = '';
      for (let k = 0; k < data.length; k += 16384) s += String.fromCharCode(...data.subarray(k, k + 16384));
      return { $typed: v.constructor.name, bytes: btoa(s) };
    }),
  );
  await saved.dispose();
  const views = {
    Float64Array,
    Float32Array,
    Uint32Array,
    Uint16Array,
    Uint8Array,
    Int32Array,
    Int16Array,
    Int8Array,
    Uint8ClampedArray,
  };
  function decode(v) {
    if (!v || typeof v !== 'object') return v;
    if (v.$undefined) return undefined;
    if (v.$number) return Number(v.$number);
    if (v.$typed) {
      assert.ok(Object.hasOwn(views, v.$typed));
      return new views[v.$typed](Uint8Array.from(Buffer.from(v.bytes, 'base64')).buffer);
    }
    for (const k of Object.keys(v)) v[k] = decode(v[k]);
    return v;
  }
  const { written, scenario, snapshot, ui, fingerprint, format } = decode(JSON.parse(raw));
  assert.equal(digestState({ written, scenario, snapshot, ui, format }), fingerprint, 'checkpoint integrity');
  return { written, scenario, ui, snapshot, digest: digestState(snapshot) };
}

function equalState(a, b, where) {
  if (a.digest === b.digest) return;
  const keys = Object.keys(a.snapshot).filter(
    (k) => digestState(a.snapshot[k]) !== digestState(b.snapshot[k]),
  );
  assert.fail(
    where + ' tick ' + a.snapshot.tick + ' ' + a.digest + ' vs ' + b.digest + ' changed ' + keys.join(', '),
  );
}

const VIEWPORTS = [
  { label: 'desktop', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false },
  { label: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
];

async function exercise(browser, vp, local, fixture) {
  const touch = vp.hasTouch;
  const name = `${browser.browserType().name()} ${vp.label} ${local ? 'local' : 'Worker'} ${fixture}`;
  const p = await browser.newPage({
    viewport: vp.viewport,
    hasTouch: vp.hasTouch,
    isMobile: vp.isMobile,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(45000);

  const checkBackend = async () => {
    await p.waitForFunction(
      (v) => document.querySelector('#perf-backend')?.textContent === v,
      local ? 'Local' : 'Worker',
    );
    if (browser.browserType().name() === 'chromium') {
      assert.equal(
        p.workers().filter((w) => w.url().includes('playback.worker')).length,
        local ? 0 : 1,
        'active playback workers',
      );
    }
  };

  try {
    const query = `?mission=${fixture}&engine=command&generals=neural-v1.fair&contest=points&layout=spaced${local ? '&local' : ''}`;
    await p.goto(url + query);
    await p.waitForSelector('#mission-open:visible');
    await checkBackend();

    // Advance past initial neural decision (tick 20)
    for (let t = 1; t <= 20; t++) await step(p, t, touch);
    const afterFirstChoice = await checkpoint(p, 20);
    const [s0, s1] = afterFirstChoice.snapshot.mission.generalDecision.sides;
    assert.equal(s0.mode, 'neural-v1');
    assert.equal(s0.neuralFallback, false);
    assert.equal(s0.neuralMemory.length, 16);
    assert.equal(s1.mode, 'fair');

    // Command lock on group 1 ('hold')
    await press(p, '#mission-open', touch);
    await press(p, '[data-page=groups]', touch);
    await p.selectOption('#m-group', '1');
    await press(p, '[data-order=hold]', touch);
    await p.waitForFunction(() => document.querySelector('#m-lock')?.textContent?.includes('hold'));
    await press(p, '#mission-close', touch);
    await step(p, 21, touch);
    const locked = await checkpoint(p, 21, afterFirstChoice.written);
    assert.equal(locked.snapshot.mission.groups[1].lock, 'hold');

    // Hand-back ('release')
    await press(p, '#mission-open', touch);
    await press(p, '[data-page=groups]', touch);
    await p.selectOption('#m-group', '1');
    await press(p, '[data-order=release]', touch);
    await press(p, '#mission-close', touch);
    await step(p, 22, touch);
    const handedBack = await checkpoint(p, 22, locked.written);
    assert.equal(handedBack.snapshot.mission.groups[1].lock, null);

    // Rewind to tick 20 and back to tick 22
    const seek = async (tick) => {
      await p.locator('#rewind-slider').evaluate((s, t) => {
        s.value = String(t);
        s.dispatchEvent(new Event('input', { bubbles: true }));
      }, tick);
      await at(p, tick);
    };
    await seek(20);
    await seek(22);
    const rewound = await checkpoint(p, 22, handedBack.written);
    equalState(handedBack, rewound, name + ' rewind');

    // Portable replay from exported JSON
    await press(p, '#mission-open', touch);
    await press(p, '[data-page=replay]', touch);
    await press(p, '#m-export', touch);
    const portable = JSON.parse(await p.inputValue('#m-payload'));
    assert.deepEqual(portable, handedBack.scenario);
    await press(p, '#m-paste', touch);
    await p.fill('#m-entry', JSON.stringify(portable));
    await press(p, '#m-check-text', touch);
    await press(p, '#m-load-text', touch);
    await at(p, 0);
    await press(p, '#mission-close', touch);
    for (let t = 1; t <= 22; t++) await step(p, t, touch);
    const replayed = await checkpoint(p, 22, rewound.written);
    equalState(handedBack, replayed, name + ' portable replay');

    // Recovery via ?setup -> #launch-continue and step forward
    await p.goto(url + '?setup' + (local ? '&local' : ''));
    await press(p, '#launch-continue', touch);
    await at(p, 22);
    await step(p, 23, touch);
    const recovered = await checkpoint(p, 23);
    assert.deepEqual(recovered.scenario.mission.orders, portable.mission.orders);
    await checkBackend();

    // Cross-check against Node BattleSimulation
    const sim = new BattleSimulation(structuredClone(portable), true);
    for (let t = 1; t <= 23; t++) sim.step();
    const nodeDigest = digestState(sim.captureSnapshot());
    assert.deepEqual(errors, []);
    console.log(name, 'seed', portable.seed, 'tick 23', recovered.digest, 'matches Node:', recovered.digest === nodeDigest);
    return [afterFirstChoice, locked, handedBack, recovered];
  } finally {
    await p.close();
  }
}

try {
  const engines = process.argv.includes('--webkit') ? [chromium, webkit] : [chromium];
  const fixtures = process.argv.includes('--salt-only')
    ? ['neon_salt_plain_standard']
    : ['neon_salt_plain_standard', 'district'];
  const viewports = process.argv.includes('--phone-only')
    ? [VIEWPORTS[1]]
    : process.argv.includes('--desktop-only')
      ? [VIEWPORTS[0]]
      : VIEWPORTS;

  for (const engine of engines) {
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : {
            executablePath: process.env.CHROMIUM_PATH,
            args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
          },
    );
    try {
      for (const vp of viewports) {
        for (const fixture of fixtures) {
          const worker = await exercise(browser, vp, false, fixture);
          const local = await exercise(browser, vp, true, fixture);
          for (const [i, state] of worker.entries()) {
            equalState(state, local[i], `${vp.label} ${fixture} Worker vs local`);
            assert.deepEqual(state.scenario, local[i].scenario);
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
