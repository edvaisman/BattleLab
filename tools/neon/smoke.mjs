/** Built app only. Do not point this test at an owner's browser or saves. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright';

const dir = process.env.V3_CAPTURES;
if (dir) await mkdir(dir, { recursive: true });
const prefix = '/BattleLab/';
const server = await preview({
  configFile: false,
  root: 'apps/web',
  base: prefix,
  build: { outDir: process.env.V3_CHECK_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
});
const base = 'http://127.0.0.1:' + server.httpServer.address().port + prefix;
const requested = new Set(process.argv.slice(2));
const ids = ['neon-45-v1', 'neon-45-v2', 'neon-113-v2', 'neon-selfplay-v1'];
const mixed = ['mix-pair-113-v1', 'mix-113-pair-v1'];
const staff = requested.has('--mixed');
const learning = requested.has('--self-play');

async function run(browser, kind) {
  const phone = kind === 'webkit';
  const p = await browser.newPage({
    viewport: phone
      ? requested.has('--narrow')
        ? { width: 320, height: 620 }
        : { width: 390, height: 844 }
      : { width: 1280, height: 880 },
    hasTouch: phone,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()]);
  });
  p.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:'))
      errors.push(r.url());
  });
  const shot = async (name) => {
    if (dir) await p.screenshot({ path: dir + '/' + kind + '-' + name + '.png' });
  };
  const click = (selector) => (phone ? p.locator(selector).tap() : p.locator(selector).click());
  const ready = (sel) => p.waitForSelector(sel, { state: 'visible' });
  const options = async (sel) => {
    assert.deepEqual(
      await p.locator(sel + ' option[value^="mix-"]').evaluateAll((rows) => rows.map((o) => o.value)),
      mixed,
    );
    assert.deepEqual(
      await p.locator(sel + ' option[value^="neon-"]').evaluateAll((rows) => rows.map((o) => o.value)),
      ids,
    );
  };
  const fits = async (sel) =>
    assert(await p.locator(sel).evaluate((el) => el.scrollWidth <= el.clientWidth + 2), 'Overflow in ' + sel);
  p.setDefaultTimeout(120000);
  try {
    if (requested.has('--riders') || requested.has('--riders-only')) {
      const local = requested.has('--local'),
        next = requested.has('--gallop');
      const key = next ? 'gallop' : 'riders';
      p.setDefaultTimeout(350000);
      const open = async () => {
        await ready('#live-map-dialog[open] #decision-run');
        await p.waitForFunction(
          (type) => document.querySelector('#perf-backend')?.textContent === type,
          local ? 'Local' : 'Worker',
        );
        assert.equal(await p.inputValue('#live-map-lens'), '0');
        await p.selectOption('#live-map-speed', '4');
        await click('#decision-run');
        await ready('#decision-order-b:not(:disabled)');
        await p.waitForFunction(() => document.querySelector('#live-map-play')?.textContent === 'Resume');
        assert.match(await p.textContent('#decision-title'), /0:26/);
        assert.equal(await p.textContent('#decision-order-a'), '200 spears');
        assert.equal(await p.textContent('#decision-order-b'), '100 riders');
        assert.equal(await p.textContent('#decision-keep'), 'Delegate');
        assert.match(await p.textContent('#decision-question'), /20%/);
      };
      const choose = async (rider) => {
        const id = rider ? 'b' : 'a';
        await click('#decision-order-' + id);
        await p.waitForFunction(() =>
          /Plan queued/.test(document.querySelector('#decision-reply')?.textContent),
        );
        await p.waitForFunction(
          (value) => document.querySelector('#live-map-groups')?.value === value,
          rider ? '9' : '8',
          { timeout: 10000 },
        );
        assert.equal(await p.getAttribute('#decision-order-a', 'aria-pressed'), String(!rider));
        assert.equal(await p.getAttribute('#decision-order-b', 'aria-pressed'), String(rider));
        assert(await p.isDisabled('#decision-order-' + (rider ? 'a' : 'b')));
        assert.equal(await p.textContent('#decision-keep'), 'Continue');
        await click('#decision-keep');
        await p.waitForFunction(() =>
          /Waiting for a group/.test(document.querySelector('#decision-reply')?.textContent),
        );
      };
      await p.goto(base + '?fieldcall=' + key + (local ? '&local' : ''));
      await open();
      await fits('#decision-panel');
      await p.locator('#live-map-dialog').evaluate((d) => (d.scrollTop = 0));
      await shot(key + '-choose');
      if (phone)
        for (const id of ['order-a', 'order-b', 'keep']) {
          assert(
            await p
              .locator('#decision-' + id)
              .evaluate(
                (b) => b.getBoundingClientRect().bottom <= b.closest('dialog').getBoundingClientRect().bottom,
              ),
            id + ' below fold',
          );
        }
      await choose(true);
      if (requested.has('--finish-riders')) {
        await p.waitForFunction(() =>
          /already inside/.test(document.querySelector('#decision-reply')?.textContent),
        );
        await p.waitForFunction(() =>
          /(First count|reached the post)/.test(document.querySelector('#decision-reply')?.textContent),
        );
        const reply = await p.textContent('#decision-reply');
        assert.match(
          reply,
          next
            ? /42 of 100 already inside.*50 of 100 reached/
            : /76 of 100 already inside.*First count.*78 of 100/,
        );
        if (!next) assert.doesNotMatch(reply, /reached/);
        await shot(key + '-count');
        await ready('#decision-retry');
        const riding = next
          ? 'Cavalry · 460–417\nAt 2:36 · 872 of 1,500 left\nRiders 1/100 · Spears 192/200'
          : 'Cavalry · 410–460\nAt 2:30.95 · 913 of 1,500 left\nRiders 0/100 · Spears 200/200';
        assert((await p.textContent('#decision-results')).includes(riding));
        await click('#decision-retry');
        await open();
        await choose(false);
        await ready('#decision-retry');
        const result = await p.textContent('#decision-results');
        assert(result.includes(riding));
        assert(
          result.includes(
            next
              ? 'Spears · 424–460\nAt 2:33.30 · 892 of 1,500 left\nRiders 52/100 · Spears 200/200'
              : 'Spears · 460–385\nAt 2:29.75 · 976 of 1,500 left\nRiders 73/100 · Spears 163/200',
          ),
          result,
        );
        assert.match(result, /Cavalry vs spears through.*\nTime held/);
        await fits('#decision-results');
        await shot(key + '-compare');
        if (requested.has('--delegate-too')) {
          await click('#decision-retry');
          await open();
          await click('#decision-keep');
          await ready('#decision-retry');
          const three = await p.textContent('#decision-results');
          const saved = next
            ? 'Delegated · 460–382\nAt 2:29.25 · 918 of 1,500 left\nRiders 66/100 · Spears 200/200'
            : 'Delegated · 440–460\nAt 2:35.85 · 909 of 1,500 left\nRiders 72/100 · Spears 200/200';
          assert(three.includes(saved) && three.includes(riding) && three.includes('Spears · '), three);
          await fits('#decision-results');
          await shot(key + '-three');
          await click('#decision-retry');
          await ready('#decision-run');
        }
      } else {
        await click('#live-map-play');
        await ready('#decision-order-a:not(:disabled)');
        assert.equal(await p.textContent('#decision-order-a'), 'Cancel plan');
        await click('#live-map-close');
        await click('#mission-open');
        await click('[data-page=replay]');
        await click('#m-export');
        const saved = JSON.parse(await p.inputValue('#m-payload'));
        assert.equal(saved.seed, next ? 68970002 : 68970001);
        assert.deepEqual(saved.mission.orders, [{ tick: 521, group: 'side0_10', order: 'reinforce-center' }]);
      }
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        key,
        requested.has('--finish-riders')
          ? 'physical count at call, both endings and casualties'
          : 'two different recipients and portable input',
        'verified',
      );
      if (requested.has('--riders-only')) {
        assert.deepEqual(errors, []);
        return;
      }
      p.setDefaultTimeout(120000);
    }
    if (requested.has('--signal-only') || requested.has('--signal')) {
      const local = requested.has('--local'),
        cost = requested.has('--cost');
      const key = cost ? 'cost' : 'signal';
      const compare = requested.has('--finish-signal');
      p.setDefaultTimeout(300000);
      const reach = async () => {
        await ready('#live-map-dialog[open] #decision-run');
        await p.waitForFunction(
          (type) => document.querySelector('#perf-backend')?.textContent === type,
          local ? 'Local' : 'Worker',
        );
        assert.equal(await p.inputValue('#live-map-lens'), '0');
        assert.equal(await p.textContent('#decision-run'), 'Play to the decision');
        await p.selectOption('#live-map-speed', '4');
        await click('#decision-run');
        await ready('#decision-order-a:not(:disabled)');
        await p.waitForFunction(() => document.querySelector('#live-map-play')?.textContent === 'Resume');
        assert.match(await p.textContent('#decision-title'), /0:26/);
        assert.equal(await p.textContent('#decision-order-a'), 'Wait for losses');
        assert.equal(await p.textContent('#decision-order-b'), 'Send now');
        assert.equal(await p.textContent('#decision-keep'), 'Delegate');
        assert.match(await p.textContent('#decision-question'), /20%/);
      };
      await p.goto(base + '?fieldcall=' + key + (local ? '&local' : ''));
      await reach();
      await fits('#decision-panel');
      await p.locator('#live-map-dialog').evaluate((d) => (d.scrollTop = 0));
      await shot(key + '-choose');
      if (phone)
        for (const id of ['order-a', 'order-b', 'keep']) {
          assert(
            await p
              .locator('#decision-' + id)
              .evaluate(
                (b) => b.getBoundingClientRect().bottom <= b.closest('dialog').getBoundingClientRect().bottom,
              ),
            id + ' below fold',
          );
        }
      await p.selectOption('#live-map-lens', '1');
      await p.waitForSelector('#decision-panel', { state: 'hidden' });
      await p.selectOption('#live-map-lens', '0');
      await click('#decision-order-a');
      await p.waitForFunction(() =>
        /Plan queued/.test(document.querySelector('#decision-reply')?.textContent),
      );
      assert.equal(await p.textContent('#decision-keep'), 'Continue');
      assert(await p.isDisabled('#decision-order-b'));
      await click('#decision-keep');
      await p.waitForFunction(() =>
        /Waiting for a group/.test(document.querySelector('#decision-reply')?.textContent),
      );
      if (compare) {
        await p.waitForFunction(() =>
          /sent. Watching for arrivals/.test(document.querySelector('#decision-reply')?.textContent),
        );
        assert.match(
          await p.textContent('#decision-reply'),
          cost ? /0:57.35 · 160 of 200.*200 sent/ : /0:56.85 · 159 of 200.*200 sent/,
        );
        await shot(key + '-sent');
        await p.waitForFunction(() =>
          /reached the post/.test(document.querySelector('#decision-reply')?.textContent),
        );
        await shot(key + '-arrived');
        await ready('#decision-retry');
        const plan = cost ? /Wait for losses · 426–460/ : /Wait for losses · 460–404/;
        assert.match(await p.textContent('#decision-results'), plan);
        await click('#decision-retry');
        await reach();
        await click('#decision-keep');
        await ready('#decision-retry');
        const result = await p.textContent('#decision-results');
        assert.match(result, plan);
        assert.match(result, cost ? /Delegated · 460–381/ : /Delegated · 410–460/);
        assert.match(result, /101 of 200 reached the post/);
        assert(
          result.includes(
            cost
              ? 'Waiting vs delegating through 2:32.05\nTime held · West −32.35s · Center +0.4s'
              : 'Waiting vs delegating through 2:39.30\nTime held · West +5.4s · Center +38.45s',
          ),
          result,
        );
        await fits('#decision-results');
        await shot(key + '-compare');
      } else {
        await click('#live-map-play');
        await ready('#decision-order-a:not(:disabled)');
        assert.equal(await p.textContent('#decision-order-a'), 'Cancel plan');
        const cancel = requested.has('--cancel-plan');
        if (cancel) {
          await click('#decision-order-a');
          await p.waitForFunction(() =>
            /Cancellation queued/.test(document.querySelector('#decision-reply')?.textContent),
          );
          await click('#decision-keep');
          await p.waitForFunction(() =>
            /Plan cancelled/.test(document.querySelector('#decision-reply')?.textContent),
          );
          await click('#live-map-play');
        }
        await click('#live-map-close');
        await click('#mission-open');
        await click('[data-page=replay]');
        await click('#m-export');
        const saved = JSON.parse(await p.inputValue('#m-payload'));
        await click('[data-page=groups]');
        await p.selectOption('#m-group', '8');
        await ready('#m-help');
        assert.match(await p.textContent('#m-help'), cancel ? /cancelled/ : /Waiting for a group/);
        assert.equal(await p.locator('#m-orders [data-order^="reinforce-"]:visible').count(), 3);
        assert.equal(await p.isDisabled('#m-orders [data-order="reinforce-center"]'), !cancel);
        assert.equal(saved.seed, cost ? 68940003 : 68940002);
        assert.deepEqual(saved.mission.generals, ['balanced-v1', 'disciplined-v1']);
        assert.equal(saved.mission.orders.length, cancel ? 2 : 1);
        assert.deepEqual(saved.mission.orders[0], { tick: 521, group: 'side0_9', order: 'reinforce-center' });
        if (cancel) {
          assert.equal(saved.mission.orders[1].order, 'release');
          assert(saved.mission.orders[1].tick > 521 && saved.mission.orders[1].tick < 1137);
        }
      }
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        key,
        compare
          ? 'call, dispatch, arrival and both endings'
          : requested.has('--cancel-plan')
            ? 'cancellation and replay'
            : 'one standing order and replay',
        'verified',
      );
      if (requested.has('--signal-only')) {
        assert.deepEqual(errors, []);
        return;
      }
      p.setDefaultTimeout(120000);
    }
    if (requested.has('--orchard-only') || requested.has('--orchard')) {
      const local = requested.has('--local');
      const original = requested.has('--grove');
      const second = requested.has('--thicket');
      const key = second ? 'thicket' : original ? 'grove' : 'orchard';
      const playToReview = async () => {
        await ready('#live-map-dialog[open] #decision-run');
        await p.waitForFunction(
          (type) => document.querySelector('#perf-backend')?.textContent === type,
          local ? 'Local' : 'Worker',
        );
        assert.equal(await p.inputValue('#live-map-lens'), '0');
        await p.selectOption('#live-map-speed', '4');
        await click('#decision-run');
        await ready('#decision-issue:not(:disabled)');
        await p.waitForFunction(() => document.querySelector('#live-map-play')?.textContent === 'Resume');
        assert.match(await p.textContent('#decision-title'), /0:21/);
        assert.equal(
          await p.textContent('#decision-issue'),
          original ? 'Hold the near edge' : 'Widen the line',
        );
        assert.equal(await p.textContent('#decision-keep'), 'Let them decide');
        await fits('#live-map-dialog');
        await fits('#decision-panel');
      };
      await p.goto(base + '?fieldcall=' + key + (local ? '&local' : ''));
      await playToReview();
      assert.equal(await p.textContent('#live-map-span'), 'Full field');
      await click('#live-map-span');
      assert.equal(await p.textContent('#live-map-span'), 'Focus orchard');
      await click('#live-map-span');
      await p.locator('#live-map-dialog').evaluate((dialog) => {
        dialog.scrollTop = 0;
      });
      await shot(key + '-choose');
      await p.selectOption('#live-map-lens', '1');
      await p.waitForSelector('#decision-panel', { state: 'hidden' });
      await p.selectOption('#live-map-lens', '0');
      await ready('#decision-issue:not(:disabled)');
      await click('#decision-issue');
      await p.waitForFunction(() => /queued/i.test(document.querySelector('#decision-reply')?.textContent));
      await ready('#decision-run');
      assert.equal(await p.textContent('#decision-run'), 'Resume');
      await click('#decision-run');
      await p.waitForFunction(() =>
        /own choice/.test(document.querySelector('#decision-reply')?.textContent),
      );
      assert.match(
        await p.textContent('#decision-reply'),
        original ? /widen the line/ : /hold the near edge/,
      );
      assert.match(await p.textContent('#decision-question'), /Visitor 3.*left\s+Order · .*Now · /);
      await shot(key + '-answer');
      const win = second ? /78–4\s+Won · 10 of 40 left/ : /63–12\s+Won · 14 of 40 left/;
      const loss = second ? /9–59\s+Lost · 3 of 40 left/ : /49–55\s+Lost · 4 of 40 left/;
      await ready('#decision-retry');
      assert.match(await p.textContent('#decision-results'), original || second ? loss : win);
      await shot(key + '-result');
      await click('#decision-retry');
      await playToReview();
      await click('#decision-keep');
      await ready('#decision-retry');
      const results = await p.textContent('#decision-results');
      assert.match(results, win);
      assert.match(results, loss);
      assert.match(results, /Delegated/);
      await fits('#decision-panel');
      await shot(key + '-compared');
      await click('#decision-retry');
      await playToReview();
      await click('#decision-issue');
      await p.waitForFunction(() => /queued/i.test(document.querySelector('#decision-reply')?.textContent));
      await click('#live-map-play');
      await p.waitForFunction(() =>
        /own choice/.test(document.querySelector('#decision-reply')?.textContent),
      );
      await click('#live-map-play');
      await click('#live-map-close');
      await click('#mission-open');
      await click('[data-page=replay]');
      await click('#m-export');
      const saved = JSON.parse(await p.inputValue('#m-payload'));
      assert.equal(saved.seed, second ? 68960051 : 102960200);
      assert.deepEqual(saved.mission.generals, [original ? 'neural-v2' : 'neon-selfplay-v1', 'neural-v2']);
      assert.equal(saved.mission.commandRules, 'profiles-v8');
      assert.deepEqual(saved.mission.orders, [
        { tick: 420, group: 'v_3', order: original ? 'ask-near' : 'ask-spread' },
      ]);
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        key,
        'commander reply, two endings, survivors and replay verified',
      );
      if (requested.has('--orchard-only')) {
        assert.deepEqual(errors, []);
        return;
      }
    }
    if (requested.has('--timing') || requested.has('--timing-only')) {
      const key = requested.has('--depot') ? 'depot' : 'reserve',
        local = requested.has('--local');
      const [first, last, group, initial, next] =
        key === 'depot'
          ? [701, 1501, 'side0_2', 'supply-south', 'supply-center']
          : [401, 1301, 'side0_10', 'hold', 'supply-east'];
      await p.goto(base + '?fieldcall=' + key + (local ? '&local' : ''));
      await ready('#decision-run');
      await p.waitForFunction(
        (type) => document.querySelector('#perf-backend')?.textContent === type,
        local ? 'Local' : 'Worker',
      );
      await click('#decision-run');
      await ready('#decision-order-a:not(:disabled)');
      assert.equal(await p.textContent('#decision-keep'), 'Delegate');
      assert(await p.isHidden('#decision-order-c'));
      assert.equal(await p.textContent('#decision-order-a'), key === 'depot' ? 'South depot' : 'Hold here');
      await fits('#decision-panel');
      await shot('timing-initial');
      await click('#decision-order-a');
      await ready('#decision-order-a[aria-pressed=true]:disabled');
      await ready('#decision-keep:not(:disabled)');
      assert.match(await p.textContent('#decision-reply'), /Decide again/);
      assert(await p.isDisabled('#decision-order-b'));
      await click('#decision-keep');
      await ready('#decision-order-a:not(:disabled)');
      assert.equal(await p.textContent('#decision-order-a'), key === 'depot' ? 'Take center' : 'Ride east');
      assert.equal(await p.textContent('#decision-order-b'), 'Hand back');
      assert.equal(await p.textContent('#live-map-play'), 'Resume');
      await shot('timing-follow');
      await click('#decision-order-a');
      await ready('#decision-order-a[aria-pressed=true]:disabled');
      await ready('#decision-keep:not(:disabled)');
      await click('#decision-keep');
      await p.waitForFunction(() =>
        /Order given/.test(document.querySelector('#decision-reply')?.textContent),
      );
      if (requested.has('--end-timing')) {
        p.setDefaultTimeout(320000);
        await ready('#decision-retry');
        assert.match(
          await p.textContent('#decision-results'),
          key === 'depot'
            ? /Regroup then return · 315–460[\s\S]*59 of 200/
            : /Delayed ride east · 460–405[\s\S]*49 of 100/,
        );
        await shot('timing-end');
      } else {
        await click('#live-map-play');
        await click('#live-map-close');
        await click('#mission-open');
        await click('[data-page=replay]');
        await click('#m-export');
        assert.deepEqual(JSON.parse(await p.inputValue('#m-payload')).mission.orders, [
          { tick: first, group, order: initial },
          { tick: last, group, order: next },
        ]);
      }
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        key,
        'two real pauses, player commands and',
        requested.has('--end-timing') ? 'ending' : 'replay verified',
      );
      if (requested.has('--timing-only')) {
        assert.deepEqual(errors, []);
        return;
      }
    }
    if (requested.has('--west-only') || requested.has('--west')) {
      const key = requested.has('--relief') ? 'relief' : 'west';
      const local = requested.has('--local');
      const compare = requested.has('--compare-west');
      const panel = async () => {
        await ready('#decision-run');
        await p.waitForFunction(
          (type) => document.querySelector('#perf-backend')?.textContent === type,
          local ? 'Local' : 'Worker',
        );
        assert.equal(await p.inputValue('#live-map-lens'), '0');
        await click('#decision-run');
        await ready('#decision-order-a:not(:disabled)');
        assert.equal(await p.textContent('#live-map-play'), 'Resume');
        assert.equal(await p.textContent('#decision-keep'), 'Delegate both');
        assert(await p.isHidden('#decision-issue'));
        await fits('#decision-panel');
        await fits('#live-map-dialog');
        await shot('choose');
        await ready('#live-map-span');
        assert.equal(await p.textContent('#live-map-span'), 'Full field');
        await click('#live-map-span');
        assert.equal(await p.textContent('#live-map-span'), 'Focus posts');
        await click('#live-map-span');
        await p.locator('#live-map-dialog').evaluate((d) => (d.scrollTop = 0));
        if (phone)
          for (const id of ['order-a', 'order-b', 'order-c', 'keep']) {
            assert(
              await p
                .locator('#decision-' + id)
                .evaluate(
                  (b) =>
                    b.getBoundingClientRect().bottom <= b.closest('dialog').getBoundingClientRect().bottom,
                ),
              id + ' below fold',
            );
          }
        await p.selectOption('#live-map-lens', '1');
        await p.waitForSelector('#decision-panel', { state: 'hidden' });
        await p.selectOption('#live-map-lens', '0');
        await ready('#decision-order-a:not(:disabled)');
      };
      const issue = async (id) => {
        await click('#decision-' + id);
        await ready('#decision-' + id + '[aria-pressed=true]:disabled');
        await ready('#decision-keep:not(:disabled)');
        if (id !== 'order-c') {
          assert(await p.isDisabled('#decision-order-a'));
          assert(await p.isDisabled('#decision-order-b'));
        }
      };
      await p.goto(base + '?fieldcall=' + key + (local ? '&local' : ''));
      await panel();
      const reverse = requested.has('--reverse');
      await issue(reverse ? 'order-c' : 'order-a');
      await issue(reverse ? 'order-a' : 'order-c');
      assert.match(await p.textContent('#decision-reply'), /Queued.*Cavalry west.*Spears center/);
      await shot('queued');
      await click('#decision-keep');
      await p.waitForFunction(() =>
        /Orders given/.test(document.querySelector('#decision-reply')?.textContent),
      );
      if (compare) {
        p.setDefaultTimeout(300000);
        await ready('#decision-retry');
        const left =
          key === 'west'
            ? /452–460[\s\S]*Cavalry 4\/100 · Spears 5\/200/
            : /451–460[\s\S]*Cavalry 72\/100 · Spears 32\/200/;
        assert.match(await p.textContent('#decision-results'), left);
        await click('#decision-retry');
        await panel();
        await issue('order-a');
        await click('#decision-keep');
        await ready('#decision-retry');
        const report = await p.textContent('#decision-results');
        assert.match(report, left);
        assert.match(
          report,
          key === 'west'
            ? /460–384[\s\S]*Cavalry 35\/100 · Spears 60\/200/
            : /460–415[\s\S]*Cavalry 75\/100 · Spears 67\/200/,
        );
        await fits('#victory-banner');
        await shot('comparison');
      } else {
        await click('#live-map-play');
        await click('#live-map-close');
        await click('#mission-open');
        await click('[data-page=replay]');
        await click('#m-export');
        const actual = JSON.parse(await p.inputValue('#m-payload')).mission.orders;
        const expected = [
          { tick: 521, group: 'side0_8', order: 'supply-west' },
          { tick: 521, group: 'side0_2', order: 'supply-center' },
        ];
        assert.deepEqual(actual, reverse ? expected.reverse() : expected);
      }
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        key,
        'two independent formation orders and',
        compare ? 'two completed endings' : 'portable export',
        'verified',
      );
      if (requested.has('--west-only')) {
        assert.deepEqual(errors, []);
        return;
      }
    }
    if (requested.has('--call-only') || requested.has('--call')) {
      const key = requested.has('--wait')
        ? 'wait'
        : requested.has('--wing')
          ? 'wing'
          : requested.has('--link')
            ? 'link'
            : 'edge';
      const expected =
        key === 'edge'
          ? [520, 'side0_3', 'ask-near']
          : key === 'wing'
            ? [620, 'side0_3', 'ask-combine']
            : [1120, 'side0_2', 'ask-combine'];
      const [tick, group, order] = expected;
      const local = requested.has('--local');
      const planned = async () => {
        await ready('#live-map-dialog[open] #decision-run');
        await p.waitForFunction(
          (type) => document.querySelector('#perf-backend')?.textContent === type,
          local ? 'Local' : 'Worker',
        );
        assert.equal(await p.inputValue('#live-map-lens'), '0');
        await fits('#decision-panel');
        await shot('guide');
        await click('#decision-run');
        await ready('#decision-issue:not(:disabled)');
        await p.waitForFunction(() => document.querySelector('#live-map-play')?.textContent === 'Resume');
        await fits('#live-map-dialog');
        await fits('#decision-panel');
        if (phone) {
          for (const selector of ['#decision-keep', '#decision-issue']) {
            assert(
              await p
                .locator(selector)
                .evaluate(
                  (button) =>
                    button.getBoundingClientRect().bottom <=
                    button.closest('dialog').getBoundingClientRect().bottom,
                ),
              selector + ' below the fold',
            );
          }
        }
        await shot('make-call');
      };
      await p.goto(base + '?fieldcall=' + key + (local ? '&local' : ''));
      await planned();
      await p.selectOption('#live-map-lens', '1');
      await p.waitForSelector('#decision-panel', { state: 'hidden' });
      await p.selectOption('#live-map-lens', '0');
      await ready('#decision-issue:not(:disabled)');
      const sendRequest = async () => {
        await click('#decision-issue');
        await p.waitForFunction(() => /queued/i.test(document.querySelector('#decision-reply')?.textContent));
        await click('#live-map-play');
      };
      const refusal = async () => {
        await p.waitForFunction(() =>
          /Declined.*1:01/.test(document.querySelector('#decision-reply')?.textContent),
        );
        await ready('#decision-issue:not(:disabled)');
        assert.equal(await p.textContent('#live-map-play'), 'Resume');
        assert.equal(await p.textContent('#decision-issue'), 'Ask again');
        await fits('#decision-panel');
        await shot('declined');
      };
      await sendRequest();
      if (key === 'wait') {
        await refusal();
        // The player still controls the second request.
        await p.selectOption('#live-map-lens', '1');
        await p.waitForSelector('#decision-panel', { state: 'hidden' });
        await p.selectOption('#live-map-lens', '0');
        await ready('#decision-issue:not(:disabled)');
        await sendRequest();
      }
      await p.waitForFunction(() =>
        /Accepted for this review/.test(document.querySelector('#decision-reply')?.textContent),
      );
      await shot('confirmed');
      if (requested.has('--compare-call')) {
        assert(['edge', 'wait'].includes(key));
        p.setDefaultTimeout(240000);
        await ready('#decision-retry');
        assert.match(
          await p.textContent('#decision-results'),
          key === 'wait' ? /Asked again · 460–400/ : /460–386/,
        );
        await shot('result');
        // Inspect a settled 3D view after returning from the command map.
        if (dir) {
          await p.evaluate(async () => {
            for (let i = 0; i < 6; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
          });
          await shot('settled');
        }
        await click('#decision-retry');
        await planned();
        if (key === 'wait') {
          await sendRequest();
          await refusal();
        }
        await click('#decision-keep');
        await ready('#decision-retry');
        assert.match(
          await p.textContent('#decision-results'),
          key === 'wait'
            ? /Asked again · 460–400[\s\S]*Declined once · 457–460/
            : /460–386[\s\S]*124 of 200 left[\s\S]*Delegated · 309–460[\s\S]*48 of 200 left/,
        );
        await fits('#victory-banner');
        await shot('compared');
      } else {
        await click('#live-map-play');
        await click('#live-map-close');
        await click('#mission-open');
        await click('[data-page=replay]');
        await click('#m-export');
        const saved = JSON.parse(await p.inputValue('#m-payload'));
        assert.deepEqual(
          saved.mission.orders,
          key === 'wait'
            ? [
                { tick, group, order },
                { tick: tick + 1, group, order },
              ]
            : [{ tick, group, order }],
        );
      }
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        key,
        'exact pause, player order, commander response and ' +
          (requested.has('--compare-call') ? 'two terminal scores' : 'portable export') +
          ' verified',
      );
      if (requested.has('--call-only')) {
        assert.deepEqual(errors, []);
        return;
      }
    }
    if (requested.has('--hq-only') || requested.has('--hq')) {
      const local = requested.has('--local');
      const suffix = local ? '&local' : '';
      const view = '#live-map-lens',
        groups = '#live-map-groups';
      const verify = async (side) => {
        await p.waitForFunction((s) => {
          const box = document.querySelector('#live-map-lens');
          const options = Array.from(document.querySelectorAll('#live-map-groups option'));
          return (
            box?.value === s &&
            options.length === 5 &&
            options.every((o) => o.textContent.startsWith(s === '0' ? '●' : '◆')) &&
            document.querySelector('#live-map-readout').textContent.includes('friendly on map')
          );
        }, side);
        await fits('#live-map-dialog');
        await fits('#live-map-intel');
      };
      await p.goto(
        base + '?mission=v4_convoy_live_150&seed=80000000&view=map&hq=0&group=side1_raider_west' + suffix,
      );
      await ready('#live-map-dialog[open] #live-map-intel:not([hidden])');
      await verify('0');
      assert.match(await p.textContent('#live-map-intel'), /No current sighting/);
      assert.equal(await p.inputValue(groups), '0');
      await shot('hq');
      await p.selectOption(view, '1');
      await verify('1');
      assert(!(await p.isVisible('#live-map-convoy ol')));
      assert(!(await p.isVisible('#live-map-convoy [data-fork]')));
      assert.doesNotMatch(await p.textContent('#live-map-selected'), /Supply Column/);
      await shot('hq-other');
      await p.selectOption(view, 'all');
      await p.waitForFunction(() => document.querySelectorAll('#live-map-groups option').length === 10);
      assert(!(await p.isVisible('#live-map-intel')));
      await p.selectOption(view, '0');
      await verify('0');
      await p.selectOption('#live-map-speed', '4');
      await click('#live-map-play');
      await p.waitForFunction(() => document.querySelector('#live-map-intel')?.dataset.present === 'true');
      assert.match(await p.textContent('#live-map-intel'), /delivered/);
      await click('#live-map-play');
      await shot('hq-sighting');
      assert.match(await p.textContent('#live-map-hq-orders'), /in reserve/);
      await p.goto(base + '?mission=v4_supply_lines&seed=67110000&view=map&hq=1' + suffix);
      await ready('#live-map-intel:not([hidden])');
      assert.equal(await p.locator(groups + ' option').count(), 10);
      await fits('#live-map-dialog');
      await shot('hq-supplies');
      await p.goto(base + '?mission=v3_contested_ridge&view=map&hq=1' + suffix);
      await ready('#live-map-dialog[open]');
      assert(!(await p.isVisible(view)));
      assert(!(await p.isVisible('#live-map-intel')));
      assert.deepEqual(errors, []);
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        'HQ own units, no pending contact, both sides, delayed live report, army orders, observer and legacy map verified',
      );
      if (requested.has('--hq-only')) return;
    }
    if (requested.has('--convoy') || requested.has('--convoy-only')) {
      const local = requested.has('--local');
      const path =
        base +
        '?mission=v4_convoy_live_150&seed=80000000&view=map&group=side0_wagon_3' +
        (local ? '&local' : '');
      await p.goto(path);
      await ready('#live-map-dialog[open] #live-map-convoy:not([hidden])');
      await p.waitForFunction(
        (type) => document.querySelector('#perf-backend')?.textContent === type,
        local ? 'Local' : 'Worker',
      );
      await p.waitForFunction(() => document.querySelector('#live-map-groups')?.value === '2');
      await fits('#live-map-dialog');
      await fits('#live-map-convoy');
      await shot('convoy');
      const submit = (name) => click('#live-map-river [data-directive="' + name + '"]');
      await submit('cross-bridge');
      const matching = (text) =>
        p.waitForFunction((t) => document.querySelector('#live-map-dispatch')?.textContent.includes(t), text);
      await matching('due');
      await click('#live-map-play');
      await matching('Under orders · Bridge');
      await click('#live-map-play');
      assert.doesNotMatch(await p.textContent('#live-map-readout'), /Control/);
      await shot('convoy-advance');
      await p.selectOption('#live-map-groups', '0');
      await matching('local control');
      await submit('hold');
      await matching('Hold · due');
      await click('#live-map-play');
      await matching('Under orders · Hold');
      await submit('release');
      await matching('local control');
      await click('#live-map-play');
      await p.goto(path + '&crossing=east');
      await ready('#live-map-convoy:not([hidden])');
      await matching('East ford · due at 2.05s');
      await click('#live-map-play');
      await matching('Under orders · East ford');
      await click('#live-map-play');
      await shot('convoy-east');
      await p.goto(
        base +
          '?mission=v4_convoy_live_1500&view=map&seed=80000001&crossing=guard-east' +
          (local ? '&local' : ''),
      );
      await ready('#live-map-convoy:not([hidden])');
      await fits('#live-map-river');
      await matching('East ford · due at 181.00s');
      await shot('grand-convoy');
      const plan =
        base + '?mission=v4_convoy_live_1500&view=map&seed=68702000&hq=0' + (local ? '&local' : '');
      await p.goto(plan + '&crossing=guard-hq');
      await ready('#live-map-when:not([hidden])');
      await p.selectOption('#live-map-when', 'covered');
      await submit('cross-west');
      await matching('After cover · West ford · plan arrives');
      await click('#live-map-play');
      await matching('Waiting for cover · West ford');
      await click('#live-map-play');
      await fits('#live-map-river');
      await shot('guard-wait');
      await submit('release');
      await matching('Hand back · due');
      await click('#live-map-play');
      await matching('local control');
      await click('#live-map-play');
      await p.selectOption('#live-map-groups', '0');
      await p.waitForFunction(
        () =>
          document.querySelector('#live-map-when').hidden &&
          document.querySelector('#live-map-selected').textContent.includes('Supply Column 1'),
      );
      await p.goto(plan + '&crossing=signal-west');
      await ready('#live-map-when:not([hidden])');
      await matching('After cover · West ford · plan arrives at 2.05s');
      assert.equal(await p.inputValue('#live-map-when'), 'covered');
      await click('#live-map-play');
      await matching('Waiting for cover · West ford');
      await click('#live-map-play');
      await p.goto(base + '?mission=v3_contested_ridge&view=map');
      await ready('#live-map-dialog[open]');
      assert(!(await p.isVisible('#live-map-river')));
      assert(!(await p.isVisible('#live-map-convoy')));
      assert.deepEqual(errors, []);
      console.log(
        kind,
        local ? 'Local' : 'Worker',
        'Convoy routes, hold, release, after-cover orders, cancellation, replay and legacy controls verified',
      );
      if (requested.has('--convoy-only')) return;
    }
    if (requested.has('--brief') || requested.has('--brief-only')) {
      await p.goto(base + 'supply.html');
      await ready('#situation:not([hidden])');
      for (const width of [1280, 820, 390, 320]) {
        await p.setViewportSize({ width, height: Math.max(844, width * 0.72) | 0 });
        await fits('body');
        await fits('#situation');
        await fits('#brief');
        await shot('brief-' + width);
      }
      await p.setViewportSize({ width: phone ? 390 : 1280, height: phone ? 844 : 900 });
      await p.emulateMedia({ reducedMotion: 'reduce' });
      for (const [key, score] of [
        ['2420-1', '412–460'],
        ['1220-1', '409–435'],
        ['1220-0', '460–454'],
        ['2420-0', '460–395'],
      ]) {
        await p.selectOption('#case', key);
        await p.waitForFunction(
          (k) => location.hash === '#' + k && !document.querySelector('#brief').hidden,
          key,
        );
        assert.equal(await p.locator('#unit option').count(), 10);
        const side = key.endsWith('-1') ? 'Indigo' : 'Vermilion';
        for (const name of await p.locator('#unit option').allTextContents()) assert(name.startsWith(side));
        assert.equal(await p.locator('#units g').count(), 10);
        await click('#stay');
        await ready('#debrief:not([hidden])');
        assert.equal(await p.locator('#unit option').count(), 20);
        assert.equal(await p.textContent('#keep strong'), score);
        assert.equal(await p.textContent('#initial strong'), '460–439');
        await click('#change');
        const t = await p.textContent('#clock');
        if (key === '2420-1') {
          assert.match(await p.textContent('#detail'), /130 of 194/);
          await shot('result');
        }
        await click('#initial');
        assert.equal(await p.textContent('#clock'), t);
        if (key === '2420-1') assert.match(await p.textContent('#detail'), /119 of 193/);
        await click('#end');
        assert.equal(await p.textContent('#red'), '460');
        await click('#keep');
        await click('#end');
        assert.equal((await p.textContent('#red')) + '–' + (await p.textContent('#blue')), score);
        await click('#before');
        const start = await p.textContent('#clock');
        await click('#play');
        await p.waitForFunction((from) => document.querySelector('#clock').textContent !== from, start);
        await click('#play');
        await click('#reset');
      }
      console.log(
        kind,
        'four recorded decisions, player information, both outcomes, playback and same-time branch switch verified',
      );
      if (requested.has('--brief-only')) {
        assert.deepEqual(errors, []);
        return;
      }
    }
    if (!requested.has('--desk-only') && !requested.has('--supply-only')) {
      const local = requested.has('--local');
      await p.goto(base + (local ? '?local&setup' : '?setup'));
      await ready('#battle-launcher[open]');
      assert.equal(await p.inputValue('#launch-map'), 'v4_convoy_live_150');
      assert.equal(await p.getAttribute('#launch-supply', 'href'), './supply.html');
      assert.equal(await p.getAttribute('#launch-riders', 'href'), './?fieldcall=riders');
      assert.equal(await p.getAttribute('#launch-fieldcall', 'href'), './?fieldcall=signal');
      assert.equal(await p.getAttribute('#launch-orchard', 'href'), './?fieldcall=orchard');
      assert.equal(await p.inputValue('#launch-mode'), 'authored');
      await shot('first');
      await p.selectOption('#launch-map', 'v3_contested_ridge');
      await p.selectOption('#launch-mode', 'authored');
      await p.selectOption('#launch-role', 'watch');
      for (let i = 0; i < 2; i++) await options('#launch-general' + i);
      const selection = staff ? mixed : [learning ? ids[3] : ids[0], ids[2]];
      await p.selectOption('#launch-general0', selection[0]);
      await p.selectOption('#launch-general1', selection[1]);
      await click('#launch-swap');
      assert.equal(await p.inputValue('#launch-general0'), selection[1]);
      await click('#launch-swap');
      await fits('#battle-launcher');
      await shot('setup');
      await click('#launch-go');
      await p.waitForFunction(
        (type) => document.querySelector('#perf-backend')?.textContent === type,
        local ? 'Local' : 'Worker',
      );
      await p.waitForFunction(() => !/^00:0[01][.]/.test(document.querySelector('#sim-clock').textContent));
      if (!(await p.isVisible('#live-map-dialog[open]'))) await click('#live-map-open');
      await ready('#live-map-dialog[open] #live-map-sides');
      const labels = await p.textContent('#live-map-sides');
      assert.match(
        labels,
        staff
          ? /Original HQ · 113K field.+113K HQ · original field/s
          : learning
            ? /Neon self-play.+Neon 113K/
            : /Neon 45K.+Neon 113K/,
      );
      await fits('#live-map-dialog');
      await shot('both');
      await click('#live-map-close');
      await click('#mission-open');
      await click('[data-page=replay]');
      await click('#m-export');
      const save = JSON.parse(await p.inputValue('#m-payload'));
      assert.deepEqual(save.mission.generals, selection);
      assert.equal(save.mission.commandRules, 'profiles-v8');
      console.log(kind, local ? 'Local' : 'Worker', 'both armies and export verified', labels);
    }
    if (!requested.has('--desk-only') && !requested.has('--game-only')) {
      const local = requested.has('--local');
      const url =
        '?mission=v4_supply_lines&seed=67110000&field=profiles-v8&generals=daring-v1.disciplined-v1&view=map';
      await p.goto(base + url + (local ? '&local' : ''));
      await ready('#live-map-dialog[open] #live-map-sides');
      await p.waitForFunction(
        (type) => document.querySelector('#perf-backend')?.textContent === type,
        local ? 'Local' : 'Worker',
      );
      await p.waitForFunction(() =>
        /Opening.+pts\/s/.test(document.querySelector('#live-map-readout')?.textContent),
      );
      await fits('#live-map-dialog');
      await ready('#live-map-supply:not([hidden])');
      await fits('#live-map-supply');
      await shot('supply-map');
      await click('#live-map-play');
      await p.waitForFunction(
        () => !/^00:0[01][.]/.test(document.querySelector('#live-map-readout').textContent),
      );
      await click('#live-map-play');
      assert.match(await p.textContent('#live-map-supply'), /First to 460 points/);
      await shot('supply-started');
      await click('#live-map-close');
      await click('#command-open');
      for (const side of [1, 0]) {
        await p.selectOption('#cmd-side', 'play-' + side);
        await p.waitForFunction(
          (s) => document.querySelector('#cmd-plans')?.textContent?.startsWith(s),
          side ? 'Indigo' : 'Vermilion',
        );
        const summary = await p.textContent('#cmd-plans');
        assert.equal(summary.split('Opponent · ').length, 2);
        assert(!/pts\/s|Press the|protect/i.test(summary.split('Opponent · ')[1]));
      }
      await ready('#cmd-groups button');
      await p.locator('#cmd-groups button').first().click();
      const commands = await p.locator('#cmd-order option[value^="supply-"]').count();
      assert.equal(commands, 5);
      assert.equal(await p.locator('#cmd-order option[value^="reinforce-"]').count(), 3);
      await p.selectOption('#cmd-order', 'reinforce-east');
      await p.waitForFunction(() => document.querySelector('#cmd-preview')?.textContent.includes('20%'));
      await click('#cmd-map-toggle');
      await p.selectOption('#cmd-order', 'supply-north');
      await fits('#take-command-hud');
      await shot('supply-orders');
      await click('#cmd-send');
      await p.waitForFunction(() => document.querySelector('#cmd-result')?.textContent?.length > 0);
      await click('#command-open');
      await click('#mission-open');
      await click('[data-page=replay]');
      await click('#m-export');
      const save = JSON.parse(await p.inputValue('#m-payload'));
      assert.equal(save.mission.supply, 'lines-v1');
      assert.equal(save.mission.sustain, 460);
      assert.deepEqual(
        save.mission.orders.map((o) => o.order),
        ['supply-north'],
      );
      console.log(kind, 'Supply Lines, five destinations and order export verified');
    }
    if (!requested.has('--game-only') && !requested.has('--supply-only')) {
      const path =
        'desk.html?field=v3_contested_ridge&side=0&start=20&seed=67000000&rival=neural-v2&team=neon-45-v1';
      await p.goto(base + path);
      await ready('#battle:not([hidden]) #send');
      assert.match(await p.textContent('.versus'), /Neon 45K.+Trained pair/s);
      await click('#new');
      await ready('#choose');
      await options('[name=team]');
      await options('[name=rival]');
      const [team, rival] = staff ? mixed : [learning ? ids[3] : ids[2], ids[1]];
      await p.selectOption('[name=team]', team);
      await p.selectOption('[name=rival]', rival);
      await p.selectOption('[name=side]', '1');
      await fits('#options');
      await shot('choices');
      await click('#choose [type=submit]');
      await ready('#battle:not([hidden]) #send');
      assert.match(
        await p.textContent('.versus'),
        staff
          ? /Original HQ · 113K field.+113K HQ · original field/s
          : learning
            ? /Neon self-play.+Neon 45K II/s
            : /Neon 113K.+Neon 45K II/s,
      );
      assert.equal(new URL(p.url()).searchParams.get('team'), team);
      const before = await p.textContent('#mapclock');
      await p.selectOption('#advance', '100');
      await click('#send');
      await ready('#battle:not([hidden]) .history');
      const history = await p.textContent('.history');
      assert.notEqual(before, await p.textContent('#mapclock'));
      await click('#undo');
      await ready('#battle:not([hidden]) #send');
      await p.waitForFunction((t) => document.querySelector('#mapclock')?.textContent === t, before);
      await p.selectOption('#advance', '100');
      await click('#send');
      await ready('#battle:not([hidden]) .history');
      assert.equal(await p.textContent('.history'), history);
      for (const width of [1280, 768, 390, 320]) {
        await p.setViewportSize({ width, height: 844 });
        await fits('body');
        await fits('.page-head');
        await shot('desk-' + width);
      }
      console.log(kind, 'Field command, handoff, undo, repeat and four layouts verified');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(kind, p.url(), errors, (await p.locator('body').innerText()).slice(0, 260));
    await shot('failure');
    throw e;
  } finally {
    await p.close();
  }
}
try {
  for (const engine of [chromium, webkit]) {
    const kind = engine.name();
    if (
      (requested.has('--webkit') && kind !== 'webkit') ||
      (requested.has('--chromium') && kind !== 'chromium')
    )
      continue;
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : {
            executablePath: process.env.CHROMIUM_PATH,
            args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
          },
    );
    try {
      await run(browser, kind);
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
