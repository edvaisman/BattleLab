/** Local browser test on the actual build under a prefixed static path.
 * Verify visible behavior, controls, responsive layouts and both endings. */
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright';
const folder = process.env.V3_CAPTURES;
if (folder) await mkdir(folder, { recursive: true });
const args = process.argv.slice(2),
  quick = args.includes('--quick'),
  peek = args.includes('--peek');
const widths = args
  .find((s) => s.startsWith('--widths='))
  ?.slice(9)
  .split(',')
  .map(Number) ?? [1280, 900, 768, 390, 320];
const site = await preview({
  configFile: false,
  root: 'apps/web',
  build: { outDir: process.env.V3_CHECK_DIST ?? 'dist' },
  base: '/BattleLab/',
  preview: { host: '127.0.0.1', port: 0 },
});
const origin = 'http://127.0.0.1:' + site.httpServer.address().port;
const base = origin + '/BattleLab/';
async function run(browser, name) {
  const phone = name === 'webkit';
  const page = await browser.newPage({
    viewport: { width: phone ? 390 : 1280, height: phone ? 844 : 928 },
    hasTouch: phone,
    acceptDownloads: true,
  });
  const issues = [],
    start = Date.now();
  page.setDefaultTimeout(360000);
  page.on('pageerror', (e) => {
    console.log(e);
    issues.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 260));
  });
  page.on('request', (req) => {
    if (/\/assets\/(?:controller|command-policies)-[^/]+\.js$/.test(req.url()))
      issues.push('The replay display loaded a second copy of the policies');
    if (!req.url().startsWith(origin + '/') && !/^(blob:|data:)/.test(req.url()))
      issues.push('External request');
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) issues.push(r.status() + ' ' + r.url());
  });
  const shot = async (label) => {
    if (folder) await page.screenshot({ path: folder + '/' + name + '-' + label + '.png', fullPage: true });
  };
  const select = async (sel) => {
    const target = page.locator(sel);
    if (phone) await target.tap();
    else await target.click();
  };
  const visible = async (sel) => {
    await page.waitForSelector(sel + ', #restart:not([hidden])');
    if (await page.isVisible('#restart'))
      throw new Error('Rejected step ' + sel + ' · ' + (await page.textContent('#detail')));
  };
  const checked = async () => {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,body,main,.page-head,.layout,.atlas,.panel,.brief,.submit,nav,.bar,button,.attempts,#mapbar,#legend,#metrics,#inspector,footer,#options,#contents,#transport,.tabs,.tacticrow,.change-order,.reply-lab,.probe,#watch,#local-option,#local-option span,#standing-preview,.mail-log,.order-impact,.receiving-result,.commander-lab,.tactic-pick,.standing-work,.troop-report,.troop-report table,.troop-report th,.troop-report td,.activity-actions,.remember,.remember table,.remember th,.remember td,#which-memory',
        ),
      ]
        .filter((e) => e.clientWidth > 0 && e.scrollWidth - e.clientWidth > 1)
        .map((e) => [e.id || e.className || e.tagName, e.scrollWidth, e.clientWidth]),
    );
    if (overflow.length) await shot('overflow-' + page.viewportSize().width);
    assert.deepEqual(overflow, [], name + ' ' + page.viewportSize().width + ' · ' + JSON.stringify(overflow));
    assert.deepEqual(issues, []);
  };
  const layouts = async (label) => {
    const initial = page.viewportSize();
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 740 ? 844 : 920 });
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      await shot(label + '-' + width);
      await checked();
    }
    await page.setViewportSize(initial);
    console.log(name, label, Date.now() - start, 'ms');
  };
  const experiment = async (alt = false) => {
    const stamp = alt ? '1:06' : '1:11';
    await select('#test-decision');
    await visible('dialog[open] #which-option');
    assert.match(await page.textContent('#replacement'), /Protect/);
    assert.match(await page.textContent('#replacement'), /Keep orders/);
    assert.match(await page.textContent('#replacement'), alt ? /Right Spears/ : /Left Wardens/);
    await select('details.information>summary');
    await visible('.information .probe');
    assert.match(await page.textContent('.information'), /Without the sighting/);
    await layouts('decision');
    const choices = await page.locator('#which-turn option').allTextContents();
    const later = choices.findIndex((x) => x.includes('You') && x.includes('Previous'));
    assert(later >= 0);
    await page.selectOption('#which-turn', String(later));
    await select('details.information>summary');
    assert.match(await page.textContent('.information'), /commanders’ memories/);
    const alternatives = await page.locator('#which-option option').allTextContents();
    assert(alternatives.length > 1);
    if (!alt) {
      const spread = alternatives.findIndex((x) => x.includes('Spread out'));
      assert(spread >= 0);
      await page.selectOption('#which-option', String((spread + 1) % alternatives.length));
      const center = 'details[data-memory="1"]';
      await select(center + ' > summary');
      const matching = center + ' button[data-act="match"]';
      await visible(matching);
      assert.match(await page.textContent(matching), /Spread out/);
      await page.locator(matching).scrollIntoViewIfNeeded();
      const memory = center + ' .remember';
      await visible(memory);
      assert.match(await page.textContent(memory), /last decision at 1:11/);
      assert.deepEqual(await page.locator(memory + ' .recent tbody td').allTextContents(), [
        'Spread out',
        'Hold near edge',
      ]);
      await select(memory + ' summary');
      assert.deepEqual(await page.locator(memory + ' details tbody th').allTextContents(), [
        '0:01',
        '0:41',
        '0:51',
        '1:11',
      ]);
      assert.deepEqual(
        await page.locator(memory + ' details tbody td').allTextContents(),
        Array(4).fill('Combine arms'),
      );
      await layouts('history');
      await select(memory + ' summary');
      await page.locator(matching).scrollIntoViewIfNeeded();
      await layouts('center');
      await select(matching);
      assert.equal(await page.inputValue('#which-option'), String(spread));
      assert.equal(await page.locator('.information[open]').count(), 0);
      assert.match(await page.textContent('#replacement'), /Reserve Spears/);
      assert.match(await page.textContent('#replacement'), /10\.0/);
    }
    await layouts('memory');
    await page.selectOption('#which-turn', '0');
    await select('#run-test');
    await visible('#battle:not([hidden]) #restore-pair');
    assert((await page.textContent('#mapclock')).includes(stamp));
    assert.match(await page.textContent('#attempt-0'), alt ? /120–80/ : /120–92/);
    assert.match(await page.textContent('#attempt-1'), alt ? /87–120/ : /120–100/);
    assert.match(await page.textContent('.testing'), alt ? /301 fewer casualties/ : /63 fewer casualties/);
    assert(await page.locator('#undo').isDisabled());
    await select('.follow');
    assert.match(await page.textContent('#mapclock'), alt ? /1:36/ : /1:31/);
    await select('#switch-attempt');
    assert.match(await page.textContent('#legend'), /Original/);
    await select('#attempt-0');
    await layouts('test');
    const [dl] = await Promise.all([page.waitForEvent('download'), select('#share')]);
    const log = await readFile(await dl.path(), 'utf8');
    assert.match(log, /Replay of one decision/);
    assert.match(log, /Keep orders/);
    assert(log.includes(stamp));
    await select('#restore-pair');
    await visible('#battle:not([hidden]) #test-decision');
    assert.equal(await page.locator('#restore-pair').count(), 0);
    assert.match(await page.textContent('#attempt-0'), /0–120/);
    assert.match(await page.textContent('#attempt-1'), alt ? /87–120/ : /120–100/);
    assert(!(await page.locator('#undo').isDisabled()));
    if (!alt) {
      await select('#test-decision');
      await page.selectOption('#which-turn', String(later));
      await select('details.information>summary');
      await select('details[data-memory="1"] > summary');
      await select('details[data-memory="1"] button[data-act="match"]');
      await select('#run-test');
      await visible('#battle:not([hidden]) #restore-pair');
      assert.match(await page.textContent('#mapclock'), /1:16/);
      assert.match(await page.textContent('#attempt-0'), /120–111/);
      assert.match(await page.textContent('#attempt-1'), /120–100/);
      assert.match(await page.textContent('.testing'), /Spread out/);
      assert.match(await page.textContent('.testing'), /63 fewer casualties/);
      await select('#restore-pair');
      await visible('#battle:not([hidden]) #test-decision');
    }
    await checked();
  };
  try {
    if (args.includes('--agree') || args.includes('--local')) {
      const agree = args.includes('--agree');
      const link = agree
        ? '?field=v3_contested_ridge&side=1&start=920&seed=56000000&rival=daring-v1'
        : '?field=v3_contested_ridge&side=0&start=920&seed=56001000&rival=balanced-v1';
      await page.goto(base + 'desk.html' + link);
      await visible('#battle:not([hidden]) #standing-plan');
      const planBefore = await page.locator('#battle [aria-pressed=true]').allTextContents();
      assert.match(await page.textContent('#mapclock'), /0:46/);
      await select('#standing-plan');
      await visible('#watch-local');
      assert.equal(await page.isChecked('#watch-local'), false);
      await select('#local-option span');
      assert(await page.isChecked('#watch-local'));
      assert.match(await page.textContent('#standing-preview'), /protect or press there instead/);
      for (const reply of ['press', 'protect']) {
        await page.selectOption('#watch-reply', reply);
        assert(!(await page.isVisible('#local-option')));
        assert(!(await page.isChecked('#watch-local')));
        assert.doesNotMatch(await page.textContent('#standing-preview'), /instead/);
        await page.selectOption('#watch-reply', 'reinforce');
        assert(!(await page.isChecked('#watch-local')));
        await select('#watch-local');
      }
      await layouts('local-preview');
      await select('dialog [data-act=close]');
      await select('#standing-plan');
      await visible('#watch-local');
      assert(!(await page.isChecked('#watch-local')));
      await select('#watch-local');
      await select('#run-standing');
      await visible('#battle:not([hidden]) #restore-orders');
      assert(await page.locator('#undo').isDisabled());
      assert.equal(await page.locator('#commander-lab').count(), 0);
      const links = await page.textContent('.mail-log');
      assert.match(links, /No transfer was available/);
      if (agree) {
        assert.match(links, /Observed 0:47 → received 0:48 → reviewed 0:56/);
        assert.match(links, /Protect left independently/);
        assert.match(links, /same assignments/);
        assert.match(links, /1 with, 1 without/);
        for (const id of [0, 1]) assert.match(await page.textContent('#attempt-' + id), /Victory · 120–38/);
      } else {
        assert.match(links, /Observed 0:57 → received 0:58 → reviewed 1:01/);
        assert.match(links, /The only local option was Press center/);
        assert.match(links, /The General changed from Protect left to Press center/);
        assert.match(links, /New or changed local orders went to 05 · Right Archers/);
        assert.match(links, /1 with, 2 without/);
        assert.match(await page.textContent('#mapclock'), /1:01/);
        assert.match(await page.textContent('#attempt-0'), /Defeat · 0–120/);
        assert.match(await page.textContent('#attempt-1'), /Victory · 120–112/);
        assert.match(await page.textContent('.testing'), /263 fewer casualties/);
        const impact = await page.textContent('.order-impact');
        assert.match(
          impact,
          /05 · Right Archers · Targets differed by 28\.80 m\. Markers matched in all 39 samples/,
        );
        assert.match(impact, /04 · Left Archers · Received a new order only in the original plan/);
        assert.match(impact, /Largest marker gap across 9 samples was 1\.29 m/);
      }
      await layouts('local-debrief');
      await select('#attempt-1');
      assert.match(await page.textContent('#legend'), /Without standing order/);
      await select('#attempt-0');
      assert.match(await page.textContent('#legend'), /With standing order/);
      const [dl] = await Promise.all([page.waitForEvent('download'), select('#share')]);
      const saved = await readFile(await dl.path(), 'utf8');
      assert.match(saved, /No transfer was available/);
      assert.match(saved, /protect or press there instead/);
      if (agree) assert.doesNotMatch(saved, /Where did the formations go/);
      else assert.match(saved, /Markers matched in all 39 samples/);
      await select('#restore-orders');
      await visible('#battle:not([hidden]) #standing-plan');
      assert.equal(
        await page.locator('.attempt,.testing,.order-impact,.standing-work,.troop-report').count(),
        0,
      );
      assert.match(await page.textContent('#mapclock'), /0:46/);
      assert.deepEqual(await page.locator('#battle [aria-pressed=true]').allTextContents(), planBefore);
      await checked();
      console.log(name, 'verified local permission', agree ? 'agreement' : 'new orders');
      return;
    }
    if (args.includes('--commander')) {
      const inspect = async (selector, expected) => assert.match(await page.textContent(selector), expected);
      await page.goto(
        base + 'desk.html?field=v3_contested_ridge&side=0&start=920&seed=56000000&rival=daring-v1',
      );
      const ready = '#battle:not([hidden]) ';
      const choices = () => page.locator('#battle [aria-pressed=true]').allTextContents();
      const scores = () => page.locator('.attempt').allTextContents();
      await visible(ready + '#standing-plan');
      const start = await choices();
      await select('#standing-plan');
      await select('#run-standing');
      await visible(ready + '#commander-lab');
      const keep = await scores();
      assert.match(keep[0], /Defeat · 111–120/);
      assert.match(keep[1], /Defeat · 33–120/);
      await inspect('.mail-log', /Center Spears/);
      await layouts('transfer');
      await select('#commander-lab');
      await visible('#try-deploy');
      assert.equal(await page.locator('.tactic-pick').count(), 4);
      await inspect('.commander-lab', /Combine arms/);
      await inspect('.commander-lab', /Center Spears.*32\.6 m to the original post/);
      await inspect('#try-deploy', /Place arrivals/);
      assert.equal(await page.locator('#try-combine').count(), 0);
      await layouts('commander');
      await select('dialog [data-act=close]');
      assert.deepEqual(await scores(), keep);
      await select('#commander-lab');
      await select('#try-deploy');
      await visible(ready + '#back-to-pair');
      assert(await page.locator('#undo').isDisabled());
      assert.equal(await page.locator('#commander-lab').count(), 0);
      await inspect('#mapclock', /0:51/);
      await inspect('#attempt-0', /Victory · 120–93/);
      await inspect('#attempt-1', /Defeat · 111–120/);
      await inspect('.receiving-result', /136 fewer casualties/);
      await inspect('.mail-log', /14\.6 m in the test, 32\.6 m in the original/);
      await inspect('.mail-log', /29\.3 m in the test and 30\.6 m in the original/);
      await select('.troop-report summary');
      const table = await page.locator('[data-troops="1"] table').innerText();
      assert.match(table, /Test\s*Original/);
      assert.match(table, /Hits blunted\s*0\s*258/);
      await layouts('tactic-result');
      for (const earlier of [1, 0]) {
        await select('[data-troops="1"] button[data-earlier="' + earlier + '"]');
        await inspect('#legend', earlier ? /Original · Combine arms/ : /Test · Place arrivals/);
        assert.equal(await page.inputValue('#inspect'), '1');
      }
      await select('.standing-work summary');
      await select('.standing-work [data-earlier="0"][data-id="1"]');
      await inspect('#clock', /0:52/);
      await select('#switch-attempt');
      await inspect('#legend', /Original · Combine arms/);
      const [dl] = await Promise.all([page.waitForEvent('download'), select('#share')]);
      const saved = await readFile(await dl.path(), 'utf8');
      assert.match(saved, /Test tactic/);
      assert.match(saved, /Original tactic/);
      assert.match(saved, /29\.3 m in the test/);
      assert.doesNotMatch(saved, /Without standing order|without the order/);
      await select('#back-to-pair');
      await visible(ready + '#commander-lab');
      assert.deepEqual(await scores(), keep);
      await inspect('#legend', /With standing order/);
      await select('#restore-orders');
      await visible(ready + '#standing-plan');
      assert.deepEqual(await choices(), start);
      assert.equal(
        await page.locator('.attempt,.testing,.troop-report,#commander-lab,#back-to-pair').count(),
        0,
      );
      await checked();
      console.log(name, 'verified a single receiving tactic and restored both comparisons and the live turn');
      return;
    }
    if (args.includes('--standing') || args.includes('--right')) {
      const right = args.includes('--right');
      await page.goto(
        base +
          'desk.html' +
          (right ? '?field=v3_contested_ridge&side=0&start=920&seed=19000000&rival=balanced-v1' : ''),
      );
      await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
      await layouts('standing-live');
      await select('#standing-plan');
      await visible('#run-standing');
      await page.selectOption('#watch-reply', 'press');
      await page.selectOption('#watch-trigger', 'losses');
      await page.selectOption('#watch-sector', '2');
      await page.selectOption('#watch-seconds', '30');
      assert.match(await page.textContent('#standing-preview'), /right reports losses, press there/);
      assert.match(await page.textContent('#standing-preview'), /1:16/);
      await select('dialog [data-act=close]');
      assert.equal(await page.locator('.attempt').count(), 0);
      await select('#standing-plan');
      if (right) await page.selectOption('#watch-sector', '2');
      assert.match(
        await page.textContent('#standing-preview'),
        right ? /right reports pressure, reinforce it/ : /any command reports pressure, reinforce it/,
      );
      await layouts('conditional');
      await select('#run-standing');
      await visible('#battle:not([hidden]) #restore-orders');
      assert.match(await page.textContent('#mapclock'), right ? /1:26/ : /0:51/);
      assert.match(await page.textContent('#attempt-0'), right ? /Defeat · 0–120/ : /Victory · 120–107/);
      assert.match(await page.textContent('#attempt-1'), /Defeat · 0–120/);
      assert.match(await page.textContent('.testing'), right ? /3 more casualties/ : /47 fewer casualties/);
      assert.match(
        await page.textContent('.mail-log'),
        right ? /No legal match at 1:01/ : /Observed 0:47 → received 0:48 → reviewed 0:51/,
      );
      assert.match(await page.textContent('.mail-log'), right ? /Left Outriders/ : /Center Spears/);
      assert(await page.locator('#undo').isDisabled());
      await layouts('conditional-outcome');
      await select('.troop-report summary');
      const id = right ? '5' : '1';
      const scope = '[data-troops="' + id + '"]';
      const activity = await page.textContent(scope);
      assert.match(activity, right ? /Same 20 s/ : /Same 13.6 s/);
      assert.match(activity, right ? /Support shots\s*0\s*51/ : /Hits blunted\s*160/);
      await layouts('actions');
      for (const earlier of [1, 0]) {
        await select(scope + ' button[data-earlier="' + earlier + '"]');
        assert.match(
          await page.textContent('#legend'),
          earlier ? /Without standing order/ : /With standing order/,
        );
        assert.equal(await page.inputValue('#inspect'), id);
        assert.match(await page.textContent('#clock'), right ? /1:26/ : /0:51/);
      }
      await select('.troop-report summary');
      await select('#switch-attempt');
      assert.match(await page.textContent('#legend'), /Without standing order/);
      await select('.standing-work summary');
      await layouts('follow');
      await select('.standing-work [data-earlier="0"][data-id="' + (right ? 5 : 1) + '"]');
      assert.match(await page.textContent('#legend'), /With standing order/);
      assert.equal(await page.inputValue('#inspect'), right ? '5' : '1');
      await select('#attempt-1');
      await checked();
      const [dl] = await Promise.all([page.waitForEvent('download'), select('#share')]);
      const note = await readFile(await dl.path(), 'utf8');
      assert.match(note, /Without standing order/);
      assert.match(note, /With standing order/);
      assert.match(note, right ? /Execution at 1:26/ : /Execution at 0:51/);
      assert.match(note, /m closest/);
      assert.match(note, right ? /Support shots · 0 \/ 51/ : /Hits blunted · 160/);
      await select('#restore-orders');
      await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
      assert.equal(await page.isVisible('#transport'), false);
      assert.equal(
        await page.locator('.attempt,.pairOrders,.testing,.standing-work,.troop-report').count(),
        0,
      );
      assert.match(await page.textContent('#mapclock'), /0:46/);
      assert.equal(await page.locator('#inspect option').count(), 11);
      await checked();
      console.log(name, 'verified standing order', right ? 'right' : 'any');
      return;
    }
    if (args.includes('--balanced') || args.includes('--memory')) {
      await page.goto(
        base + 'desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000000&rival=balanced-v1',
      );
      await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
      assert.equal(await page.locator('#test-memory,.remember,.reply-lab').count(), 0);
      await select('#army-5');
      await visible('#army-5[aria-pressed=true]');
      await page.selectOption('#advance', 'end');
      await select('#send');
      await visible('#battle:not([hidden]) #base');
      assert.match(await page.textContent('.scores'), /1,043 casualties/);
      if (args.includes('--memory')) {
        assert.equal(await page.locator('#test-decision').count(), 0);
        await select('#test-memory');
        await visible('dialog[open] #which-memory');
        const options = await page.locator('#which-memory option').allTextContents();
        assert.equal(options.length, 8);
        const idx = options.indexOf('1:11 · Center commander');
        assert(idx >= 0);
        if (options.length > 1) await page.selectOption('#which-memory', String((idx + 1) % options.length));
        await page.selectOption('#which-memory', String(idx));
        await visible('#run-memory');
        assert.match(await page.textContent('#run-memory'), /Combine arms/);
        assert.match(await page.textContent('.remember'), /last decision at 0:51/);
        assert.deepEqual(await page.locator('.remember .recent tbody td').allTextContents(), [
          'Combine arms',
          'Hold near edge',
        ]);
        await layouts('one-choice');
        await select('.remember summary');
        assert.deepEqual(await page.locator('.remember details tbody th').allTextContents(), [
          '0:01',
          '0:41',
          '0:51',
        ]);
        assert.deepEqual(
          await page.locator('.remember details tbody td').allTextContents(),
          Array(3).fill('Combine arms'),
        );
        await layouts('one-history');
        await select('#run-memory');
        await visible('#battle:not([hidden]) #restore-pair');
        assert.match(await page.textContent('#attempt-0'), /120–105/);
        assert.match(await page.textContent('#attempt-1'), /87–120/);
        assert.match(await page.textContent('#mapclock'), /1:11/);
        assert.match(await page.textContent('.testing'), /213 fewer casualties and 93 fewer withdrawals/);
        assert.equal(await page.locator('#test-memory').count(), 0);
        await layouts('one-result');
        await select('#restore-pair');
        await visible('#battle:not([hidden]) #test-memory');
        assert.match(await page.textContent('.scores'), /1,043 casualties/);
        await select('#undo');
        await visible('#battle:not([hidden]) #army-5[aria-pressed=true]');
        assert.equal(await page.locator('#test-memory,.remember,.reply-lab').count(), 0);
        await checked();
        console.log(name, 'verified one-battle memory, replay and undo');
        return;
      }
      await select('#base');
      await visible('#battle:not([hidden]) #test-decision');
      await experiment(true);
      await select('#new');
      await select('[data-act="balanced"]');
      await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
      assert.match(page.url(), /rival=balanced-v1/);
      assert.equal(await page.locator('.reply-lab,.testing,.attempt').count(), 0);
      console.log(name, 'balanced passed');
      return;
    }
    if (quick || peek) await page.goto(base + 'desk.html');
    else {
      await page.goto(base + '?setup');
      await select('#battle-launcher[open] #launch-desk');
    }
    await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
    assert.equal(await page.locator('#mission').textContent(), 'Contested Ridge');
    assert.match(await page.textContent('#command'), /Right Outriders/);
    assert.match(await page.textContent('#command'), /0:43.85/);
    assert.equal(await page.locator('#options-army button').count(), 6);
    assert.equal(await page.locator('.tabs button').count(), 3);
    assert.equal(await page.locator('#transport').isVisible(), false);
    assert.equal(
      await page.evaluate(() => !!document.querySelector('.scores,.attempt,.pairOrders,.reply-lab,.testing')),
      false,
    );
    assert(
      await page.evaluate(() => {
        const cv = document.querySelector('canvas');
        return (
          new Set(
            cv
              .getContext('2d')
              .getImageData(0, 0, cv.width, cv.height)
              .data.filter((_, i) => i % 4 === 0),
          ).size > 60
        );
      }),
    );
    await layouts('opening');
    await select('#army-5');
    await visible('#army-5[aria-pressed=true]');
    assert.match(await page.textContent('#purpose'), /Center Spears/);
    assert.equal(await page.locator('.work li').count(), 3);
    await layouts('reinforce');
    if (peek) return;
    await select('#help');
    await visible('dialog[open]');
    await checked();
    await select('.close');
    await select('[data-act="reports"]');
    await visible('dialog[open]');
    assert.match(await page.textContent('#contents'), /0:45/);
    await checked();
    await select('.close');
    await select('#slot-1');
    await visible('#slot-1[aria-pressed=true]');
    await select('#slot-2');
    const auto = await page.inputValue('#tactic');
    const option = await page
      .locator('#tactic option')
      .evaluateAll((opts, v) => opts.find((o) => o.value !== v)?.value, auto);
    assert(option);
    await page.selectOption('#tactic', option);
    await page.waitForFunction(() => document.getElementById('slot-2').textContent.includes('*'));
    await page.selectOption('#inspect', '1');
    await visible('#metrics');
    await checked();
    await select('#extent');
    await select('#extent');
    await select('#extent');
    await select('#reset');
    await visible('#army-4[aria-pressed=true]');
    await select('#army-5');
    await visible('#army-5[aria-pressed=true]');
    if (!quick) {
      await select('#send');
      await visible('#battle:not([hidden]) .history');
      assert.match(await page.textContent('.history'), /3 orders accepted/);
      await checked();
      await select('[data-act="review"]');
      await visible('dialog[open]');
      assert.match(await page.textContent('#contents'), /Reserve Wardens/);
      await select('.close');
      await select('#undo');
      await visible('#battle:not([hidden]) #army-5[aria-pressed=true]');
      assert.equal(await page.locator('.history').count(), 0);
      await page.selectOption('#advance', 'end');
      await select('#send');
      await visible('#battle:not([hidden]) #base');
      assert.match(await page.textContent('#mission'), /Victory/);
      assert.match(await page.textContent('.scores'), /813 casualties/);
      assert.match(await page.textContent('.scores'), /982 casualties/);
      await layouts('win');
      await select('#base');
      await visible('#battle:not([hidden]) #attempt-0');
      assert.match(await page.textContent('#attempt-0'), /Defeat/);
      assert.match(await page.textContent('#attempt-0'), /0–120/);
      assert.match(await page.textContent('#attempt-1'), /120–100/);
      assert.match(await page.textContent('.pairOrders'), /Left Wardens/);
      await select('#moments [data-id="1420"]');
      assert.match(await page.textContent('#mapclock'), /1:11/);
      await select('#attempt-1');
      assert.match(await page.textContent('#mapclock'), /1:11/);
      assert.match(await page.textContent('.history'), /Reinforce right/);
      await select('#switch-attempt');
      assert.match(await page.textContent('.history'), /Protect right/);
      await select('#switch-attempt');
      assert.match(await page.textContent('.history'), /Reinforce right/);
      await select('#play');
      await page.waitForFunction(() => Number(document.getElementById('scrub').value) > 106);
      await select('#play');
      await page.selectOption('#inspect', '17');
      assert.match(await page.textContent('#metrics'), /Heavy cavalry/);
      await layouts('compare');
      const [download] = await Promise.all([page.waitForEvent('download'), select('#share')]);
      const text = await readFile(await download.path(), 'utf8');
      assert.match(text, /Left Wardens/);
      assert.match(text, /Previous/);
      assert.match(text, /Latest/);
      await experiment();
      await select('#another');
      await visible('#battle:not([hidden]) #army-4[aria-pressed=true]');
      assert.equal(await page.locator('.attempt,.pairOrders,.testing,#test-decision,.reply-lab').count(), 0);
      assert.equal(await page.locator('#transport').isVisible(), false);
      assert.equal(await page.locator('#inspect option').count(), 11);
    }
    await select('#new');
    await visible('#options[open]');
    await checked();
    assert(await page.isVisible('[data-act="balanced"]'));
    await page.selectOption('[name=field]', 'v3_mixed_crossing');
    await page.selectOption('[name=side]', '1');
    await page.selectOption('[name=start]', '20');
    await page.selectOption('[name=rival]', 'neural-v2');
    await page.fill('[name=seed]', '4567');
    await select('#choose [type=submit]');
    await visible('#battle:not([hidden]) #send');
    assert.match(await page.textContent('#mission'), /Mixed Crossing/);
    assert.match(await page.textContent('#mapclock'), /0:01/);
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.match(page.url(), /rival=neural-v2/);
    await layouts('crossing');
    await page.goto(base + 'desk.html?seed=0');
    await page.waitForSelector('#restart:not([hidden])');
    assert.match(await page.textContent('#detail'), /incomplete/);
    assert.deepEqual(issues, []);
    console.log(name, 'passed');
  } catch (e) {
    await shot('failed');
    throw e;
  } finally {
    await page.close();
  }
}
try {
  for (const engine of [chromium, webkit]) {
    const name = engine === chromium ? 'chromium' : 'webkit';
    if (
      (args.includes('--chromium') && name !== 'chromium') ||
      (args.includes('--webkit') && name !== 'webkit')
    )
      continue;
    const executablePath = engine === chromium ? process.env.CHROME_EXECUTABLE : process.env.WEBKIT_PATH;
    const browser = await engine.launch({
      ...(executablePath ? { executablePath } : {}),
      args:
        engine === chromium
          ? args.includes('--software-raster')
            ? ['--disable-gpu', '--disable-accelerated-2d-canvas']
            : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
          : [],
    });
    try {
      await run(browser, name);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((r) => site.httpServer.close(r));
}
