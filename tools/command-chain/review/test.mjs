import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { join } from 'node:path';
import { readFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const path = process.argv[2],
  draft = process.argv.includes('--draft');
const dir = process.env.V3_CAPTURES;
if (dir) mkdirSync(dir, { recursive: true });
for (const engine of draft ? [chromium] : [chromium, webkit]) {
  const tag = engine === chromium ? 'chromium' : 'webkit';
  const browser = await engine.launch({
    executablePath: engine === chromium ? process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH,
    args: engine === chromium ? ['--disable-gpu'] : [],
  });
  try {
    for (const width of draft ? [1280, 390] : [320, 390, 768, 1280]) {
      const page = await browser.newPage({
        viewport: { width, height: 1040 },
        hasTouch: width < 700,
        acceptDownloads: true,
      });
      const errors = [];
      page.setDefaultTimeout(60000);
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text().slice(0, 170));
      });
      page.on('request', (r) => {
        if (!r.url().startsWith('file:') && !r.url().startsWith('blob:'))
          errors.push('external ' + r.url().slice(0, 42));
      });
      const check = async () => {
        assert.deepEqual(errors, []);
        assert.equal(await page.locator('#failure').textContent(), '');
        assert(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          'Overflow at ' + width,
        );
      };
      const press = async (id) =>
        width < 700 ? page.locator('#' + id).tap() : page.locator('#' + id).click();
      const image = async (name) =>
        dir && page.screenshot({ path: join(dir, tag + '-' + width + '-' + name + '.png') });
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async () => {
              throw Error('Blocked');
            },
          },
        });
      });
      await page.setContent(readFileSync(path, 'utf8'));
      try {
        await page.waitForFunction(
          () =>
            !!document.querySelector('#proof').textContent ||
            !!document.querySelector('#failure').textContent,
        );
        await check();
        await image('case');
        const hasData = await page.evaluate(() => !!document.querySelector('#score'));
        const verifyStart = async () => {
          const a = await page.getAttribute('#play-start', 'href');
          assert(a && a.startsWith('https://battlelab-v3-playtest.edvaisman.chatgpt.site/command.html?'));
          const link = new URL(a);
          await press('copy');
          await page.waitForSelector('#manual:visible');
          const data = await page.inputValue('#manual');
          const saved = JSON.parse(data);
          assert.equal(link.searchParams.get('seed'), String(saved.seed));
          assert.equal(link.searchParams.get('generals'), saved.mission.generals.join('.'));
          assert.equal(
            await page.locator('#manual').evaluate((e) => e.selectionEnd - e.selectionStart),
            data.length,
          );
          await check();
          return data;
        };
        await verifyStart();
        const first = await page.inputValue('#time'),
          selected = await page.inputValue('#unit');
        if ((await page.locator('#eventProof button').count()) > 1) {
          const next = page.locator('#eventProof button').nth(1);
          const event = Number(await next.getAttribute('data-time'));
          await next.click();
          const tick = Number((await page.textContent('#clock')).replace('Tick ', ''));
          assert(tick >= event && tick - event < 20);
          await page.locator('#eventProof button').first().click();
          await check();
        }
        await page.locator('#time').evaluate((n, x) => {
          n.value = x;
          n.dispatchEvent(new Event('input'));
        }, first);
        await press('prev');
        assert(+(await page.inputValue('#time')) < +first);
        await press('next');
        assert.equal(await page.inputValue('#time'), first);
        await page.locator('#actors summary').click();
        await check();
        assert((await page.textContent('#details')).length > 24);
        await press('zoom');
        assert.equal(await page.textContent('#zoom'), 'Fit all');
        await press('play');
        await page.waitForFunction((n) => document.querySelector('#time').value > +n, first);
        if ((await page.textContent('#play')) === 'Pause') await press('play');
        await page.selectOption('#unit', selected === '0' ? '1' : '0');
        await check();
        const n = await page.locator('#board option').count();
        assert.equal(n, 6);
        for (let i = 1; i < (draft ? 2 : n); i++) {
          const old = await page.textContent('#proof');
          await page.selectOption('#board', String(i));
          await page.waitForFunction(
            (v) =>
              document.querySelector('#proof').textContent !== v ||
              document.querySelector('#failure').textContent,
            old,
          );
          await check();
          assert(await page.isHidden('#manual'));
          await verifyStart();
          await page.locator('#watch').scrollIntoViewIfNeeded();
          if (i === 1 || i === 3) await image('case-' + i);
        }
        if (width === 1280 && tag === 'chromium') {
          const [dl] = await Promise.all([page.waitForEvent('download'), press('save')]);
          const data = readFileSync(await dl.path());
          const scenario = JSON.parse(data);
          assert.equal(scenario.seed, 17450000);
          assert.equal(data.toString(), await page.inputValue('#manual'));
          console.log('Saved', dl.suggestedFilename(), createHash('sha256').update(data).digest('hex'));
        }
        if (await page.locator('#commanders').count()) {
          await page.waitForFunction(
            () =>
              document.querySelector('#switchClock').textContent.length > 0 ||
              document.querySelector('#failure').textContent,
          );
          await check();
          const at = async (id, expected) => assert.equal(await page.textContent('#' + id), expected);
          const select = async (id, value) => page.selectOption('#' + id, value);
          const position = async (id) =>
            page.locator('#' + id).evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await at('switchClock', '0:26');
          await at('switchCount', '200 of 200 starts');
          assert.equal(await page.locator('#switchUnit option').count(), 5);
          assert.equal(await page.inputValue('#switchUnit'), '5');
          assert.equal(await page.locator('#trainedStatus .duelOrder').textContent(), 'Sweep');
          assert.equal(await page.locator('#scriptedStatus .duelOrder').textContent(), 'Hold near edge');
          await position('commanders');
          await image('comparison');
          await press('switchLater');
          await at('switchClock', '1:16');
          const stats = async (version) =>
            page.locator('#' + version + 'Status .duelStats b').allTextContents();
          assert.deepEqual(await stats('trained'), ['24', '122', '31']);
          assert.deepEqual(await stats('scripted'), ['24', '73', '19']);
          const pictures = () =>
            page.evaluate(() =>
              ['trainedMap', 'scriptedMap'].map((k) => document.querySelector('#' + k).toDataURL()),
            );
          const [left, right] = await pictures();
          assert(left.length > 300 && right.length > 300 && left !== right);
          await select('switchSeat', '1');
          await at('switchClock', '1:16');
          assert.equal(await page.inputValue('#switchUnit'), '25');
          assert.deepEqual(await stats('trained'), ['21', '59', '10']);
          assert.deepEqual(await stats('scripted'), ['29', '183', '42']);
          await position('commanders');
          await image('comparison-later');
          await press('switchEnd');
          await at('trainedPoints', 'Loss 298–437');
          await at('scriptedPoints', 'Win 480–415');
          await select('switchSeat', '0');
          await at('trainedPoints', 'Win 480–295');
          await at('scriptedPoints', 'Loss 168–480');
          await select('switchUnit', '19');
          await press('switchFirst');
          assert.equal(await page.locator('#trainedStatus .duelOrder').textContent(), 'Take ground');
          await page.locator('#switchTime').evaluate((el) => {
            el.value = '10';
            el.dispatchEvent(new Event('input'));
          });
          await at('switchClock', '0:10');
          await page.locator('#switchTime').evaluate((el) => {
            el.value = '1';
            el.dispatchEvent(new Event('input'));
          });
          await select('switchSeat', '1');
          await at('switchClock', '0:01');
          await page.locator('.duelRows summary').click();
          for (const [value, n] of [
            ['trained', 33],
            ['scripted', 34],
            ['same', 133],
            ['all', 200],
          ]) {
            await select('switchFilter', value);
            assert.equal(await page.locator('#switchTable tr').count(), n);
            await at('switchCount', n + ' of 200 starts');
          }
          await page.fill('#switchSeed', '30000003');
          await at('switchCount', '2 of 200 starts');
          assert.equal(await page.locator('.duelFocus').count(), 2);
          await select('switchFilter', 'scripted');
          assert((await page.textContent('#switchTable')).includes('480–415'));
          await select('switchFilter', 'same');
          await at('switchCount', '0 of 200 starts');
          await page.locator('.duelRows summary').click();
          await check();
        }
        if (hasData) {
          for (const id of ['score', 'boards', 'learning', 'games']) {
            await page.locator('#' + id).evaluate((e) => e.scrollIntoView({ block: 'start' }));
            await image(id);
            await check();
          }
        }
        console.log(tag, width, hasData, n, 'replays', first, await page.textContent('#proof'));
      } catch (e) {
        console.error(tag, width, errors, (await page.locator('#failure').textContent()).slice(0, 120));
        await image('issue');
        throw e;
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
