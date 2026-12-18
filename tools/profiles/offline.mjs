/** Build the candidate with the normal Vite config, using embedded read-only
 * assets and Vite's inline Worker for an owner opening a local HTML file. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, loadConfigFromFile } from 'vite';

const [, , target] = process.argv;
const matchups = process.argv.includes('--matchups');
if (process.argv.includes('--command')) process.env.VITE_BATTLELAB_TRIAL = 'command';
if (matchups) process.env.VITE_BATTLELAB_TRIAL = 'matchups';
const heading = matchups ? 'Trained team vs profiles' :
  process.argv.includes('--command') ? 'Neural command trial' : 'Valley and steppe';
assert(target, 'Pass the output .html path');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const version = process.env.VITE_BUILD_REVISION ?? revision.slice(0, 7);
process.env.VITE_BUILD_REVISION = version;
const mode = 'candidate';
const { config } = await loadConfigFromFile({ command: 'build', mode }, resolve('apps/web/vite.config.ts'));
let embedded = 0,
  worker = false;
const inline = {
  name: 'battlelab-review-archive',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/apps/web/src/driver.ts')) {
      const use = code.replace(
        /new Worker\(new URL\('\.\/playback\.worker\.ts', import\.meta\.url\), \{ type: 'module' \}\)/,
        'new LocalFileWorker()',
      );
      assert.notEqual(use, code, 'Worker loader changed');
      worker = true;
      return "import LocalFileWorker from './playback.worker.ts?worker&inline';\n" + use;
    }
    if (!/\/(?:HistoricalModels|FortressView|MountedModels|sound)\.ts$/.test(id)) return;
    return code.replace(/new URL\((['"](?:audio|packs)\/[^,\n]+), document\.baseURI\)/g, (_m, source) => {
      embedded++;
      return "new URL(document.getElementById('asset/' + (" + source + '))!.textContent!)';
    });
  },
};
const result = await build({
  ...config,
  root: resolve('apps/web'),
  configFile: false,
  publicDir: false,
  mode,
  plugins: [inline],
  build: {
    ...config.build,
    sourcemap: false,
    write: false,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const out = result.output;
assert.equal(embedded, 4);
assert(worker);
const types = (ext) => out.filter((a) => a.fileName.endsWith(ext));
for (const ext of ['.js', '.css', '.html']) assert.equal(types(ext).length, 1);
assert.equal(out.length, 3);
const js = types('.js')[0].code;
assert(js.includes(version));
const css = types('.css')[0].source;
const escape = (s) => s.replace(/<\/script/gi, '<\\/script');
const data = (id, payload) =>
  '<script type="application/octet-stream" id="' + id + '">' + payload + '</script>\n';
let archive = '';
for (const name of readdirSync('assets', { recursive: true }).sort()) {
  if (!/\.(mp3|glb|txt|json)$/.test(name)) continue;
  const bytes = readFileSync('assets/' + name);
  const type = name.endsWith('.mp3') ? 'audio/mpeg' : name.endsWith('.glb') ? 'model/gltf-binary' : null;
  // Separate verbatim packs and license records. Keep every source reference in the download.
  archive += data(
    'asset/' + name,
    type ? 'data:' + type + ';base64,' + bytes.toString('base64') : escape(bytes.toString('utf8')),
  );
}
for (const file of ['LICENSE', 'ATTRIBUTIONS.md', 'apps/web/node_modules/three/LICENSE'])
  archive += data('license/' + file, escape(readFileSync(file, 'utf8')));
let html = types('.html')[0]
  .source.replace(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>/, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + css + '</style>')
  .replace(/<title>[^<]+<\/title>/, '<title>BattleLab · ' + heading + ' · ' + version + '</title>');
assert(html.includes('<style>') && !html.includes('<script type="module" crossorigin src'));
html = html.replace(
  '</body>',
  () =>
    archive +
    '<!-- Owner review ' +
    revision +
    ' -->\n<script type="module">' +
    escape(js) +
    '</script>\n</body>',
);
writeFileSync(target, html);
console.log(
  JSON.stringify({
    revision,
    version,
    bytes: Buffer.byteLength(html),
    sha256: createHash('sha256').update(html).digest('hex'),
  }),
);
