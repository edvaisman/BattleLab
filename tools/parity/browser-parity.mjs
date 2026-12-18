// Production V3 build. Observe the public UI, exported replay and normal
// IndexedDB checkpoint. No simulation hook is installed in the application.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { loadGame } from '../../apps/web/src/battleSetup.ts';
import { execution } from '../../apps/web/src/command/commandTree.ts';
import { BattleSimulation, digestState, controlPoints } from '@battlelab/simulation-core';

// Replay the same gestures against the bytes in a download. A missing
// asset must fail here, even when a previous static build is available.
const portable = process.env.BATTLELAB_PORTABLE && readFileSync(process.env.BATTLELAB_PORTABLE);
if (portable) console.log('Portable SHA-256', createHash('sha256').update(portable).digest('hex'));
const server = await preview({
  plugins: portable
    ? [
        {
          name: 'portable-only',
          configurePreviewServer(vite) {
            vite.middlewares.use((req, res) => {
              if (req.url.split('?')[0] !== '/') {
                res.writeHead(404).end();
                return;
              }
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(portable);
            });
          },
        },
      ]
    : [],
  configFile: false,
  root: 'apps/web',
  base: '/',
  preview: { host: '127.0.0.1', port: 4288, strictPort: true },
});
const url = 'http://127.0.0.1:4288/';
const tap = (page, selector) => page.locator(selector).tap();
const at = (page, tick) =>
  page.waitForFunction((t) => document.querySelector('#rewind-slider').valueAsNumber === t, tick);
const step = async (page, tick) => {
  await tap(page, '#step-btn');
  await at(page, tick);
};
// Keep real taps for the first steps and for recovery. Advance to a later
// review with the public Step button without waiting for every frame.
async function through(page, from, to) {
  if (to <= 3) {
    for (let i = from + 1; i <= to; i++) await step(page, i);
    return;
  }
  await at(page, from);
  await page.locator('#step-btn').evaluate((button, n) => {
    for (let i = 0; i < n; i++) button.click();
  }, to - from);
  await at(page, to);
}

async function checkpoint(page, tick, after = 0) {
  // A seek and a portable replay can reach exactly the same tick while
  // inspecting different groups. A pause can also write another entry after
  // our last read. Wait for the save requested here, not an older same-tick one.
  const requested = await page.evaluate(() => {
    const start = Date.now();
    window.dispatchEvent(new Event('pagehide'));
    return start;
  });
  // The write request and the rendered frame arrive independently.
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
    { tick, after: Math.max(after, requested - 1) },
  );
  // Transport typed views with their exact bytes, including signed zero.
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

// Start in the launcher with no controller parameters. Exercise both actual
// selectors, including a neural opponent and two independent neural players.
async function configure(browser, local) {
  const p = await browser.newPage({
    viewport: local ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: local,
    isMobile: local,
  });
  const errors = [];
  p.setDefaultTimeout(180000);
  p.on('pageerror', (e) => errors.push(e.message));
  const press = (s) => (local ? tap(p, s) : p.locator(s).click());
  try {
    await p.goto(url + '?setup' + (local ? '&local' : ''));
    const trial = process.argv.includes('--trial');
    assert.equal(await p.isVisible('#launch-command-trial'), trial);
    if (trial) {
      assert.equal(await p.inputValue('#launch-map'), 'v3_district');
      assert.equal(await p.inputValue('#launch-mode'), 'authored');
      assert.equal(await p.inputValue('#launch-general0'), 'neural-v2');
      assert.equal(await p.inputValue('#launch-general1'), 'command-rules');
      await press('#launch-swap');
      assert.equal(await p.inputValue('#launch-general1'), 'neural-v2');
      await press('#launch-swap');
      for (const side of [0, 1]) await p.selectOption('#launch-general' + side, 'fair');
      assert(await p.locator('#launch-config').evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
    }
    await p.selectOption('#launch-map', 'v3_district');
    await p.selectOption('#launch-mode', 'authored');
    await press('#launch-custom');
    await p.waitForSelector('#left-drawer:not(.collapsed)');
    await press('#toggle-left-btn');
    await press('#mission-open');
    await press('[data-page=settings]');
    const modes = chain
      ? [local ? 'neural-v1' : commanderMode, commanderMode]
      : [local ? 'full-board' : 'neural-v1', 'neural-v1'];
    for (const side of [0, 1]) {
      const selector = '#m-gen-' + side;
      assert.equal(await p.inputValue(selector), 'fair');
      await p.selectOption(selector, modes[side]);
    }
    await press('#m-apply');
    await p.waitForSelector('[data-page=overview][aria-pressed=true]');
    await press('[data-page=replay]');
    await press('#m-export');
    const portable = JSON.parse(await p.inputValue('#m-payload'));
    assert.deepEqual(portable.mission.generals, modes);
    assert.equal(portable.mission.kind, 'plazas');
    assert.equal(portable.mission.scoring, 'cumulative');
    await press('#mission-close');
    await p.waitForFunction(
      (mode) => document.querySelector('#perf-backend').textContent === mode,
      local ? 'Local' : 'Worker',
    );
    await through(p, 0, 20);
    const next = await checkpoint(p, 20);
    assert.deepEqual(next.scenario, portable);
    const sim = new BattleSimulation(structuredClone(portable), true);
    while (sim.tick < 20) sim.step();
    assert.equal(next.digest, digestState(sim.captureSnapshot()));
    const sides = next.snapshot.mission.generalDecision.sides;
    for (const [side, d] of sides.entries()) {
      assert.equal(d.mode, modes[side]);
      if (d.mode === 'full-board') {
        assert.equal(d.vision, 'full-board');
        assert.equal(d.neuralMemory, undefined);
      } else if (d.mode === 'neural-v2' || d.mode === 'command-rules') {
        assert.equal(d.vision, 'fair-reports');
        assert(d.chain && !d.neuralFallback);
        assert.equal(d.chain.commanders.length, 4);
        assert.equal(d.chain.memory?.length, d.mode === 'neural-v2' ? 40 : undefined);
        for (const post of d.chain.commanders)
          assert.equal(post.memory?.length, d.mode === 'neural-v2' && post.choices > 1 ? 24 : undefined);
        assert(d.recipients.every((r) => r.accepted));
        assert.equal(d.chain.changes, d.recipients.length);
      } else {
        assert.equal(d.vision, 'fair-reports');
        assert.equal(d.neuralFallback, false);
        assert.equal(d.neuralMemory.length, 16);
        assert.equal(d.recipients.filter((r) => r.accepted).length, 4);
      }
    }
    await press('#mission-open');
    await press('[data-page=overview]');
    const label = !chain
      ? 'Neural v1 · Reports only'
      : commanderMode === 'neural-v2'
        ? 'Neural v2 · Commanders'
        : 'Commanders · Rules';
    assert.equal((await p.textContent('#m-general-decisions')).split(label).length - 1, local ? 1 : 2);
    if (chain) {
      await press('#m-chain summary');
      await p.waitForSelector('#m-chain .chain-command');
      assert.equal(await p.locator('#m-chain .chain-command').count(), local ? 4 : 8);
      assert.equal(await p.locator('#m-chain button[data-unit]').count(), local ? 20 : 40);
      assert(await p.locator('#m-chain').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      const cards = await p.locator('#m-chain button[data-unit]').evaluateAll((nodes) =>
        nodes.map((b) => ({
          unit: Number(b.dataset.unit),
          status: b.querySelector('.chain-execution')?.textContent,
          order: b.querySelector('.chain-order')?.textContent,
        })),
      );
      for (const card of cards) {
        assert.equal(card.status, 'Now · ' + execution(sim, card.unit));
        const issuer = sim.mission.current.groups[card.unit].field.order.issuer;
        if (issuer) assert.match(card.order, /^Order · /);
      }
      assert.equal(new Set(cards.map((c) => c.unit)).size, cards.length);
      const target = p.locator('#m-chain .chain-command').first();
      await target.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      if (process.env.V3_CAPTURES)
        await p.screenshot({
          path:
            process.env.V3_CAPTURES +
            '/' +
            browser.browserType().name() +
            (local ? '-touch' : '-desktop') +
            '-roster.png',
        });
    }
    assert.deepEqual(errors, []);
    console.log(
      browser.browserType().name(),
      local ? 'local' : 'Worker',
      'Setup',
      modes.join(' vs '),
      next.digest,
    );
  } catch (error) {
    console.error(
      'Setup',
      browser.browserType().name(),
      errors,
      (
        await p
          .locator('body')
          .innerText({ timeout: 4000 })
          .catch(() => '')
      ).slice(0, 420),
    );
    if (process.env.V3_CAPTURES)
      await p
        .screenshot({ path: process.env.V3_CAPTURES + '/failed-setup.png', timeout: 8000 })
        .catch(() => {});
    throw error;
  } finally {
    await p.close();
  }
}

// Follow a close Salt Plain decision all the way to the official result.
// The normal app saves only live games. Verify the final live tick through
// IndexedDB, then compare the displayed winner and points to the Node finish.
async function finishExample(browser, local) {
  const name = browser.browserType().name() + ' ' + (local ? 'local' : 'Worker');
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(90000);
  const suffix = local ? '&local' : '';
  const backend = () =>
    page.waitForFunction(
      (value) => document.querySelector('#perf-backend')?.textContent === value,
      local ? 'Local' : 'Worker',
    );
  try {
    const game = loadGame('neon_salt_plain_standard');
    game.seed = chain ? 16909001 : 15201003;
    game.mission.generals = ['fair', chain ? commanderMode : 'neural-v1'];
    // Find an actual later handoff to an issuing commander. The end tick
    // depends on the frozen actors, so require an independent Node finish.
    let review = 820,
      finish = 2061,
      expected = 0;
    if (chain) {
      const match = new BattleSimulation(game, false);
      review = 0;
      while (match.winnerArmyId < 0 && match.tick < game.mission.seconds * 20) {
        match.step();
        if (!review && match.tick > 20 && match.tick % 100 === 20) {
          const side = match.mission.current.generalDecision.sides[1];
          if (side.chain.commanders.some((c) => c.choices > 1 && c.accepted > 0)) review = match.tick;
        }
      }
      expected = match.winnerArmyId;
      finish = match.tick;
      assert(expected >= 0 && review > 20 && review < finish - 1);
    }
    const sim = new BattleSimulation(game, true);
    let written = 0;
    const check = async (tick) => {
      const live = await checkpoint(page, tick, written);
      written = live.written;
      assert.equal(live.scenario.seed, game.seed);
      assert.deepEqual(live.scenario.mission.generals, game.mission.generals);
      while (sim.tick < tick && sim.winnerArmyId === -1) sim.step();
      const snapshot = sim.captureSnapshot();
      equalState(live, { snapshot, digest: digestState(snapshot) }, name);
      return live;
    };
    const advance = async (from, to) => {
      for (let i = from; i < to; i += 32) await through(page, i, Math.min(i + 32, to));
    };
    await page.goto(
      url +
        '?mission=neon_salt_plain_standard&engine=command&generals=' +
        game.mission.generals.join('.') +
        '&contest=points&layout=spaced' +
        suffix,
    );
    await backend();
    await tap(page, '#mission-open');
    await tap(page, '[data-page=replay]');
    await tap(page, '#m-paste');
    await page.fill('#m-entry', JSON.stringify(game));
    await tap(page, '#m-check-text');
    await tap(page, '#m-load-text');
    await at(page, 0);
    await tap(page, '#mission-close');
    await advance(0, review - 1);
    const before = await check(review - 1);
    await page.goto(url + '?setup' + suffix);
    await tap(page, '#launch-continue');
    await at(page, review - 1);
    await backend();
    await step(page, review);
    const after = await check(review);
    const old = before.snapshot.mission.generalDecision.sides[1];
    const choice = after.snapshot.mission.generalDecision.sides[1];
    assert.equal(choice.mode, game.mission.generals[1]);
    await tap(page, '#mission-open');
    if (chain) {
      const commander = choice.chain.commanders.find((c) => c.choices > 1 && c.accepted > 0);
      assert(commander && !choice.neuralFallback);
      const prior = old.chain.commanders[commander.slot];
      assert.equal(commander.updates, prior.updates + 1);
      if (commanderMode === 'neural-v2') {
        assert.equal(commander.memory.length, 24);
        assert.notDeepEqual(commander.memory, prior.memory);
      }
      const issued = choice.recipients.find((r) => r.accepted && commander.members.includes(r.groupIndex));
      const order = after.snapshot.mission.groups[issued.groupIndex].field.order;
      assert.equal(order.issuer.slot, commander.slot);
      assert.equal(order.tick, review);
      await tap(page, '[data-page=overview]');
      await tap(page, '#m-chain summary');
      await tap(page, '#m-chain button[data-unit="' + issued.groupIndex + '"]');
      assert.match(await page.textContent('#m-issuer'), /command at review/);
    } else {
      assert.equal(choice.neuralFallback, false);
      assert.equal(choice.neuralProposal.count, 4);
      assert.deepEqual(
        choice.recipients.filter((r) => r.accepted).map((r) => r.groupId),
        ['sp_b3'],
      );
      assert.notDeepEqual(old.neuralMemory, choice.neuralMemory);
      await page.waitForFunction(() =>
        document.querySelector('#m-general-decisions')?.textContent.includes('Respond to Squad 3'),
      );
    }
    await tap(page, '#mission-close');
    await advance(review, finish - 1);
    const last = await check(finish - 1);
    assert.equal(sim.winnerArmyId, -1);
    await step(page, finish);
    sim.step();
    assert.equal(sim.winnerArmyId, expected);
    const score = controlPoints(sim.mission.current.score.controlTicks);
    if (!chain) assert.deepEqual(score, [21, 57]);
    await page.waitForSelector('#victory-banner:visible');
    assert.equal(
      await page.textContent('#victory-title'),
      expected === 2 ? 'Draw' : game.armies[expected].name + ' wins',
    );
    assert.ok((await page.textContent('#victory-summary')).includes('Control points ' + score.join('–')));
    assert.deepEqual(errors, []);
    console.log(
      name,
      'Salt Plain',
      game.seed,
      game.mission.generals.join('/'),
      'ticks',
      review - 1,
      review,
      finish - 1,
      before.digest,
      after.digest,
      last.digest,
      'winner',
      expected,
      score,
      'at',
      finish,
    );
  } catch (e) {
    console.error(
      name,
      errors,
      await page
        .locator('#rewind-slider')
        .inputValue()
        .catch(() => '?'),
      (await page.locator('body').innerText()).slice(0, 350),
    );
    throw e;
  } finally {
    await page.close();
  }
}

const neural = process.argv.includes('--neural');
const chain = process.argv.includes('--chain');
const commanderMode = process.argv.includes('--rules') ? 'command-rules' : 'neural-v2';
async function inspectChain(p, next, fixture) {
  const [a, b] = next.snapshot.mission.generalDecision.sides;
  assert.equal(a.mode, commanderMode);
  assert.equal(b.mode, 'command-rules');
  for (const m of [a, b]) {
    const c = m.chain;
    assert.equal(m.vision, 'fair-reports');
    assert(c && !m.neuralFallback && !c.fingerprint.startsWith('offline'));
    assert.equal(c.commanders.length, fixture === 'district' ? 4 : 2);
    if (m.mode === 'neural-v2') {
      assert.equal(c.memory.length, 40);
      assert(c.commanders.some((k) => k.memory?.length === 24));
    } else {
      assert.equal(c.memory, undefined);
      assert(c.commanders.every((k) => !k.memory));
    }
  }
  assert(a.chain.unavailable.includes(1));
  assert.equal(next.snapshot.mission.groups[1].lock, 'hold');
  await tap(p, '#mission-open');
  await tap(p, '[data-page=overview]');
  assert.equal(await p.inputValue('#m-gen-0'), commanderMode);
  assert.equal(await p.inputValue('#m-gen-1'), 'command-rules');
  assert.match(await p.textContent('#m-general-decisions'), /commanders/);
  await tap(p, '#m-chain summary');
  await p.waitForSelector('#m-chain .chain-command');
  assert.equal(await p.locator('#m-chain .chain-members button').count(), next.scenario.formations.length);
  assert.equal(
    await p.locator('#m-chain .chain-command').count(),
    a.chain.commanders.length + b.chain.commanders.length,
  );
  assert(await p.locator('#m-chain').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  const target = b.chain.lastOrders[0]?.groupIndex ?? b.chain.commanders[0].members[0];
  await tap(p, '#m-chain button[data-unit="' + target + '"]');
  assert.equal(await p.inputValue('#m-group'), String(target));
  assert.match(await p.textContent('#m-issuer'), /command at review/);
  await p.selectOption('#m-group', '1');
  await p.waitForFunction(() => document.querySelector('#m-issuer').textContent.includes('Player control'));
  await tap(p, '#mission-close');
}

async function takeRoster(p, resumed) {
  const c = resumed.snapshot.mission.generalDecision.sides[0].chain;
  const roster = c.commanders.find((k) => k.members.length);
  assert(roster && !roster.members.includes(1));
  await tap(p, '#command-open');
  await p.selectOption('#cmd-side', 'play-0');
  await p.selectOption('#cmd-roster', String(roster.slot));
  assert.equal(await p.locator('#cmd-groups button[aria-pressed=true]').count(), roster.members.length);
  await p.selectOption('#cmd-order', 'hold');
  await tap(p, '#cmd-send');
  await p.waitForFunction(
    () =>
      document.querySelector('#cmd-result').textContent.includes('pending') ||
      document.querySelector('#cmd-result').textContent.includes('accepted') ||
      document.querySelector('#cmd-result').textContent.includes('queued'),
  );
  await tap(p, '#command-open');
  const tick = resumed.snapshot.tick + 1;
  await step(p, tick);
  const manual = await checkpoint(p, tick);
  for (const i of [...roster.members, 1]) {
    const g = manual.snapshot.mission.groups[i];
    assert.equal(g.lock, 'hold');
    assert.equal(g.field.order.issuer, undefined);
  }
  assert.equal(manual.scenario.mission.orders.length, 1 + roster.members.length);
  const reference = new BattleSimulation(structuredClone(manual.scenario));
  while (reference.tick < tick) reference.step();
  assert.equal(
    manual.digest,
    digestState(reference.captureSnapshot()),
    'Player handoff diverged from replay',
  );
  return manual;
}
async function exercise(browser, local, fixture) {
  const review = neural || chain ? 20 : 3;
  const controllers = chain
    ? commanderMode + '.command-rules&contest=points&layout=spaced'
    : neural
      ? 'neural-v1.fair&contest=points&layout=spaced'
      : 'fair.fair';
  const name = browser.browserType().name() + ' ' + (local ? 'local' : 'Worker') + ' ' + fixture;
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(40000);
  const checkBackend = async () => {
    await p.waitForFunction(
      (v) => document.querySelector('#perf-backend').textContent === v,
      local ? 'Local' : 'Worker',
    );
    if (browser.browserType().name() === 'chromium')
      assert.equal(
        p
          .workers()
          .filter((w) => (portable ? /^(blob|data):/.test(w.url()) : w.url().includes('playback.worker')))
          .length,
        local ? 0 : 1,
        'active playback workers',
      );
  };
  try {
    await p.goto(
      url + '?mission=' + fixture + '&engine=command&generals=' + controllers + (local ? '&local' : ''),
    );
    await p.waitForSelector('#mission-open:visible');
    await checkBackend();
    await step(p, 1);
    await tap(p, '#mission-open');
    await tap(p, '[data-page=groups]');
    await p.selectOption('#m-group', '1');
    await tap(p, '[data-order=hold]');
    await p.waitForFunction(() => document.querySelector('#m-lock').textContent.includes('hold'));
    await tap(p, '#mission-close');
    await step(p, 2);
    const first = await checkpoint(p, 2);
    const actor = first.scenario.formations[1].id;
    assert.equal(first.ui.selectedGroupId, actor);
    assert.deepEqual(first.scenario.mission.orders, [{ tick: 2, group: actor, order: 'hold' }]);
    assert.equal(first.snapshot.mission.groups[1].lock, 'hold');
    await tap(p, '[data-cam=topdown]');
    await through(p, 2, review);
    const next = await checkpoint(p, review);
    if (chain) await inspectChain(p, next, fixture);
    if (neural) {
      const [a, b] = next.snapshot.mission.generalDecision.sides;
      assert.equal(a.mode, 'neural-v1');
      assert.equal(a.neuralFallback, false);
      assert.equal(a.neuralMemory.length, 16);
      assert(a.neuralProposal.count > 1);
      assert.equal(typeof a.neuralFingerprint, 'string');
      assert.notEqual(a.neuralFingerprint, 'offline');
      assert.equal(a.vision, 'fair-reports');
      assert.equal(b.mode, 'fair');
      assert.equal(next.snapshot.mission.groups[1].lock, 'hold');
      await tap(p, '#mission-open');
      assert.equal(await p.inputValue('#m-gen-0'), 'neural-v1');
      assert.equal(await p.inputValue('#m-gen-1'), 'fair');
      assert.match(
        await p.textContent('#m-general-decisions'),
        /Neural v1.*Considered .* plans.*Alternative/,
      );
      if (fixture === 'district') assert(a.recipients.some((r) => r.accepted && r.groupIndex !== 1));
      await tap(p, '#mission-close');
    }
    const seek = async (tick) => {
      await p.locator('#rewind-slider').evaluate((s, t) => {
        s.value = String(t);
        s.dispatchEvent(new Event('input', { bubbles: true }));
      }, tick);
      await at(p, tick);
    };
    await seek(1);
    await seek(review);
    const back = await checkpoint(p, review, next.written);
    equalState(next, back, name + ' seek');
    assert.equal(next.ui.selectedGroupId, actor, name + ' held group focus');
    assert.deepEqual(back.ui, next.ui, name + ' seek selection');
    await tap(p, '#mission-open');
    await tap(p, '[data-page=replay]');
    await tap(p, '#m-export');
    const portable = JSON.parse(await p.inputValue('#m-payload'));
    assert.deepEqual(portable, next.scenario);
    // Same engine, same runtime. Transfer the saved game and replay it from zero.
    await tap(p, '#m-paste');
    await p.fill('#m-entry', '{"broken":true}');
    await tap(p, '#m-check-text');
    assert.equal(await p.isVisible('#m-load-text'), false);
    await at(p, review);
    await p.fill('#m-entry', JSON.stringify(portable));
    await tap(p, '#m-check-text');
    await tap(p, '#m-load-text');
    await at(p, 0);
    await tap(p, '#mission-close');
    await through(p, 0, review);
    const replay = await checkpoint(p, review, back.written);
    equalState(next, replay, name + ' portable replay');
    assert.equal(replay.ui.selectedGroupId, portable.formations[0].id, name + ' fresh import selection');
    await checkBackend();
    await p.goto(url + '?setup' + (local ? '&local' : ''));
    await tap(p, '#launch-continue');
    await at(p, review);
    await step(p, review + 1);
    const resumed = await checkpoint(p, review + 1);
    assert.deepEqual(resumed.scenario.mission.orders, portable.mission.orders);
    assert.deepEqual(resumed.ui, replay.ui, name + ' continued selection');
    await checkBackend();
    const sim = new BattleSimulation(structuredClone(portable), true);
    const node = [];
    for (let i = 1; i <= review + 1; i++) {
      sim.step();
      if (i === 2 || i >= review) node.push(digestState(sim.captureSnapshot()));
    }
    const states = [first, next, resumed];
    assert.deepEqual(errors, []);
    if (neural || chain)
      assert.deepEqual(
        states.map((s) => s.digest),
        node,
        name + ' vs Node',
      );
    console.log(
      name,
      'seed',
      portable.seed,
      'ticks',
      [2, review, review + 1],
      states.map((s) => s.digest).join(' '),
      'also match Node',
      states.every((s, i) => s.digest === node[i]),
    );
    if (chain) states.push(await takeRoster(p, resumed));
    assert.deepEqual(errors, []);
    return states;
  } catch (e) {
    console.error(name, errors, (await p.locator('body').innerText()).slice(0, 380));
    if (process.env.V3_CAPTURES)
      await p.screenshot({ path: process.env.V3_CAPTURES + '/' + name.replaceAll(' ', '-') + '.png' });
    throw e;
  } finally {
    await p.close();
  }
}

try {
  const engines = process.argv.includes('--webkit') ? [chromium, webkit] : [chromium];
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
      if ((neural || chain) && process.argv.includes('--finish')) {
        await finishExample(browser, false);
        await finishExample(browser, true);
        continue;
      }
      if ((neural || chain) && process.argv.includes('--setup')) {
        await configure(browser, false);
        await configure(browser, true);
        continue;
      }
      for (const fixture of process.argv.includes('--matrix')
        ? neural || chain
          ? ['neon_salt_plain_standard', 'district']
          : ['neon_salt_plain_standard', 'district', 'grand']
        : ['neon_salt_plain_standard']) {
        const worker = await exercise(browser, false, fixture);
        const local = await exercise(browser, true, fixture);
        for (const [i, game] of worker.entries()) {
          equalState(game, local[i], fixture + ' production Worker and fallback');
          assert.deepEqual(game.ui, local[i].ui, fixture + ' selection at ' + game.snapshot.tick);
          assert.deepEqual(game.scenario, local[i].scenario);
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
