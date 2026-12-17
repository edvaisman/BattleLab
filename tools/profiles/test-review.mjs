import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [file, note] = process.argv.slice(2);
const download = pathToFileURL(resolve(file)).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({
    executablePath: engine === chromium ? process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH,
  });
  try {
    for (const mobile of [false, true]) {
      const id = engine.name() + (mobile ? '-mobile' : '-desktop');
      const p = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1320, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
      });
      const url = engine === webkit ? download : 'http://127.0.0.1:4289/report.html';
      if (engine === chromium)
        await p.route(url, (route) =>
          route.fulfill({ path: resolve(file), contentType: 'text/html; charset=utf-8' }),
        );
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('request', (r) => {
        if (/^https?:/.test(r.url()) && r.url() !== url) errors.push(r.url());
      });
      p.setDefaultTimeout(18000);
      try {
        await p.goto(url);
        assert.deepEqual(errors, []);
        const press = async (selector) => (mobile ? p.locator(selector).tap() : p.locator(selector).click());
        await p.locator('#jumps button').first().waitFor();
        assert.match(await p.textContent('#orders'), /saw contact at 676/);
        assert.match(await p.textContent('#when'), /720/);
        if (note) await p.screenshot({ path: note + '-' + id + '.png' });
        await press('#jumps button:nth-child(3)');
        assert.match(await p.textContent('#orders'), /Entry 842/);
        assert.equal(await p.inputValue('#unit'), '13');
        await press('#next');
        assert.match(await p.textContent('#when'), /920/);
        await press('#prev');
        await press('.summary summary');
        await press('#copy');
        await p.waitForFunction(() => document.querySelector('#copied').textContent);
        assert.equal(JSON.parse(await p.inputValue('#copydata')).seed, 18100000);
        const count = await p.evaluate(() => {
          const q = (id) => document.getElementById(id);
          const list = Array.from(q('results').querySelectorAll('button'));
          if (![12, 86].includes(list.length)) throw Error('Wrong game count');
          const unique = new Set();
          for (const b of list) {
            b.click();
            const g = JSON.parse(q('copydata').value),
              link = new URL(q('play').href);
            if (
              link.searchParams.get('mission') !== g.id ||
              link.searchParams.get('field') !== g.mission.commandRules ||
              +link.searchParams.get('seed') !== g.seed ||
              link.searchParams.get('generals') !== g.mission.generals.join('.')
            )
              throw Error('Launch mismatch');
            const live = new URL(q('live').href);
            if (live.searchParams.get('view') !== 'map') throw Error('Missing map option');
            live.searchParams.delete('view');
            const selected = +q('unit').value;
            if (selected >= 0 && live.searchParams.get('group') !== g.formations[selected].id)
              throw Error('Map did not select the same formation');
            live.searchParams.delete('group');
            if (live.href !== link.href) throw Error('Expected the same battle in both views');
            unique.add(q('play').href);
            q('time').value = q('time').max;
            q('time').dispatchEvent(new Event('input'));
            if (!q('next').disabled) throw Error('Missing terminal review');
            if (q('map').innerHTML.includes('NaN') || q('orders').textContent.includes('undefined'))
              throw Error('Missing state');
          }
          return unique.size;
        });
        assert.equal(count, await p.locator('#results button').count());
        if (count === 86) {
          assert(await p.isVisible('#jump-compare'));
          assert(!/\b1 draws\b/.test(await p.textContent('#league-text')));
          const tested = await p.evaluate(() => {
            const data = JSON.parse(document.getElementById('report').textContent);
            const e = (id) => document.getElementById(id);
            const tests = Object.values(data.contrasts);
            const actions = [...e('contrasts').querySelectorAll('button')];
            if (tests.length !== 5 || actions.length !== 10) throw Error('Missing profile comparisons');
            tests.forEach((c, i) => {
              const [a, b] = c.branches;
              const check = (v, t) => {
                const g = JSON.parse(e('copydata').value);
                if (
                  g.seed !== c.seed ||
                  g.mission.generals[c.seat] !== v.mode + '-v1' ||
                  +e('unit').value !== c.unit
                )
                  throw Error('Wrong match or formation');
                if (e('compare-panel').hidden || !e('when').textContent.endsWith('Tick ' + t))
                  throw Error('Wrong comparison tick');
                if (new URL(e('live').href).searchParams.get('group') !== g.formations[c.unit].id)
                  throw Error('Wrong live map target');
                if (e('map').innerHTML.includes('NaN') || e('compare-note').textContent.includes('undefined'))
                  throw Error('Incomplete comparison');
                if (e('compare-note').querySelectorAll('b').length !== 2)
                  throw Error('Both roles must be visible');
                if (!!e('other-position') !== (t === c.at)) throw Error('Wrong position cue');
              };
              actions[i * 2].click();
              check(a, c.tick);
              e('compare-time').click();
              check(a, c.at);
              e('compare-swap').click();
              check(b, c.at);
              e('compare-time').click();
              check(b, c.tick);
              e('compare-end').click();
              if (!e('compare-panel').hidden || e('other-position')) throw Error('Stale comparison');
              actions[i * 2 + 1].click();
              check(b, c.tick);
            });
            return tests.length;
          });
          assert.equal(tested, 5);
          await press('#compare-time');
          await p.locator('#compare-panel').evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await p.screenshot({ path: note + '-' + id + '-contrast.png' });
          await press('#compare-end');
        }
        if (await p.isVisible('#wing-audit')) {
          assert.match(await p.textContent('#wing-audit'), /1,600 of 1,600/);
          assert.match(await p.textContent('#ownership'), /213 direct transfers/);
          await p.getByRole('button', { name: 'Last sample', exact: true }).click();
          assert.match(await p.textContent('#event'), /122.0 seconds/);
          assert.equal(await p.inputValue('#unit'), '12');
          await p.getByRole('button', { name: 'Inspect last order', exact: true }).click();
          assert.match(await p.textContent('#event'), /0.37 m/);
          assert.equal(await p.inputValue('#unit'), '19');
          assert((await p.textContent('#when')).endsWith('Tick 6020'));
        }
        if (await p.isVisible('#reaction')) {
          assert(!/undefined|NaN/.test(await p.textContent('#responses')));
          const target = p.locator('#responses button').first();
          if (await target.count()) {
            await target.click();
            assert.equal(await p.locator('#jumps button[aria-pressed=true]').textContent(), 'Later orders');
            const v = JSON.parse(await p.inputValue('#copydata'));
            assert.equal(v.seed, 18100002);
            if (v.mission.commandRules === 'profiles-v4') {
              assert.match(await p.textContent('#event'), /278 more shots and 48 more kills/);
              assert.equal(await p.inputValue('#unit'), '14');
              assert.equal(
                new URL(await p.getAttribute('#live', 'href')).searchParams.get('group'),
                'side1_5',
              );
            }
          }
        }
        await p.selectOption('#field', 'v3_mixed_crossing');
        assert.match(await p.textContent('#losses'), /1,500/);
        await p.selectOption('#field', 'v3_banner_250');
        assert.match(await p.textContent('#losses'), /250 vs 40/);
        if (await p.locator('#cases button').count()) {
          await press('#cases button >> nth=0');
          assert.equal(await p.inputValue('#field'), 'v3_contested_ridge');
          assert.notEqual(await p.inputValue('#unit'), '-1');
          await press('#cases button >> nth=1');
          assert(!/undefined|NaN/.test(await p.textContent('#event')));
        }
        const checks = await p.evaluate(() => {
          const data = JSON.parse(document.getElementById('report').textContent);
          return { scopes: data.withdrawal.map((x) => x.scope), missed: data.aggregate.revisions?.missed };
        });
        if (checks.missed) {
          assert.match(await p.innerText('#revisions'), new RegExp('Of ' + checks.missed + ' missed moves'));
        }
        assert.equal(await p.isVisible('#withdrawal'), checks.scopes.length > 0);
        for (const scope of checks.scopes) {
          await p.selectOption('#scope', scope);
          for (const horizon of ['480', '240']) {
            await p.selectOption('#horizon', horizon);
            assert.match(
              await p.textContent('#window-summary'),
              new RegExp('full ' + Number(horizon) / 20 + ' seconds'),
            );
            assert.equal(await p.locator('#window-cases article').count(), 2);
            for (const k of ['far', 'near']) {
              await p.selectOption('#range', k);
              assert.equal(await p.locator('#window-cases article').count(), 1);
              assert(!/undefined|NaN/.test(await p.textContent('#withdrawal')));
            }
            await p.selectOption('#range', 'all');
            assert.equal(await p.locator('#window-stats tbody tr').count(), 5);
            assert(!/undefined|NaN/.test(await p.textContent('#withdrawal')));
            if (scope === 'single') assert.match(await p.innerText('#window-summary'), /Only the line/);
          }
        }
        if (count === 86) {
          assert.equal(await p.locator('#contrasts button').count(), 10);
          await press('#contrasts button:last-child >> nth=0');
          assert.equal(await p.inputValue('#field'), 'v3_contested_ridge');
        }
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
        if ((await p.locator('#responses button').count()) === 2) {
          await p.goto('about:blank');
          await p.goto(url + '#counterplay');
          assert.equal(JSON.parse(await p.inputValue('#copydata')).seed, 18100002);
          assert.match(await p.textContent('#event'), /order/);
          assert.equal(await p.locator('#jumps button[aria-pressed=true]').textContent(), 'Later orders');
          assert(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
          if (note) await p.screenshot({ path: note + '-' + id + '-response.png' });
        }
        assert.deepEqual(errors, []);
        console.log(
          id,
          count,
          'links and final reviews, next, back, copy, transfers, width, no external requests',
        );
      } catch (e) {
        console.error(id, errors);
        if (note) await p.screenshot({ path: note + '-' + id + '-error.png' });
        throw e;
      } finally {
        await p.close();
      }
    }
  } finally {
    await browser.close();
  }
}
