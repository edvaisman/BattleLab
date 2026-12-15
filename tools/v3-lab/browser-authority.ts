// Script-only entry. Never shipped or exposed on the production page.
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { createMission } from '@battlelab/scenario-schema';
import { validCheckpoint } from '../../apps/web/src/recovery.js';
import type { Frame, Command, Action } from '../../apps/web/src/playback.js';

function assert(ok: unknown, why: string): asserts ok {
  if (!ok) throw Error(why);
}
const target = 843;
function scene() {
  const s = createMission('court');
  s.mission!.opening = 'switch';
  s.mission!.orders = [
    { group: s.formations[1].id, order: 'hold', tick: 192 },
    { group: s.formations[1].id, order: 'release', tick: 304 },
  ];
  return s;
}
function reference(tick: number) {
  const w = new BattleSimulation(scene(), false);
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  return {
    digest: w.getStateDigest(),
    short: digestState({ scenario: w.scenario, snapshot: w.captureSnapshot() }),
    tick: w.tick,
  };
}
async function check(url: string, speed: number, recycleDelay: number) {
  let worker = new Worker(url, { type: 'module' });
  const budget = 16 * 1024 * 1024;
  let sequence = 0,
    generation = 1,
    frames = 0,
    largestGap = 0,
    late = 0,
    prev = 0,
    last = 0;
  let resolve: ((f: Frame) => void) | undefined,
    reject: ((e: Error) => void) | undefined,
    match: (f: Frame) => boolean;
  function issue(cmd: Command, f: (f: Frame) => boolean) {
    return new Promise<Frame>((done, fail) => {
      const stop = setTimeout(
        () => fail(Error('No acknowledged ' + cmd.type + ' at ' + prev + ' from generation ' + generation)),
        cmd.type === 'play' ? 110000 : 15000,
      );
      resolve = (frame) => {
        clearTimeout(stop);
        done(frame);
      };
      reject = (err) => {
        clearTimeout(stop);
        fail(err);
      };
      match = f;
      worker.postMessage(cmd);
    });
  }
  function act(action: Action, filter: (f: Frame) => boolean = () => true) {
    const order = ++sequence;
    return issue(
      { ...action, sequence: order },
      (f) => f.generation === generation && f.sequence === order && filter(f),
    );
  }
  // A transferable must go back to the exact Worker that supplied it.
  // Never resolve a delayed return through a mutable active Worker.
  function listen(source: Worker, expected: number) {
    source.onmessage = (event: MessageEvent<Frame>) => {
      const frame = event.data;
      // Match the application. Paused commands return their transport in the
      // same event. Throttle return during playback to exercise backpressure.
      const release = () => {
        if (frame.generation === expected)
          source.postMessage({ type: 'recycle', buffer: frame.buffer }, [frame.buffer]);
      };
      if (recycleDelay && frame.generation === 1 && frame.sequence === 1) setTimeout(release, recycleDelay);
      else release();

      if (frame.generation === generation) {
        frames++;
        if (frame.tick >= prev) largestGap = Math.max(largestGap, frame.tick - prev);
        prev = frame.tick;
        if (frame.winner !== -1) reject?.(Error('Fixture reached an early result at ' + frame.tick));
        if (frame.serial <= last) late++;
        last = frame.serial;
        if (resolve && match(frame)) {
          const done = resolve;
          resolve = undefined;
          done(frame);
        }
      }
    };
    source.onerror = (e) => reject?.(Error(e.message));
    source.onmessageerror = () => reject?.(Error('Undecodable frame'));
  }
  listen(worker, generation);
  try {
    await issue({ type: 'init', scenario: scene(), budget, generation }, (f) => f.tick === 0);
    const start = performance.now();
    const reached = await act({ type: 'play', speed }, (f) => f.tick >= target + 4);
    const full = await act({ type: 'pause' });
    const elapsed = performance.now() - start;
    assert(full.saved && validCheckpoint(full.saved), 'expected a valid pause checkpoint');
    const { scenario, snapshot } = full.saved;
    const paused = digestState({ scenario, snapshot });
    const expected = reference(full.tick);
    assert(
      expected.tick === full.tick && paused === expected.short,
      'dedicated Worker differed from the local core',
    );
    // Rewind to a common tick, then branch and capture a full checkpoint.
    const cut = await act({ type: 'seek', tick: target - 1 });
    assert(cut.tick === target - 1, 'history did not retain the chosen tick');
    await act({ type: 'step' });
    const at = await act({ type: 'pause' });
    assert(at.tick === target && at.saved && validCheckpoint(at.saved), 'branch checkpoint');
    const branch = at.saved;
    const digest = digestState({ scenario: branch.scenario, snapshot: branch.snapshot });
    const ref = reference(target);
    assert(digest === ref.short, 'state differs after replay and branch');
    const view = new BattleSimulation(branch.scenario);
    view.resumeMission(branch.snapshot);
    assert(view.getStateDigest() === ref.digest, 'resume differs from a fresh run');
    assert(view.mission!.current.routeVersion >= 2, 'expected a topology change');
    // The application replaces the dedicated Worker on restore. Also make
    // the checkpoint cross an actual structured storage boundary.
    const old = worker;
    worker = new Worker(url, { type: 'module' });
    old.terminate();
    generation++;
    listen(worker, generation);
    last = sequence = 0;
    await issue(
      structuredClone({
        type: 'init' as const,
        scenario: branch.scenario,
        budget,
        generation,
        resume: branch.snapshot,
      }),
      (f) => f.tick === target,
    );
    for (let i = 0; i < 8; i++) {
      await act({ type: 'step' });
      view.step();
    }
    const restored = await act({ type: 'pause' });
    assert(restored.saved && validCheckpoint(restored.saved), 'missing restored state');
    assert(
      digestState(restored.saved.snapshot) === digestState(view.captureSnapshot()),
      'evolution after continuation',
    );
    return {
      speed,
      recycleDelay,
      frames,
      largestGap,
      late,
      tick: target,
      restored: restored.tick,
      digest: ref.digest,
      measuredSpeed: Number(reached.factor.toFixed(3)),
      elapsedMs: Math.round(elapsed),
      bytes: full.bytes,
      bufferAge: full.stats.last - full.stats.first,
      routeRevision: view.mission!.current.routeVersion,
    };
  } finally {
    worker.terminate();
  }
}
export async function testAuthority(url: string) {
  const result: Awaited<ReturnType<typeof check>>[] = [];
  for (const [speed, delay] of [
    [1, 0],
    [4, 110],
  ])
    result.push(await check(url, speed, delay));
  assert(
    result.every((a) => a.digest === result[0].digest && a.late === 0),
    'same tick comparison',
  );
  return result;
}
