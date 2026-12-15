#!/usr/bin/env node
/**
 * Scripted WebGL2 comparison contact-sheet renderer for assets/packs/fortress-v3/.
 * Uses real BattleLab hilltop_fortress terrain data + assembleFortress + fortress_kit.glb.
 * Outputs outside assets/ so Vite never copies review sheets into apps/web/dist/.
 *
 * License: MIT.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const PACK_DIR = path.join(REPO_ROOT, 'assets/packs/fortress-v3');
const DEFAULT_OUT = path.join(__dirname, 'contact-sheet.png');

const outPath = path.resolve(process.argv[2] ?? DEFAULT_OUT);
if (outPath.startsWith(path.join(REPO_ROOT, 'assets') + path.sep)) {
  throw new Error(`Refusing to write review render inside assets/: ${outPath}`);
}

const rendererReq = createRequire(path.join(REPO_ROOT, 'packages/renderer/package.json'));
const threeRoot = path.resolve(path.dirname(rendererReq.resolve('three')), '..');

// Pre-compute real BattleLab medium hilltop_fortress heightfield + assembled states via tsx!
const scenePayloadJson = execFileSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '-e',
    `
    import { BattlefieldTerrain } from './packages/terrain/src/terrain.ts';
    import { assembleFortress } from './tools/asset-import/fortress-v3/assemble.ts';
    const terrain = new BattlefieldTerrain({
      preset: 'hilltop_fortress',
      size: 'medium',
      seed: 1337,
      hillHeight: 0.65,
      forestDensity: 0.0,
      riverWidth: 0,
      fortificationStrength: 0.85,
    });
    const cloneSegs = () => terrain.fortifications.map((s) => ({ ...s }));
    const intact = cloneSegs();
    const damaged = cloneSegs();
    for (const id of [2, 3, 4, 5, 6]) damaged[id].hp = Math.round(damaged[id].maxHp * 0.42);
    const twoOpen = cloneSegs();
    for (const id of [3, 4]) { twoOpen[id].hp = 0; twoOpen[id].breached = true; }
    twoOpen[5].hp = Math.round(twoOpen[5].maxHp * 0.45);
    const cornerOpen = cloneSegs();
    cornerOpen[0].hp = 0; cornerOpen[0].breached = true;

    // Sample coarse 65x65 terrain mesh for visual ground reference
    const gridN = 65;
    const heights = [];
    for (let r = 0; r < gridN; r++) {
      const z = -terrain.halfD + (r / (gridN - 1)) * terrain.depth;
      for (let c = 0; c < gridN; c++) {
        const x = -terrain.halfW + (c / (gridN - 1)) * terrain.width;
        heights.push(Math.round(terrain.getHeight(x, z) * 100) / 100);
      }
    }
    const payload = {
      width: terrain.width,
      depth: terrain.depth,
      gridN,
      heights,
      fortLineZ: terrain.fortLineZ,
      enclosure: terrain.enclosure,
      gateBaseY: terrain.fortifications[4].baseY,
      cornerBaseY: terrain.fortifications[0].baseY,
      assemblies: {
        intact_LOD0: assembleFortress(intact, 'LOD0'),
        intact_LOD1: assembleFortress(intact, 'LOD1'),
        intact_LOD2: assembleFortress(intact, 'LOD2'),
        damaged_LOD0: assembleFortress(damaged, 'LOD0'),
        damaged_LOD2: assembleFortress(damaged, 'LOD2'),
        twoOpen_LOD0: assembleFortress(twoOpen, 'LOD0'),
        twoOpen_LOD2: assembleFortress(twoOpen, 'LOD2'),
        cornerOpen_LOD0: assembleFortress(cornerOpen, 'LOD0'),
      },
    };
    process.stdout.write(JSON.stringify(payload));
    `,
  ],
  { cwd: REPO_ROOT, maxBuffer: 16 * 1024 * 1024 },
).toString('utf8');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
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
  h1 { font-size: 17px; margin-bottom: 4px; }
  .sub { font-size: 11px; font-weight: 400; color: #9fb0c8; margin-bottom: 10px; }
  .section { font-size: 12px; color: #cbd6e6; margin: 10px 0 6px; text-transform: uppercase; letter-spacing: 0.06em; }
  .grid { display: grid; grid-template-columns: repeat(4, 380px); gap: 10px; }
  .card { background: #1c222d; border: 1px solid #2c3545; border-radius: 6px; overflow: hidden; }
  .card img { display: block; width: 380px; height: 245px; }
  .card img.gray { filter: grayscale(100%) contrast(1.08); }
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
  <h1>BattleLab V3 Preparation — Portable Fortress Art Kit Contact Sheet</h1>
  <div class="sub" id="subtitle">Loading fortress_kit.glb...</div>
  <div id="mount"></div>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const W = 760, H = 490;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const [sceneData, manifest, gltf] = await Promise.all([
  fetch('/scene-data.json').then((r) => r.json()),
  fetch('/pack/manifest.json').then((r) => r.json()),
  new GLTFLoader().loadAsync('/pack/fortress_kit.glb'),
]);

document.getElementById('subtitle').textContent =
  'Self-contained MIT glTF 2.0 kit (10 modules × 3 tiers, 1 material, 1 atlas 1024×512) · ' +
  'Medium Hilltop Fortress (30 segments, gate 4) · Same framing per view · Software WebGL2 — owner visual check remains required.';

// Build template geometry + tinted masonry material (team cobalt blue on banner alpha mask).
const meshGeoByNode = new Map();
let baseMat = null;
gltf.scene.traverse((obj) => {
  if (obj.isMesh) {
    meshGeoByNode.set(obj.name, obj.geometry);
    if (!baseMat) baseMat = obj.material;
  }
});

const teamMat = baseMat.clone();
const teamCol = new THREE.Color(0x2866d8);
teamMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTeamColor = { value: teamCol };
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
teamMat.customProgramCacheKey = () => 'fortress-team-blue';

// Build shared terrain mesh from real BattlefieldTerrain heights.
const terrGeo = new THREE.PlaneGeometry(sceneData.width, sceneData.depth, sceneData.gridN - 1, sceneData.gridN - 1);
terrGeo.rotateX(-Math.PI / 2);
const posAttr = terrGeo.getAttribute('position');
const cols = new Float32Array(posAttr.count * 3);
for (let i = 0; i < posAttr.count; i++) {
  const h = sceneData.heights[i];
  posAttr.setY(i, h);
  const t = Math.max(0, Math.min(1, h / 18));
  cols[i * 3] = 0.36 + t * 0.14;
  cols[i * 3 + 1] = 0.44 + t * 0.06;
  cols[i * 3 + 2] = 0.25 + t * 0.05;
}
terrGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
terrGeo.computeVertexNormals();
const terrMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 });

function sampleTerrainY(x, z) {
  const u = (x + sceneData.width * 0.5) / sceneData.width * (sceneData.gridN - 1);
  const v = (z + sceneData.depth * 0.5) / sceneData.depth * (sceneData.gridN - 1);
  const c = Math.max(0, Math.min(sceneData.gridN - 1, Math.round(u)));
  const r = Math.max(0, Math.min(sceneData.gridN - 1, Math.round(v)));
  return sceneData.heights[r * sceneData.gridN + c];
}

function buildCrowdedMarkers(scene) {
  // Simple 1.75m human scale markers (2,400 units: blue garrison inside, red attackers approaching open gate).
  const geo = new THREE.CylinderGeometry(0.28, 0.32, 1.75, 5);
  geo.translate(0, 0.875, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const total = 2400;
  const inst = new THREE.InstancedMesh(geo, mat, total);
  const dummy = new THREE.Object3D();
  const cBlue = new THREE.Color(0x2866d8);
  const cRed = new THREE.Color(0xc93535);
  let k = 0;
  // Attackers pressing toward gate 4 (x in [-45..45], z in [-5..55])
  for (let row = 0; row < 30; row++) {
    for (let col = 0; col < 50; col++) {
      const x = -48 + col * 1.95 + (row % 2) * 0.6;
      const z = -6 + row * 2.05;
      dummy.position.set(x, sampleTerrainY(x, z), z);
      dummy.updateMatrix();
      inst.setMatrixAt(k, dummy.matrix);
      inst.setColorAt(k++, cRed);
    }
  }
  // Garrison defending behind front wall (x in [-45..45], z in [-55..-25])
  for (let row = 0; row < 18; row++) {
    for (let col = 0; col < 50; col++) {
      const x = -48 + col * 1.95 + (row % 2) * 0.6;
      const z = -26 - row * 1.85;
      dummy.position.set(x, sampleTerrainY(x, z), z);
      dummy.updateMatrix();
      inst.setMatrixAt(k, dummy.matrix);
      inst.setColorAt(k++, cBlue);
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.instanceColor.needsUpdate = true;
  scene.add(inst);
}

function renderShot({ assemblyKey, view, crowded = false }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7c98b6);

  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  scene.add(terrMesh);

  scene.add(new THREE.HemisphereLight(0xdce8ff, 0x453b2c, 0.95));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.0);
  sun.position.set(160, 220, 140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -220;
  sun.shadow.camera.right = 220;
  sun.shadow.camera.top = 220;
  sun.shadow.camera.bottom = -220;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 650;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const asm = sceneData.assemblies[assemblyKey];
  // Batch by module nodeName using InstancedMesh — exact demonstration of kit instancing!
  const byNode = new Map();
  for (const inst of asm.instances) {
    if (!byNode.has(inst.nodeName)) byNode.set(inst.nodeName, []);
    byNode.get(inst.nodeName).push(inst);
  }
  const dummy = new THREE.Object3D();
  for (const [nodeName, list] of byNode.entries()) {
    const geo = meshGeoByNode.get(nodeName);
    const im = new THREE.InstancedMesh(geo, teamMat, list.length);
    im.castShadow = true;
    im.receiveShadow = true;
    list.forEach((it, idx) => {
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(0, it.rotationY, 0);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  }

  if (crowded) buildCrowdedMarkers(scene);

  const camera = new THREE.PerspectiveCamera(42, W / H, 0.5, 1400);
  const gy = sceneData.gateBaseY;
  const cy = sceneData.cornerBaseY;
  if (view === 'overview') {
    camera.position.set(0, 265, 140);
    camera.lookAt(0, gy, -88);
  } else if (view === 'ground_gate') {
    camera.position.set(22, gy + 12.5, 42);
    camera.lookAt(-6, gy + 4.5, sceneData.fortLineZ);
  } else if (view === 'crowded_gate') {
    camera.position.set(36, gy + 24, 62);
    camera.lookAt(-4, gy + 3.0, sceneData.fortLineZ - 8);
  } else if (view === 'corner') {
    camera.position.set(-sceneData.enclosure.halfSpan - 34, cy + 20, sceneData.fortLineZ + 34);
    camera.lookAt(-sceneData.enclosure.halfSpan + 6, cy + 4.5, sceneData.fortLineZ - 8);
  }

  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
}

const rows = [
  {
    title: '1. Strategic Overview — Identical Framing (Intact → Damaged → 2 Adjacent Openings → Grayscale Check)',
    shots: [
      { label: 'Overview · Intact Enclosure (LOD2)', assemblyKey: 'intact_LOD2', view: 'overview' },
      { label: 'Overview · Front Damaged (Still Closed, LOD2)', assemblyKey: 'damaged_LOD2', view: 'overview' },
      { label: 'Overview · Gate 4 + Wall 3 Open (LOD2)', assemblyKey: 'twoOpen_LOD2', view: 'overview' },
      { label: 'Overview · Open Breach — Grayscale Value Check', assemblyKey: 'twoOpen_LOD2', view: 'overview', gray: true },
    ],
  },
  {
    title: '2. Ground-Level Gatehouse & Crowded Scale View — Identical Gate Framing (LOD0)',
    shots: [
      { label: 'Ground · Intact Gate 4 + Towers (LOD0)', assemblyKey: 'intact_LOD0', view: 'ground_gate' },
      { label: 'Ground · Damaged Gate 4 (Closed, LOD0)', assemblyKey: 'damaged_LOD0', view: 'ground_gate' },
      { label: 'Ground · Gate 4 + Wall 3 Breached Open (LOD0)', assemblyKey: 'twoOpen_LOD0', view: 'ground_gate' },
      { label: 'Crowded · 2,400 Markers (1.75 m) at Open Breach', assemblyKey: 'twoOpen_LOD0', view: 'crowded_gate', crowded: true },
    ],
  },
  {
    title: '3. Corner Bastion Detail Tiers (LOD0 → LOD1 → LOD2) & Adjacent Corner Opening',
    shots: [
      { label: 'NW Corner · LOD0 Close (' + sceneData.assemblies.intact_LOD0.totalTriangles + ' tris)', assemblyKey: 'intact_LOD0', view: 'corner' },
      { label: 'NW Corner · LOD1 Medium (' + sceneData.assemblies.intact_LOD1.totalTriangles + ' tris)', assemblyKey: 'intact_LOD1', view: 'corner' },
      { label: 'NW Corner · LOD2 Distant (' + sceneData.assemblies.intact_LOD2.totalTriangles + ' tris)', assemblyKey: 'intact_LOD2', view: 'corner' },
      { label: 'NW Corner 0 Open · West Wall 23 Intact (LOD0)', assemblyKey: 'cornerOpen_LOD0', view: 'corner' },
    ],
  },
];

const mount = document.getElementById('mount');
for (const row of rows) {
  const h = document.createElement('div');
  h.className = 'section';
  h.textContent = row.title;
  mount.appendChild(h);
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const shot of row.shots) {
    const card = document.createElement('div');
    card.className = 'card';
    const img = document.createElement('img');
    if (shot.gray) img.className = 'gray';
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
  if (urlPath === '/scene-data.json') {
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    res.end(scenePayloadJson);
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
  const page = await browser.newPage({ viewport: { width: 1580, height: 960 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.__DONE__ === true, null, { timeout: 60000 });
  if (errors.length > 0) throw new Error(`Renderer errors:\n${errors.join('\n')}`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.locator('body').screenshot({ path: outPath });
  console.log(`Saved fortress comparison sheet to ${outPath} (${fs.statSync(outPath).size} bytes)`);
} finally {
  await browser.close();
  server.close();
}
