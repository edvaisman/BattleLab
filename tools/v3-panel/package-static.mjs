// Package the owner playtest and the two archived rule 9 viewers. No publishing credentials,
// account metadata, autosaves, source maps or owner input files are needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RULES_REVISION } from '@battlelab/scenario-schema';

const [recordings, target] = process.argv.slice(2);
assert(recordings && target, 'Supply a folder containing space.html and returns.html and a new output path');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const short = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const source = 'apps/web/dist';
const main = readdirSync(join(source, 'assets')).filter((name) => /^index-[\w-]+\.js$/.test(name));
assert.equal(main.length, 1);
assert(
  readFileSync(join(source, 'assets', main[0]), 'utf8').includes(short),
  'Build this checkout with VITE_BUILD_REVISION=$(git rev-parse --short HEAD) pnpm v3:build',
);
const sha256 = {};
mkdirSync(target);
function copy(src, name) {
  assert(lstatSync(src).isFile());
  const data = name.endsWith('.js')
    ? readFileSync(src, 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '')
    : readFileSync(src);
  const path = join(target, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data, { flag: 'wx' });
  sha256[name] = createHash('sha256').update(data).digest('hex');
}
function walk(dir) {
  for (const item of readdirSync(join(source, dir), { withFileTypes: true })) {
    const name = join(dir, item.name);
    assert(!item.isSymbolicLink() && !item.name.startsWith('.'));
    if (item.isDirectory()) walk(name);
    else if (!item.name.endsWith('.map')) copy(join(source, name), name);
  }
}
walk('');
for (const name of ['space.html', 'returns.html']) copy(join(recordings, name), name);
copy('LICENSE', 'LICENSE.txt');
copy('apps/web/node_modules/three/LICENSE', 'THREE-LICENSE.txt');
copy('ATTRIBUTIONS.md', 'ATTRIBUTIONS.txt');
for (const name of ['index.html', 'YUKA-LICENSE.txt', 'registry.json']) assert(sha256[name], name);
const workers = Object.keys(sha256).filter((name) => /^assets\/playback\.worker-[\w-]+\.js$/.test(name));
assert.equal(workers.length, 1);
const index = readFileSync(join(target, 'index.html'), 'utf8');
const calls = new Set();
for (const match of index.matchAll(/(src|href)="\.\/([^"]+)"/g)) {
  const target = match[2];
  if (match[1] === 'href' && /^\?fieldcall=(edge|link|wait|wing|west|relief|reserve|depot|orchard|grove|thicket|signal|cost|riders|gallop)$/.test(target)) {
    calls.add(target.slice('?fieldcall='.length));
    continue;
  }
  assert(Object.hasOwn(sha256, target), target);
}
assert(readFileSync(join(target, 'space.html'), 'utf8').includes('id="crowd"'));
const expected = JSON.parse(readFileSync('benchmarks/v3/diagnostics/space/classic9.json', 'utf8'));
assert.equal(expected.summary.revision, 9);
assert(readFileSync(join(target, 'returns.html'), 'utf8').includes(expected.summary.digest));
const preview = Boolean(sha256['supply.html']);
if (preview) {
  assert(sha256['desk.html']);
  assert(sha256['command-room.html']);
  const room = readFileSync(join(target, 'command-room.html'), 'utf8');
  assert(room.includes('command-room-root'));
  for (const match of room.matchAll(/(?:src|href)="\.\/([^"]+)"/g))
    assert(Object.hasOwn(sha256, match[1]), match[1]);
  const names = Object.keys(sha256);
  for (const p of [
    /^assets\/supply-frames-[\w-]+\.json$/,
    /^assets\/supply-[\w-]+\.js$/,
    /^assets\/supply-[\w-]+\.css$/,
  ])
    assert.equal(names.filter((name) => p.test(name)).length, 1, String(p));
  const reel = JSON.parse(
    readFileSync(
      join(
        target,
        names.find((n) => /^assets\/supply-frames-/.test(n)),
      ),
      'utf8',
    ),
  );
  assert.deepEqual(Object.keys(reel.paths).sort(), ['1220-0', '1220-1', '2420-0', '2420-1', 'authored']);
  assert.deepEqual(reel.paths.authored.at(-1).p, [460, 439]);
  assert.deepEqual(reel.paths['2420-1'].at(-1).p, [412, 460]);
}
const crossing = preview && index.includes('live-map-convoy');
if (crossing) {
  for (const opening of ['bridge', 'east', 'guard-hq', 'guard-west', 'guard-east'])
    assert(index.includes('crossing=' + opening + '&amp;view=map'), 'Missing opening ' + opening);
  const worker = readFileSync(join(target, workers[0]), 'utf8');
  for (const token of ['cross-bridge', 'columns-v1', 'convoy-live-v1', 'convoy-home', 'convoy-lost'])
    assert(worker.includes(token), 'Missing convoy rule ' + token);
}
const decisions = crossing && index.includes('id="decision-panel"');
if (decisions) {
  assert.deepEqual([...calls].sort(), ['cost', 'depot', 'edge', 'gallop', 'grove', 'link', 'orchard', 'relief', 'reserve', 'riders', 'signal', 'thicket', 'wait', 'west', 'wing']);
  const worker = readFileSync(join(target, workers[0]), 'utf8');
  for (const token of [
    'reinforce-west', 'reinforce-center', 'reinforce-east',
    'ask-near', 'ask-combine', 'ask-continue', 'ask-rotate', 'ask-drive', 'ask-spread',
    'mix-pair-113-v1', 'mix-113-pair-v1', 'neon-selfplay-v1',
  ]) assert(worker.includes(token), 'Missing command option ' + token);
}
const channel = decisions
  ? 'V4 preview · Command Room'
  : crossing
    ? 'V4 preview · The Last Crossing'
    : preview
      ? 'V4 preview · Supply Lines'
      : 'V3 owner playtest';
const manifest = { revision, rules: RULES_REVISION, channel, sha256 };
writeFileSync(join(target, 'build.json'), JSON.stringify(manifest) + '\n', { flag: 'wx' });
console.log(revision, Object.keys(sha256).length, 'files plus build.json', workers[0]);
