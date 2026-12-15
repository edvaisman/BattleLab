#!/usr/bin/env node
/**
 * Scripted WebGL2 comparison contact-sheet renderer for assets/packs/mounted-v3/.
 * Uses the repository's existing Playwright + Three.js dependencies (no new root packages).
 * Outputs outside assets/ so Vite never copies review renders into apps/web/dist/.
 *
 * License: MIT (BattleLab conversion toolchain).
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const PACK_DIR = path.join(REPO_ROOT, 'assets/packs/mounted-v3');
const DEFAULT_OUT = path.join(__dirname, 'contact-sheet.png');

const outPath = path.resolve(process.argv[2] ?? DEFAULT_OUT);
if (outPath.startsWith(path.join(REPO_ROOT, 'assets') + path.sep)) {
  throw new Error(`Refusing to write contact sheet inside assets/: ${outPath}`);
}

const rendererReq = createRequire(path.join(REPO_ROOT, 'packages/renderer/package.json'));
const threeMain = rendererReq.resolve('three');
const threeRoot = path.resolve(path.dirname(threeMain), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json; charset=utf-8',
};

const HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #141820; color: #e8edf5; font: 600 13px/1.35 system-ui, sans-serif; padding: 14px; width: 1580px; }
  h1 { font-size: 17px; margin-bottom: 4px; letter-spacing: 0.02em; }
  .sub { font-size: 11px; font-weight: 400; color: #9fb0c8; margin-bottom: 10px; }
  .section { font-size: 12px; color: #cbd6e6; margin: 8px 0 6px; text-transform: uppercase; letter-spacing: 0.06em; }
  .grid { display: grid; grid-template-columns: repeat(6, 250px); gap: 10px; }
  .card { background: #1c222d; border: 1px solid #2c3545; border-radius: 6px; overflow: hidden; }
  .card img { display: block; width: 250px; height: 220px; }
  .cap { padding: 5px 8px; font-size: 11px; color: #dbe4f0; border-top: 1px solid #2c3545; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
<script type="importmap">
{
  "imports": {
    "three": "/three/build/three.module.js",
    "three/addons/": "/three/examples/jsm/"
  }
}
</script>
</head>
<body>
  <h1>BattleLab V3 Preparation — Portable Mounted Pack Contact Sheet</h1>
  <div class="sub" id="subtitle">Loading GLBs...</div>
  <div id="mount"></div>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const W = 500, H = 440;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

function applyTeamColorShader(mat, hexColor) {
  if (mat.name !== 'mounted_opaque') return mat;
  const cloned = mat.clone();
  const c = new THREE.Color(hexColor);
  cloned.onBeforeCompile = (shader) => {
    shader.uniforms.uTeamColor = { value: c };
    shader.fragmentShader =
      'uniform vec3 uTeamColor;\\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        \`#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          diffuseColor.rgb *= sampledDiffuseColor.rgb * mix(uTeamColor, vec3(1.0), sampledDiffuseColor.a);
        #endif\`
      );
  };
  cloned.customProgramCacheKey = () => 'mounted-team-' + hexColor.toString(16);
  return cloned;
}

const loader = new GLTFLoader();
const manifest = await (await fetch('/pack/manifest.json')).json();
const loaded = {
  outrider: await loader.loadAsync('/pack/outrider.glb'),
  warden: await loader.loadAsync('/pack/warden.glb'),
};

document.getElementById('subtitle').textContent =
  'Self-contained rigged glTF 2.0 (Y-up, +Z forward, ground Y=0) · ' +
  'Outrider: ' + manifest.variants.outrider.lods.LOD0.triangles + '/' + manifest.variants.outrider.lods.LOD1.triangles + '/' + manifest.variants.outrider.lods.LOD2.triangles + ' tris · ' +
  'Warden: ' + manifest.variants.warden.lods.LOD0.triangles + '/' + manifest.variants.warden.lods.LOD1.triangles + '/' + manifest.variants.warden.lods.LOD2.triangles + ' tris · ' +
  'Software WebGL2 render — owner visual inspection remains required.';

function renderShot({ variant, lod, view, teamHex, clip, frac }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x222936);

  // Clean ground plane and 0.5m grid at Y = 0
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshStandardMaterial({ color: 0x323b4a, roughness: 0.95, metalness: 0.0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.001;
  scene.add(floor);
  const grid = new THREE.GridHelper(6, 12, 0x56647a, 0x3d485b);
  scene.add(grid);

  // 3-point studio lighting
  scene.add(new THREE.HemisphereLight(0xdce8ff, 0x3a3228, 1.0));
  const key = new THREE.DirectionalLight(0xfff4e0, 2.0);
  key.position.set(4, 6, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc2ff, 0.9);
  rim.position.set(-4, 3, -3);
  scene.add(rim);

  const src = loaded[variant];
  const root = cloneSkinned(src.scene);
  for (const name of ['LOD0', 'LOD1', 'LOD2']) {
    const g = root.getObjectByName(name);
    if (g) g.visible = name === lod;
  }
  root.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.material = applyTeamColorShader(obj.material, teamHex);
    }
  });
  scene.add(root);

  const anim = src.animations.find((a) => a.name === clip);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(anim);
  action.play();
  mixer.setTime(frac * anim.duration);
  root.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(34, W / H, 0.1, 50);
  if (view === 'side') {
    camera.position.set(5.1, 1.55, 0.25);
    camera.lookAt(0, 1.32, 0.20);
  } else if (view === 'front') {
    camera.position.set(0.0, 1.60, 5.0);
    camera.lookAt(0, 1.32, 0.0);
  } else {
    camera.position.set(3.7, 1.95, 3.4);
    camera.lookAt(0, 1.32, 0.15);
  }

  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');
  mixer.stopAllAction();
  return dataUrl;
}

const TEAM_BLUE = 0x2b6fe8;
const TEAM_RED = 0xd63638;

const rows = [
  {
    title: '1. Variants, Angles & Team Colors (LOD0 — Idle)',
    shots: [
      { label: 'Outrider · Side · Cobalt', variant: 'outrider', lod: 'LOD0', view: 'side', teamHex: TEAM_BLUE, clip: 'idle', frac: 0.0 },
      { label: 'Outrider · Front · Cobalt', variant: 'outrider', lod: 'LOD0', view: 'front', teamHex: TEAM_BLUE, clip: 'idle', frac: 0.0 },
      { label: 'Outrider · 3/4 · Crimson', variant: 'outrider', lod: 'LOD0', view: 'threequarter', teamHex: TEAM_RED, clip: 'idle', frac: 0.0 },
      { label: 'Warden · Side · Cobalt', variant: 'warden', lod: 'LOD0', view: 'side', teamHex: TEAM_BLUE, clip: 'idle', frac: 0.0 },
      { label: 'Warden · Front · Cobalt', variant: 'warden', lod: 'LOD0', view: 'front', teamHex: TEAM_BLUE, clip: 'idle', frac: 0.0 },
      { label: 'Warden · 3/4 · Crimson', variant: 'warden', lod: 'LOD0', view: 'threequarter', teamHex: TEAM_RED, clip: 'idle', frac: 0.0 },
    ],
  },
  {
    title: '2. Geometry Tiers (Close LOD0 -> Medium LOD1 -> Distant LOD2)',
    shots: [
      { label: 'Outrider · LOD0 (' + manifest.variants.outrider.lods.LOD0.triangles + ' tris)', variant: 'outrider', lod: 'LOD0', view: 'side', teamHex: TEAM_BLUE, clip: 'trot', frac: 0.25 },
      { label: 'Outrider · LOD1 (' + manifest.variants.outrider.lods.LOD1.triangles + ' tris)', variant: 'outrider', lod: 'LOD1', view: 'side', teamHex: TEAM_BLUE, clip: 'trot', frac: 0.25 },
      { label: 'Outrider · LOD2 (' + manifest.variants.outrider.lods.LOD2.triangles + ' tris)', variant: 'outrider', lod: 'LOD2', view: 'side', teamHex: TEAM_BLUE, clip: 'trot', frac: 0.25 },
      { label: 'Warden · LOD0 (' + manifest.variants.warden.lods.LOD0.triangles + ' tris)', variant: 'warden', lod: 'LOD0', view: 'side', teamHex: TEAM_RED, clip: 'trot', frac: 0.25 },
      { label: 'Warden · LOD1 (' + manifest.variants.warden.lods.LOD1.triangles + ' tris)', variant: 'warden', lod: 'LOD1', view: 'side', teamHex: TEAM_RED, clip: 'trot', frac: 0.25 },
      { label: 'Warden · LOD2 (' + manifest.variants.warden.lods.LOD2.triangles + ' tris)', variant: 'warden', lod: 'LOD2', view: 'side', teamHex: TEAM_RED, clip: 'trot', frac: 0.25 },
    ],
  },
  {
    title: '3. Gait & Stop/Settle Sequence (Side Profile at Ground Y=0)',
    shots: [
      { label: 'Outrider · Walk (t=25%)', variant: 'outrider', lod: 'LOD0', view: 'side', teamHex: TEAM_BLUE, clip: 'walk', frac: 0.25 },
      { label: 'Outrider · Walk (t=75%)', variant: 'outrider', lod: 'LOD0', view: 'side', teamHex: TEAM_BLUE, clip: 'walk', frac: 0.75 },
      { label: 'Outrider · Trot (t=50%)', variant: 'outrider', lod: 'LOD0', view: 'side', teamHex: TEAM_BLUE, clip: 'trot', frac: 0.50 },
      { label: 'Warden · Gallop (t=15%)', variant: 'warden', lod: 'LOD0', view: 'side', teamHex: TEAM_RED, clip: 'gallop', frac: 0.15 },
      { label: 'Warden · Gallop (t=50% Air)', variant: 'warden', lod: 'LOD0', view: 'side', teamHex: TEAM_RED, clip: 'gallop', frac: 0.50 },
      { label: 'Warden · Settle (t=55%)', variant: 'warden', lod: 'LOD0', view: 'side', teamHex: TEAM_RED, clip: 'settle', frac: 0.55 },
    ],
  },
];

const mount = document.getElementById('mount');
for (const row of rows) {
  const hdr = document.createElement('div');
  hdr.className = 'section';
  hdr.textContent = row.title;
  mount.appendChild(hdr);
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const shot of row.shots) {
    const card = document.createElement('div');
    card.className = 'card';
    const img = document.createElement('img');
    img.src = renderShot(shot);
    const cap = document.createElement('div');
    cap.className = 'cap';
    cap.textContent = shot.label;
    card.appendChild(img);
    card.appendChild(cap);
    grid.appendChild(card);
  }
  mount.appendChild(grid);
}
window.__DONE__ = true;
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0];
  if (urlPath === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(HTML);
    return;
  }
  let filePath = null;
  if (urlPath.startsWith('/pack/')) {
    const rel = path.normalize(urlPath.slice('/pack/'.length));
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) filePath = path.join(PACK_DIR, rel);
  } else if (urlPath.startsWith('/three/')) {
    const rel = path.normalize(urlPath.slice('/three/'.length));
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) filePath = path.join(threeRoot, rel);
  }
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    console.error('404:', urlPath);
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const chromePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

const browser = await chromium.launch({
  executablePath: chromePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1580, height: 920 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.__DONE__ === true, null, { timeout: 60000 });
  if (errors.length > 0) {
    throw new Error(`Renderer console/page errors:\n${errors.join('\n')}`);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.locator('body').screenshot({ path: outPath });
  console.log(`Saved comparison contact sheet to ${outPath} (${fs.statSync(outPath).size} bytes)`);
} finally {
  await browser.close();
  server.close();
}
