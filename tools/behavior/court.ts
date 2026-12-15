import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';
import { readRecipe, recipe } from './arena.js';
import type { Mode } from './policy.js';
import { courtDesign, describe, type Run } from './court-design.js';
import { nativeSession, version } from './native.js';
import { auditNative, browserMatch, measure, type Frame, type Measurement } from './trace.js';

const { values: opt } = parseArgs({
  options: {
    engine: { type: 'string' },
    dir: { type: 'string', default: 'test-results/court' },
    matrix: { type: 'boolean' },
    samples: { type: 'string', default: '32' },
    play: { type: 'boolean' },
    'render-check': { type: 'boolean' },
    capture: { type: 'string' },
    seed: { type: 'string', default: '207' },
    mode: { type: 'string', default: 'intact' },
    load: { type: 'string' },
    save: { type: 'string' },
    delay: { type: 'string', default: '1' },
  },
});
const show = opt.play || opt['render-check'];
if (opt.capture !== undefined && !opt['render-check']) throw Error('--capture requires --render-check');
if (show && (opt.matrix || !opt.engine)) throw Error('Graphical mode requires --engine and one arena');
if (opt.matrix && (opt.load || opt.save)) throw Error('Load or save a single match');
const input = opt.load
  ? readRecipe(JSON.parse(readFileSync(opt.load, 'utf8')))
  : recipe(Number(opt.seed), opt.mode as Mode);
if (opt.save) writeFileSync(opt.save, JSON.stringify(input, null, 2) + '\n', { flag: 'wx' });
const native = opt.engine
  ? nativeSession(opt.engine, { interactive: !!show, renderCheck: opt['render-check'], capture: opt.capture })
  : undefined;

function runOnce(job: Run, stash?: string) {
  const { engine, delay, repeat, input } = job;
  const begin = performance.now();
  let frames: Frame[],
    warnings = 0,
    atlas = false;
  if (engine === 'recoil') {
    if (!native) throw Error('Missing --engine');
    const raw = native.run(input, delay);
    if (stash) writeFileSync(stash + '.native.gz', gzipSync(raw.trace.join('\n')));
    frames = auditNative(input, raw.trace);
    warnings = raw.warningCount;
    atlas = raw.atlas;
  } else frames = browserMatch(input);
  const ms = Math.round(performance.now() - begin);
  if (stash) writeFileSync(stash + '.json.gz', gzipSync(JSON.stringify(frames)));
  const result = measure(input, frames);
  return { engine, delay, repeat, warnings, atlas, ms, ...result };
}
export type Execution = Measurement &
  Pick<Run, 'engine' | 'delay' | 'repeat'> & { warnings: number; atlas: boolean; ms: number };

function matrix() {
  const jobs = courtDesign(Number(opt.samples), !!native);
  const folder = join(opt.dir, 'frames');
  mkdirSync(folder, { recursive: true });
  const path = join(opt.dir, 'court.ndjson');
  const header = {
    study: 'court/v1/paired',
    node: process.version,
    cpu: cpus()[0].model,
    recoil: native ? version : null,
    protocol: createHash('sha256').update(JSON.stringify(jobs)).digest('hex'),
  };
  if (existsSync(path)) throw Error('Choose a fresh directory. Existing runs are preserved.');
  appendFileSync(path, JSON.stringify(header) + '\n', { flag: 'wx' });
  const digests = new Map<string, string>();
  for (const [i, job] of jobs.entries()) {
    const label = describe(job);
    const v = runOnce(job, join(folder, label));
    appendFileSync(path, JSON.stringify(v) + '\n');
    console.log(i + 1, jobs.length, label, v.tick, v.winner, v.entered, v.hash.slice(0, 10));
    if (job.repeat && digests.get(describe({ ...job, repeat: 0 })) !== v.hash)
      throw Error('Selected states diverged on repeat ' + label);
    digests.set(label, v.hash);
  }
}

try {
  if (show) native!.run(input, Number(opt.delay));
  else if (opt.matrix) matrix();
  else {
    mkdirSync(opt.dir, { recursive: true });
    for (const engine of (native ? ['battlelab', 'recoil'] : ['battlelab']) as Run['engine'][]) {
      const job = { input, engine, delay: engine === 'recoil' ? Number(opt.delay) : 0, repeat: 0 };
      const out = join(opt.dir, describe(job));
      const v = runOnce(job, out);
      writeFileSync(out + '.json', JSON.stringify(v, null, 2) + '\n');
      console.log(out, JSON.stringify(v));
    }
  }
} finally {
  native?.close();
}
