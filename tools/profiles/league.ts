/** Bounded schedule. Each worker owns a deterministic slice. Successful games
 * are immutable and re-used only on the same field, methods, seeds and sides. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';
import { digestState } from '@battlelab/simulation-core';
import {
  PROFILE_MODES,
  PROFILE_RULES,
  profileGame,
  RULES_REVISION,
  type ProfileMode,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { play, type Trace } from './trace.js';
import { listing } from './listing.js';

export type Phase = 'initial' | 'league' | 'transfer' | 'listing';
const modes = PROFILE_MODES;
type Pair = [ProfileMode, ProfileMode];
export function schedule(phase: Phase): ScenarioV1[] {
  const result: ScenarioV1[] = [];
  function add(id: string, seed: number, pair?: Pair) {
    const board = profileGame(id, seed)!;
    if (pair) board.mission!.generals = pair;
    assert(board.mission!.commandRules === PROFILE_RULES && board.mission!.revision === RULES_REVISION);
    result.push(board);
  }
  if (phase === 'transfer') {
    for (const [i, id] of ['v3_mixed_crossing', 'v3_banner_250', 'v3_banner_1000'].entries())
      for (const n of [0, 1]) add(id, 18110000 + i * 10000 + n);
  } else {
    const pairs: Pair[] =
      phase === 'league'
        ? modes.flatMap((a, i) => modes.slice(i + 1).map((b) => [a, b] as Pair))
        : [['daring-v1', 'disciplined-v1']];
    for (const [a, b] of pairs)
      for (let n = 0; n < (phase === 'league' ? 4 : 3); n++) {
        add('v3_contested_ridge', 18100000 + n, [a, b]);
        add('v3_contested_ridge', 18100000 + n, [b, a]);
      }
    if (phase === 'listing') result.push(...schedule('transfer'));
  }
  const length = phase === 'listing' ? 12 : phase === 'league' ? 80 : 6;
  assert.equal(new Set(result.map(name)).size, length);
  assert.equal(result.length, length);
  return result;
}
export function name(s: ScenarioV1) {
  return [s.seed, ...s.mission!.generals!].join('_');
}
export function rulesKey() {
  const h = createHash('sha256');
  for (const root of [
    'packages/scenario-schema/src',
    'packages/simulation-core/src',
    'packages/terrain/src',
  ]) {
    for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
      if (!/\.(ts|json)$/.test(path)) continue;
      h.update(join(root, path))
        .update('\0')
        .update(readFileSync(join(root, path)))
        .update('\0');
    }
  }
  return h.digest('hex');
}
export function pathFor(root: string, s: ScenarioV1) {
  return join(root, name(s) + '.json.gz');
}
export function readTrace(root: string, s: ScenarioV1): Trace {
  const trace = JSON.parse(gunzipSync(readFileSync(pathFor(root, s))).toString()) as Trace;
  assert.equal(trace.summary.setup, digestState(s));
  assert.equal(trace.summary.field, s.mission!.commandRules);
  assert.equal(trace.summary.id, s.id);
  assert.equal(trace.summary.seed, s.seed);
  assert.deepEqual(trace.summary.modes, s.mission!.generals);
  return trace;
}
const pack = (data: unknown) => gzipSync(JSON.stringify(data) + '\n', { level: 6 });
export function run() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      phase: { type: 'string' },
      worker: { type: 'string', default: '0' },
      workers: { type: 'string', default: '1' },
      version: { type: 'string' },
    },
  });
  const root = values.out,
    phase = values.phase;
  const worker = Number(values.worker),
    workers = Number(values.workers);
  assert(root && values.version && /^[a-f0-9]{40}$/.test(values.version));
  assert(phase === 'league' || phase === 'initial' || phase === 'transfer' || phase === 'listing');
  assert(Number.isInteger(worker) && Number.isInteger(workers) && worker >= 0 && worker < workers);
  const version = {
    source: values.version,
    field: PROFILE_RULES,
    rules: RULES_REVISION,
    sha256: rulesKey(),
    profiles: PROFILE_MODES,
  };
  mkdirSync(root, { recursive: true });
  const meta = join(root, 'field.json');
  if (!existsSync(meta))
    try {
      writeFileSync(meta, JSON.stringify(version) + '\n', { flag: 'wx' });
    } catch (e) {
      if (!existsSync(meta)) throw e;
    }
  assert.deepEqual(
    JSON.parse(readFileSync(meta, 'utf8')),
    version,
    'New runtime needs a fresh results directory',
  );
  const games = schedule(phase);
  for (const [n, game] of games.entries()) {
    if (n % workers !== worker) continue;
    const path = phase === 'listing' ? join(root, name(game) + '.order.json') : pathFor(root, game);
    const started = performance.now();
    try {
      const reuse = existsSync(path);
      if (phase === 'listing') {
        const result: ReturnType<typeof listing> = reuse
          ? JSON.parse(readFileSync(path, 'utf8'))
          : listing(game);
        if (!reuse) writeFileSync(path, JSON.stringify(result) + '\n', { flag: 'wx' });
        assert.deepEqual(result.first, {}, JSON.stringify(result.first));
        assert(result.result.every((r) => r.winner >= 0));
      } else {
        if (!reuse) {
          const result = play(game);
          const tmp = path + '.tmp-' + process.pid;
          writeFileSync(tmp, pack(result), { flag: 'wx' });
          renameSync(tmp, path);
        }
        const result = readTrace(root, game);
        assert(result.summary.reason && result.summary.winner >= 0);
        assert.equal(result.effects.length, result.summary.counts.changes);
      }
      console.log(
        n + 1,
        '/',
        games.length,
        name(game),
        reuse ? 'reused' : Math.round((performance.now() - started) / 1000) + 's',
      );
    } catch (error) {
      const message = error instanceof Error ? error.stack : String(error);
      writeFileSync(path + '.failed-' + Date.now(), String(message));
      console.error(n + 1, '/', games.length, name(game), message);
      process.exitCode = 1;
    }
  }
}
if (process.argv[1]?.endsWith('/profiles/league.ts')) run();
