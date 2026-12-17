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
        if (count === 86) {
          assert.equal(await p.locator('#contrasts button').count(), 10);
          await press('#contrasts button:last-child >> nth=0');
          assert.equal(await p.inputValue('#field'), 'v3_contested_ridge');
        }
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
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
