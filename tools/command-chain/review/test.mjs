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
          const pick = (id, value) => page.selectOption('#' + id, value);
          const count = async (total, wins) => {
            const headline = (await page.textContent('#matches .total')).replace(/\s+/g, ' ');
            if (!total) {
              assert.equal(headline, 'No games match these filters.');
              assert(await page.isDisabled('#csv'));
              assert.equal(await page.textContent('#matchDetails'), '');
              return;
            }
            const label = total.toLocaleString('en-US') + (total === 1 ? ' game' : ' games');
            assert(headline.startsWith(label + ' '), headline);
            if (wins != null) assert(headline.includes(' ' + wins + ' wins '), headline);
            assert.equal(await page.locator('.gameRow').count(), Math.min(8, total));
            assert.equal(await page.locator('.gameRow[aria-pressed=true]').count(), 1);
            assert(!(await page.isDisabled('#csv')));
            await check();
          };
          const open = async (selector) =>
            width < 700 ? page.locator(selector).tap() : page.locator(selector).click();
          const save = async (id, file) => {
            const [dl] = await Promise.all([page.waitForEvent('download'), press(id)]);
            assert.equal(dl.suggestedFilename(), file);
            assert.equal(await dl.failure(), null);
            return readFileSync(await dl.path(), 'utf8');
          };
          assert.deepEqual(
            await page
              .locator('.trails a')
              .evaluateAll((links) => links.filter((l) => l.target === '_blank').map((l) => l.href)),
            [
              'https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v4&contest=points&mission=v3_contested_ridge&seed=18100002&generals=disciplined-v1.daring-v1&view=map&group=side1_5',
              'https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?setup',
              'https://battlelab-v3-playtest.edvaisman.chatgpt.site/ridge-orders.html',
            ],
          );
          assert.equal(await page.locator('#primary [data-link]').count(), 9);
          assert.equal(await page.inputValue('#study'), 'primary-both');
          await count(200, 143);
          assert.match(await page.textContent('#score'), /71\.5/);
          assert(!/undefined|NaN|\[object Object\]/.test(await page.textContent('#evaluation')));
          await open('#primary [data-link="primary-general"]');
          assert.equal(await page.inputValue('#field'), 'v3_district');
          await count(200, 144);
          await pick('study', 'primary-both');
          await pick('seat', '0');
          await count(100, 69);
          await pick('seat', '1');
          await count(100, 74);
          await pick('seat', 'all');
          await page.fill('#find', '30000003');
          await count(2, 1);
          await open('.gameRow[data-result="1"]');
          assert.match(await page.textContent('#matchDetails'), /30000003 \/ seat 1/);
          assert.match(await page.textContent('#matchDetails'), /Market District · Loss/);
          const digest = await page.locator('#matchDetails .finger code').allTextContents();
          assert.equal(digest.length, 2);
          if (width === 1280) {
            const csv = await save('csv', 'BattleLab-2-games.csv');
            const lines = csv.trimEnd().split('\r\n');
            assert.equal(lines.length, 3);
            assert.match(lines[0], /^"comparison","board","seed","seat"/);
            for (const [i, result] of ['Win', 'Loss'].entries()) {
              assert(lines[i + 1].startsWith('"primary-both","v3_district",30000003,' + i + ','));
              assert(lines[i + 1].includes('"' + result + '"'));
              assert(lines[i + 1].includes('"' + digest[1] + '"'));
            }
            assert(lines[2].includes('"' + digest[0] + '"'));
            const output = JSON.parse(await save('resultsFile', 'BattleLab-command-results.json'));
            assert.equal(output.log.length, 7568);
            assert.equal(output.logFields.length, 18);
            assert.equal(output.summary.games, 5888);
            assert.equal(output.retask.games, 1680);
            assert.equal(output.summary.primary.wins, 143);
            assert.equal(output.direct.supplemental, true);
            assert.equal(output.direct.games, 200);
            assert.equal(output.direct.rows.length, 200);
            assert.equal(output.repeatedBells, 400);
            const own = output.log.filter((r) => r[0] === 'transfer-rules' && r[1] === 'v3_district');
            const common = output.log.filter((r) => r[0] === 'primary-both');
            for (const [i, t] of output.direct.rows.entries()) {
              assert.deepEqual(
                [t.seed, t.seat, t.free.digest, t.common],
                [own[i][2], own[i][3], own[i][14], common[i][15]],
              );
            }
            assert.equal(
              output.schedule.weights.selected,
              '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd',
            );
            const starts = new Set();
            for (const row of output.log) {
              assert.equal(row.length, output.logFields.length);
              assert.equal(row[10], row[17].length);
              const id = row.slice(0, 4).join('/');
              assert(!starts.has(id));
              starts.add(id);
              if (id === 'primary-both/v3_district/30000003/1') assert.deepEqual(row.slice(14, 16), digest);
            }
            assert.equal(starts.size, 7568);
          }
          await pick('outcome', 'Draw');
          await count(0);
          await press('clear');
          await count(7568);
          assert(await page.isDisabled('#old'));
          const before = await page.textContent('.gameRow:first-of-type');
          await press('new');
          assert.equal(await page.textContent('#which'), '2 / 946');
          assert.notEqual(await page.textContent('.gameRow:first-of-type'), before);
          await press('old');
          assert.equal(await page.textContent('.gameRow:first-of-type'), before);
          if (!(await page.isVisible('#lateOnly'))) await open('details:has(#lateOnly) > summary');
          await press('lateOnly');
          assert.equal(await page.inputValue('#shift'), 'late');
          const late = await page.evaluate(
            () =>
              dataset.report.log.filter(
                (r) =>
                  ['primary-both', 'transfer-fair', 'field-both'].includes(r[0]) &&
                  r[17].some((m) => m.startInside === 0 && r[5] - m.tick < 20),
              ).length,
          );
          assert(late > 0);
          await count(late);
          await page.locator('#games').evaluate((e) => e.scrollIntoView({ block: 'start' }));
          await image('late');
          assert.equal(await page.locator('#corrected [href*="/matchups.html"]').count(), 6);
          const trails = await page
            .locator('#corrected tbody a')
            .evaluateAll((links) => links.map((l) => l.href));
          assert.equal(new Set(trails).size, 6);
          for (const url of trails) {
            const u = new URL(url);
            assert.equal(u.pathname, '/matchups.html');
            assert.equal(u.searchParams.get('seed'), '31000000');
            assert.equal(u.searchParams.get('field'), 'profiles-v4');
            assert.equal(u.searchParams.get('view'), 'map');
          }
          await page.locator('#corrected').evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await image('corrected');
          assert.deepEqual(await page.locator('#distance tr:last-child td').allTextContents(), [
            '161',
            '157',
            '0',
            '0',
            '114',
            '0',
          ]);
          await press('farOnly');
          assert.equal(await page.inputValue('#shift'), 'far');
          assert.equal(await page.inputValue('#study'), 'primary-both');
          assert.match(await page.textContent('#matchDetails'), /Nearest/);
          await count(118);
          assert.match(await page.textContent('#primary'), /659 new orders in 131 games/);
          assert.equal(await page.inputValue('#opponent'), 'rules');
          await page.locator('#direct').evaluate((e) => e.scrollIntoView({ block: 'start' }));
          await image('direct');
          const turns = await page.evaluate(() => {
            const element = (id) => document.getElementById(id);
            const pick = (id, key) => {
              element(id).value = String(key);
              element(id).dispatchEvent(new Event('change'));
            };
            const seen = [];
            for (const key of [0, 1, -1]) {
              pick('directFilter', key);
              for (const option of element('directStart').options) {
                pick('directStart', option.value);
                const i = Number(option.value);
                const x = dataset.report.direct.rows[i];
                const screen = element('directGame').textContent;
                if (
                  Math.sign(x.release.result - x.free.result) !== key ||
                  ![x.common, x.free.digest, x.release.digest].every((v) => screen.includes(v))
                )
                  throw Error('Comparison mismatch');
                seen.push(i);
              }
            }
            pick('directFilter', 'all');
            pick('directStart', 0);
            return seen.sort((a, b) => a - b);
          });
          assert.deepEqual(
            turns,
            Array.from({ length: 200 }, (_, i) => i),
          );
          for (const rival of ['v1', 'rules', 'fair']) {
            await pick('opponent', rival);
            const list = '#ordinary [data-link="transfer-' + rival + '"]';
            assert.equal(await page.locator(list).count(), 5);
            const details = page.locator('#ordinary tbody tr');
            assert.equal(await details.count(), 5);
            assert.equal(
              await details.nth(2).locator('td').first().textContent(),
              (rival === 'rules' ? 197 : 0) + ' / 200',
            );
            assert.equal(
              await details.nth(3).locator('td').first().textContent(),
              (rival === 'rules' ? 198 : 0) + ' / 200',
            );
            await open(list + '[data-map="v3_district"]');
            assert.equal(await page.inputValue('#study'), 'transfer-' + rival);
            assert.equal(await page.inputValue('#field'), 'v3_district');
            await count(200);
          }
          await pick('study', 'primary-both');
          await count(200, 143);
          await check();
          // Validate every three-way link with its underlying records, including no-ops.
          const inspection = await page.evaluate(() => {
            const e = (id) => document.getElementById(id);
            const select = (id, value) => {
              e(id).value = String(value);
              e(id).dispatchEvent(new Event('change'));
            };
            const { regroup, log } = dataset.report;
            let visited = 0,
              helped = 0,
              hurt = 0,
              unchanged = 0,
              none = 0,
              multiple = 0;
            const subsets = new Set();
            for (const board of ['v3_district', 'peer']) {
              select('moveBoard', board);
              for (const mode of ['rules', 'selected']) {
                select('moveMode', mode);
                const tests = regroup.filter(
                  (t) => log[t.row][1] === board && log[t.row][0] === 'shifts-' + mode + '-normal',
                );
                if (tests.length !== (board === 'peer' ? 80 : 200)) throw Error('Wrong number of starters');
                for (const name of ['gain', 'loss', 'same', 'none']) {
                  select('moveFilter', name);
                  const cases = tests.filter((t) => {
                    const value = (r) => (r[4] === 2 ? 0.5 : Number(r[4] === r[3]));
                    const delta = value(log[t.row]) - value(log[t.row + 1]);
                    return name === (!t.proposal ? 'none' : delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'same');
                  });
                  if (cases.length !== e('moveStart').options.length) throw Error('Wrong outcome filter');
                  if (!cases.length && (!e('moveStart').disabled || e('moveStory').querySelector('button')))
                    throw Error('Stale result');
                  for (const item of cases) {
                    select('moveStart', item.row);
                    const first = log[item.row];
                    const selection = e('moveStart').selectedOptions[0].textContent;
                    if (!selection.startsWith(String(first[2]))) throw Error('Wrong proposal selected');
                    if (subsets.has(item.row)) throw Error('Reused case');
                    subsets.add(item.row);
                    const detail = e('moveStory').textContent;
                    if (/undefined|NaN|\[object Object\]/.test(detail)) throw Error('Bad outcome rendering');
                    if (e('moveStory').querySelectorAll('.armCard').length !== 3)
                      throw Error('Missing comparison');
                    if (
                      e('moveStory').querySelectorAll('.journeyCase').length !== (item.proposal?.count ?? 0)
                    )
                      throw Error('Missing handoff');
                    if (
                      item.proposal &&
                      (!detail.includes(item.proposal.before) ||
                        !detail.includes(item.proposal.transition) ||
                        !detail.includes(item.proposal.input))
                    )
                      throw Error('Missing common decision proof');
                    if (!item.proposal && !detail.includes('identical final state'))
                      throw Error('Missing null control');
                    if (item.proposal?.count > 1) multiple++;
                    for (const [i, score] of item.scores.entries()) {
                      const record = log[item.row + i];
                      const text = e('moveStory').querySelectorAll('.armCard')[i].textContent;
                      if (score && !text.includes(score[record[3]] + '–' + score[1 - record[3]]))
                        throw Error('Score reversed');
                    }
                    visited++;
                  }
                  if (name === 'gain') helped += cases.length;
                  if (name === 'loss') hurt += cases.length;
                  if (name === 'same') unchanged += cases.length;
                  if (name === 'none') none += cases.length;
                }
                select('moveFilter', 'any');
              }
            }
            select('moveBoard', 'v3_district');
            select('moveMode', 'rules');
            return { visited, helped, hurt, unchanged, none, multiple };
          });
          assert.equal(inspection.visited, 560);
          assert(
            inspection.helped &&
              inspection.hurt &&
              inspection.unchanged &&
              inspection.none &&
              inspection.multiple,
          );
          await page.selectOption('#moveStart', { index: 0 });
          await page.locator('#regroup').evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await image('regroup');
          await check();
          await page.selectOption('#moveFilter', 'any');
          await page.selectOption('#moveMode', 'selected');
          await page.selectOption('#moveStart', { index: 0 });
          assert.equal(await page.inputValue('#moveUnit'), 'side0_3');
          assert.equal(await page.locator('#moveUnit option').count(), 2);
          assert.equal(await page.locator('.recipient').count(), 3);
          await page.locator('#moveAt').click();
          assert.equal(await page.textContent('#moveClock'), '2:45 · tick 3300');
          assert.deepEqual(
            await page.locator('#memberProgress tbody tr').first().locator('td').allTextContents(),
            ['Square D', '24.7 m', '8', '17', '0', '0'],
          );
          await page.locator('.memberBox').evaluate((el) => el.scrollIntoView({ block: 'start' }));
          assert(
            await page.evaluate(() => {
              const tables = [...document.querySelectorAll('.tableBox table.stack')];
              const visible = tables.filter((table) => table.offsetWidth);
              return (
                visible.length >= 5 &&
                visible.every((table) => {
                  const box = table.parentElement;
                  return (
                    box.scrollWidth <= box.clientWidth + 1 &&
                    [...table.querySelectorAll('tbody td')].every(
                      (cell) =>
                        cell.dataset.label &&
                        cell.scrollWidth <= cell.clientWidth + 1 &&
                        (innerWidth > 790 || getComputedStyle(cell, '::before').content !== 'none'),
                    )
                  );
                })
              );
            }),
            'All transfer and outcome values must fit their labelled cells',
          );
          await image('transfer-handoff');
          await page.selectOption('#moveUnit', 'side0_4');
          assert.equal(await page.textContent('#moveClock'), '2:45 · tick 3300');
          assert.equal(await page.locator('#moveAt').count(), 0);
          await page.locator('#moveBack').click();
          assert.equal(await page.textContent('#moveClock'), '2:26 · tick 2920');
          assert((await page.textContent('#memberProgress')).includes('247.5 m'));
          await page.locator('#moveAhead').click();
          assert.equal(await page.textContent('#moveClock'), '2:46 · tick 3320');
          for (const [choice, unit, score, path] of [
            ['gain', 'side0_5', '480–425', ['Square A', '170.7 m', '0', '11', '3', '0']],
            ['loss', 'side0_11', '467–480', ['Square D', '223.3 m', '0', '37', '12', '2']],
          ]) {
            await press('show-' + choice);
            assert.equal(await page.inputValue('#moveUnit'), unit);
            assert((await page.textContent('#moveStory')).includes(score));
            assert.deepEqual(
              await page.locator('#memberProgress tbody tr').first().locator('td').allTextContents(),
              path,
            );
            assert.equal(await page.locator('#moveAt').count(), 0);
          }
          await press('show-same');
          assert.equal(await page.inputValue('#moveUnit'), 'side0_3');
          await page.selectOption('#moveStart', { index: 1 });
          assert.equal(await page.locator('#moveUnit').count(), 0);
          assert((await page.textContent('#moveStory')).includes('identical final state'));
          await page.selectOption('#moveMode', 'rules');
          await page.selectOption('#moveStart', { index: 0 });
          await page.locator('#moveAt').click();
          assert.equal(await page.textContent('#moveClock'), '2:14.10 · tick 2682');
          assert.deepEqual(
            await page.locator('#memberProgress tbody tr').first().locator('td').allTextContents(),
            ['Square D', '24.7 m', '8', '36', '72', '18'],
          );
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          const drill = page.locator('#regroup [data-view="1"]');
          if (width < 700) await drill.tap();
          else await drill.click();
          assert.equal(await page.inputValue('#study'), 'shifts-rules-first');
          assert.equal(await page.inputValue('#find'), '32000000');
          assert.equal(await page.inputValue('#seat'), '0');
          assert.match(await page.textContent('#matchDetails'), /32000000 \/ seat 0/);
          await count(1);
          await pick('study', 'primary-both');
          await page.fill('#find', '');
          await pick('seat', 'all');
          await count(200, 143);
          console.log(
            'Checked',
            inspection.visited,
            'three-way transfer comparisons,',
            inspection.none,
            'without a proposal',
          );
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
