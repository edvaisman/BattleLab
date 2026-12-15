// Run after pnpm v3:build. Test the shipped Worker script with a real
// transport, automatic save, seek, branch and replacement in each engine.
// Only the verification page gets the local headless core.
import { resolve } from 'node:path';
import { writeFile, readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { preview, build, loadConfigFromFile } from 'vite';
import { missionVariant, getPresetById, validateScenario } from '@battlelab/scenario-schema';
const fixture = JSON.parse(await readFile('benchmarks/v3/diagnostics/space/classic9.json', 'utf8'));
const expected = fixture.summary,
  final = fixture.pictures.at(-1);
const loaded = await loadConfigFromFile({ command: 'build', mode: 'candidate' }, 'apps/web/vite.config.ts');
const built = await build({
  configFile: false,
  resolve: loaded.config.resolve,
  logLevel: 'error',
  build: {
    write: false,
    target: 'es2022',
    lib: { entry: resolve('packages/simulation-core/src/index.ts'), name: 'sim', formats: ['iife'] },
  },
});
const code = (Array.isArray(built) ? built[0] : built).output[0].code;
const s = missionVariant(getPresetById('siege_10k'));
s.mission.revision = 7;
const scene = validateScenario(s).value;
const dist = resolve(process.env.V3_DIST ?? 'apps/web/dist');
const workers = (await readdir(resolve(dist, 'assets'))).filter((x) => /^playback.worker-.*\.js$/.test(x));
assert.equal(workers.length, 1, 'Need a single production Worker bundle');
const [worker] = workers;
// Serve the actual bundle locally so that both engines load the worker in
// exactly the same way as in the application, including its subpath.
const url = 'http://127.0.0.1:4199/BattleLab/';
async function test(engine) {
  const name = engine.name(),
    browser = await engine.launch({
      executablePath: name === 'webkit' ? process.env.WEBKIT_PATH : process.env.CHROMIUM_PATH,
    });
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on('console', (m) => console.log(name, m.text()));
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route(url + 'check.html', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Check</title>' }),
    );

    await p.goto(url + 'check.html');
    await p.addScriptTag({ content: code });
    const answer = await p.evaluate(
      ({ url, scene }) =>
        new Promise((resolve, reject) => {
          let generation = 1,
            w,
            last = 0,
            tick = 0,
            count = 0,
            phase = 0,
            latest = 0,
            check,
            cut,
            restored;
          const start = performance.now();
          const clock = setTimeout(() => {
            w.terminate();
            reject(new Error('timeout ' + tick));
          }, 482000);
          function done(out) {
            clearTimeout(clock);
            w.terminate();
            resolve(out);
          }
          function make(resume) {
            last = 0;
            w = new Worker(url, { type: 'module' });
            w.onerror = (e) => reject(Error(e.message));
            w.onmessageerror = () => reject(Error('message'));
            const source = w;
            w.onmessage = (e) => {
              try {
                const a = e.data;
                source.postMessage({ type: 'recycle', buffer: a.buffer }, [a.buffer]);
                if (source !== w || a.generation !== generation) return;
                if (a.serial <= last) throw Error('Late serial');
                last = a.serial;
                tick = a.tick;
                count++;
                if (tick - latest >= 1000) {
                  console.log('tick', tick, 'seconds', Math.round((performance.now() - start) / 1000));
                  latest = tick;
                }
                if (phase === 0 && tick === 0) {
                  phase = 1;
                  w.postMessage({ type: 'play', sequence: 1, speed: 4 });
                  return;
                }
                if (phase === 1 && tick > 653) {
                  phase = 2;
                  w.postMessage({ type: 'pause', sequence: 2 });
                  return;
                }
                if (phase === 2 && a.sequence === 2) {
                  phase = 3;
                  w.postMessage({ type: 'seek', sequence: 3, tick: 646 });
                  return;
                }
                if (phase === 3 && a.sequence === 3) {
                  if (tick !== 646) throw Error('seek ' + tick);
                  phase = 4;
                  w.postMessage({ type: 'step', sequence: 4 });
                  return;
                }
                if (phase === 4 && a.sequence === 4) {
                  phase = 5;
                  w.postMessage({ type: 'pause', sequence: 5 });
                  return;
                }
                if (phase === 5 && a.sequence === 5) {
                  if (!a.saved || tick !== 647) throw Error('checkpoint ' + tick);
                  cut = tick;
                  generation++;
                  phase = 6;
                  w.terminate();
                  make(a.saved.snapshot);
                  return;
                }
                if (phase === 6 && a.tick === cut) {
                  restored = tick;
                  phase = 7;
                  w.postMessage({ type: 'play', speed: 4, sequence: 1 });
                  return;
                }
                if (phase === 7 && a.saved) check = a.saved;
                if (phase === 7 && a.winner !== -1) {
                  if (!check) throw Error('no automatic checkpoint');
                  const replay = new window.sim.BattleSimulation(check.scenario, false);
                  replay.resumeMission(check.snapshot);
                  const savedAt = replay.tick;
                  while (replay.tick < tick && replay.winnerArmyId < 0) replay.step();
                  const score = replay.mission.current.score;
                  if (window.sim.digestState(a.mission) !== window.sim.digestState(replay.mission.snapshot()))
                    throw Error('Final Worker mission and replay differ');
                  if (
                    window.sim.digestState(a.formation) !== window.sim.digestState(replay.captureFormations())
                  )
                    throw Error('Final Worker groups and replay differ');
                  done({
                    tick,
                    winner: a.winner,
                    checkpoint: cut,
                    restored,
                    count,
                    savedAt,
                    digest: replay.getStateDigest(),
                    replayTick: replay.tick,
                    replayWinner: replay.winnerArmyId,
                    present: score.present,
                    inside: score.inside,
                    seconds: Math.round((performance.now() - start) / 1000),
                  });
                }
              } catch (err) {
                reject(err);
              }
            };
            w.postMessage({ type: 'init', generation, scenario: scene, budget: 32 * 1024 * 1024, resume });
          }
          make();
        }),
      { url: url + 'assets/' + worker, scene },
    );
    const result = { name, version: browser.version(), worker, ...answer };
    console.log(JSON.stringify(result));
    assert.deepEqual(errors, []);
    assert.deepEqual(answer.present, final.present);
    assert.deepEqual(answer.inside, final.inside);
    assert.equal(answer.restored, 647);
    assert.equal(answer.tick, expected.tick);
    assert.equal(answer.winner, expected.winner);
    assert.equal(answer.digest, expected.digest);
    assert.equal(answer.replayTick, answer.tick);
    assert.equal(answer.replayWinner, answer.winner);
    return result;
  } finally {
    await browser.close();
  }
}
const server = await preview({
  configFile: false,
  root: 'apps/web',
  build: { outDir: dist },
  base: '/BattleLab/',
  preview: { host: '127.0.0.1', port: 4199, strictPort: true },
});
const results = await Promise.allSettled([test(chromium), test(webkit)]).finally(() => server.close());
for (const r of results)
  if (r.status === 'rejected') {
    console.error(r.reason);
    process.exitCode = 1;
  }
if (!process.exitCode && process.argv[2])
  await writeFile(
    process.argv[2],
    JSON.stringify(
      results.map((r) => r.value),
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
