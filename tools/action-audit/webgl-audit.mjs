#!/usr/bin/env node
/**
 * Stage 3 Automated Chromium WebGL2 Pixel-Truth Audit Runner (#22).
 *
 * Launches an in-process Vite dev server rooted at the target checkout (or
 * isolated git worktree) serving the shipped `assets/` packs and transforming
 * the exact shipped renderer shaders (`HistoricalModels.ts`, `MountedModels.ts`,
 * `ProceduralUnitGeometry.ts`, `Impostors.ts`).
 *
 * Feeds the Stage 2 CPU instance attributes (`aAnim`, `displayPath`, `rendered`)
 * into real WebGL2 draws inside headless Chromium (SwiftShader WebGL2) and reads
 * back raw RGBA pixels via `gl.readPixels` to measure objective pixel differences
 * (`foregroundPixels`, `diffFromIdleRms`, `consecutiveFrameDiffRms`,
 * `weaponZoneDeltaPixels`, `observedMotionState`) without inferring motion from
 * clip IDs.
 *
 * Heavy PNG contact strips are written ONLY when `--screenshots <dir>` is passed
 * (to untracked `test-results/action-audit/` — never committed to git).
 *
 * License: MIT.
 */

import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    input: '',
    output: '',
    screenshots: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) args.root = path.resolve(argv[++i]);
    else if (a === '--input' && argv[i + 1]) args.input = path.resolve(argv[++i]);
    else if (a === '--output' && argv[i + 1]) args.output = path.resolve(argv[++i]);
    else if (a === '--screenshots' && argv[i + 1]) args.screenshots = path.resolve(argv[++i]);
  }
  if (!args.input || !args.output) {
    throw new Error('Usage: node tools/action-audit/webgl-audit.mjs --root <dir> --input <cpu.json> --output <out.json> [--screenshots <dir>]');
  }
  return args;
}

function buildHarnessHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>BattleLab Action Audit WebGL2 Harness</title>
  <style>
    body { margin: 0; background: #10141c; color: #e2e8f0; font-family: monospace; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="gl" width="160" height="160"></canvas>
  <script type="module">
    import * as THREE from 'three';
    import { UNIT_CATALOG } from '@battlelab/scenario-schema';
    import { loadKit, installPose } from '/packages/renderer/src/HistoricalModels.ts';
    import { buildUnitGeometry, createAnimatedSoldierMaterial } from '/packages/renderer/src/ProceduralUnitGeometry.ts';
    import { Impostor } from '/packages/renderer/src/Impostors.ts';

    const W = 160;
    const H = 160;
    const BG_HEX = 0x10141c;
    const BG_R = 16, BG_G = 20, BG_B = 28;

    const canvas = document.getElementById('gl');
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    renderer.setClearColor(BG_HEX, 1);

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const glMeta = {
      isWebGL2: renderer.capabilities.isWebGL2,
      vendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      renderer: debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      version: gl.getParameter(gl.VERSION),
    };

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG_HEX);
    const hemi = new THREE.HemisphereLight(0xf2f6ff, 0x2b3342, 1.35);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff4df, 1.75);
    sun.position.set(4, 7, 5);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x88b4ff, 0.55);
    rim.position.set(-4, 3, -5);
    scene.add(rim);

    const kitCache = new Map();
    const rigCache = new Map();

    async function ensureKit(kit) {
      if (!kitCache.has(kit)) {
        kitCache.set(kit, await loadKit(kit));
      }
      return kitCache.get(kit);
    }

    function readFramePixels() {
      const buf = new Uint8Array(W * H * 4);
      gl.finish();
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return buf;
    }

    function countForeground(buf) {
      let fg = 0;
      for (let i = 0; i < buf.length; i += 4) {
        const diff = Math.abs(buf[i] - BG_R) + Math.abs(buf[i + 1] - BG_G) + Math.abs(buf[i + 2] - BG_B);
        if (diff > 18) fg++;
      }
      return fg;
    }

    function compareBuffers(a, b) {
      let unionFg = 0;
      let sumSq = 0;
      let upperDelta = 0;
      const halfY = H >> 1;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const aFg = Math.abs(a[i] - BG_R) + Math.abs(a[i + 1] - BG_G) + Math.abs(a[i + 2] - BG_B) > 18;
          const bFg = Math.abs(b[i] - BG_R) + Math.abs(b[i + 1] - BG_G) + Math.abs(b[i + 2] - BG_B) > 18;
          if (!aFg && !bFg) continue;
          unionFg++;
          const dr = (a[i] - b[i]) / 255;
          const dg = (a[i + 1] - b[i + 1]) / 255;
          const db = (a[i + 2] - b[i + 2]) / 255;
          sumSq += (dr * dr + dg * dg + db * db) / 3;
          // WebGL readPixels is bottom-up: y >= halfY is upper torso / head / weapon swing zone
          if (y >= halfY && (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) > 24) {
            upperDelta++;
          }
        }
      }
      const rms = unionFg > 0 ? Math.sqrt(sumSq / unionFg) : 0;
      return { rms: Math.round(rms * 1e4) / 1e4, upperDelta, unionFg };
    }

    async function ensureRig(displayPath, unitType, modelChoice) {
      const key = displayPath + '|' + unitType + '|' + modelChoice;
      if (rigCache.has(key)) return rigCache.get(key);

      const isImpostor = displayPath.startsWith('impostor_');
      const isHistorical =
        displayPath === 'historical_foot' ||
        displayPath === 'historical_mounted' ||
        displayPath === 'impostor_historical_foot' ||
        displayPath === 'impostor_historical_mounted';
      const isMounted =
        displayPath.includes('mounted') || UNIT_CATALOG[unitType]?.visual?.isMounted === true;

      let models;
      if (isHistorical) {
        const kit = modelChoice === 'outrider' || modelChoice === 'warden' || modelChoice === 'rome' || modelChoice === 'han_archer'
          ? modelChoice
          : 'rome';
        models = await ensureKit(kit);
      }

      let mesh;
      let impostor;
      const values = new THREE.InstancedInterleavedBuffer(new Float32Array(12), 12);
      values.setUsage(THREE.DynamicDrawUsage);

      if (isImpostor) {
        impostor = new Impostor(unitType, models ? models[models[1]?.hair ? 2 : 1] : undefined);
        impostor.prepare(renderer);
        const shape = new THREE.PlaneGeometry(1, 1);
        const geo = new THREE.InstancedBufferGeometry();
        geo.setIndex(shape.index);
        for (const [k, attr] of Object.entries(shape.attributes)) geo.setAttribute(k, attr);
        ['aPose', 'aAnim', 'aTeamTint'].forEach((name, idx) =>
          geo.setAttribute(name, new THREE.InterleavedBufferAttribute(values, 4, idx * 4)),
        );
        geo.instanceCount = 1;
        mesh = new THREE.Mesh(geo, impostor.material());
      } else {
        const model = models ? models[0] : undefined;
        const shape = model ? model.geometry : buildUnitGeometry(unitType);
        const geo = new THREE.InstancedBufferGeometry();
        geo.setIndex(shape.index);
        for (const [k, attr] of Object.entries(shape.attributes)) geo.setAttribute(k, attr);
        ['aPose', 'aAnim', 'aTeamTint'].forEach((name, idx) =>
          geo.setAttribute(name, new THREE.InterleavedBufferAttribute(values, 4, idx * 4)),
        );
        geo.instanceCount = 1;
        const mat = model
          ? new THREE.MeshStandardMaterial({
              map: model.atlas,
              side: THREE.DoubleSide,
              roughness: 0.84,
              flatShading: true,
            })
          : createAnimatedSoldierMaterial(isMounted);
        installPose(mat, model);
        mesh = new THREE.Mesh(geo, mat);
      }
      mesh.frustumCulled = false;

      // Studio camera framed on 3/4 weapon-arm side to show sword/bow arc and horse gait clearly
      const camera = new THREE.PerspectiveCamera(34, 1, 0.2, 100);
      if (isMounted) {
        camera.position.set(-2.4, 2.0, 4.4);
        camera.lookAt(0, 1.25, 0);
      } else if (isImpostor) {
        camera.position.set(-1.6, 1.35, 3.8);
        camera.lookAt(0, 0.95, 0);
      } else {
        camera.position.set(-1.35, 1.25, 3.25);
        camera.lookAt(0, 0.92, 0);
      }
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();

      // Render reference static idle pose [0, 0, 0, 0] and measure the rig's own 8-phase idle breathing envelope
      scene.add(mesh);
      const arr = values.array;
      // aPose: (x=0, y=0, z=0, yaw=-0.35 rad)
      arr[0] = 0; arr[1] = 0; arr[2] = 0; arr[3] = -0.35;
      // aAnim: idle
      arr[4] = 0; arr[5] = 0; arr[6] = 0; arr[7] = 0;
      // aTeamTint: crisp blue-steel tunic tint with normal brightness
      arr[8] = 0.24; arr[9] = 0.48; arr[10] = 0.86; arr[11] = 1.0;
      values.needsUpdate = true;
      renderer.render(scene, camera);
      const idlePixels = readFramePixels();

      let idleCycleEnvelopeRms = 0;
      for (let k = 1; k < 8; k++) {
        arr[5] = (k * Math.PI) / 4;
        values.needsUpdate = true;
        renderer.render(scene, camera);
        const p = readFramePixels();
        const cmp = compareBuffers(p, idlePixels);
        if (cmp.rms > idleCycleEnvelopeRms) idleCycleEnvelopeRms = cmp.rms;
      }
      scene.remove(mesh);

      const rig = { mesh, values, camera, idlePixels, idleCycleEnvelopeRms, impostor };
      rigCache.set(key, rig);
      return rig;
    }

    function captureDataUrl() {
      return canvas.toDataURL('image/png');
    }

    window.__runWebglAudit = async function(casesPayload, wantStrips) {
      const out = { gl: glMeta, cases: {}, strips: {} };
      const stripCaseIds = new Set([
        'guard_hist_stationary_near_and_far',
        'guard_proc_stationary_near_and_far',
        'guard_one_shot_close_and_outgoing_blend',
        'relay_isolated_shot_and_leave_interrupt',
        'mounted_outrider_gaits_and_absent_action_clip',
        'pause_seek_replay_and_reset_reused_ids',
      ]);

      for (const c of casesPayload) {
        const sampleResults = [];
        let prevPixels = null;
        let prevPath = null;
        const capturedFrames = [];

        // Select up to 14 key frames if local diagnostic strips requested
        const stripStepSet = new Set();
        if (wantStrips && stripCaseIds.has(c.caseId)) {
          // Prioritize anomaly / outgoing-blend / seek / reset frames first
          for (const s of c.samples) {
            if (
              s.cpu.isReversingOneShot ||
              s.cpu.isArbitraryPhaseOutgoingBlend ||
              s.phaseLabel.startsWith('seek_') ||
              s.phaseLabel.startsWith('reset_') ||
              s.phaseLabel.startsWith('paused_0')
            ) {
              if (stripStepSet.size < 10) stripStepSet.add(s.stepIndex);
            }
          }
          const n = c.samples.length;
          const stepStride = Math.max(1, Math.floor(n / 10));
          for (let i = 0; i < n && stripStepSet.size < 14; i += stepStride) {
            stripStepSet.add(c.samples[i].stepIndex);
          }
        }

        for (const s of c.samples) {
          if (!s.cpu.rendered || s.cpu.displayPath === 'hidden') {
            renderer.clear();
            const px = readFramePixels();
            const fg = countForeground(px);
            sampleResults.push({
              stepIndex: s.stepIndex,
              rendered: {
                measured: true,
                viewport: [W, H],
                foregroundPixels: fg,
                diffFromIdleRms: 0,
                consecutiveFrameDiffRms: 0,
                weaponZoneDeltaPixels: 0,
                observedMotionState: 'hidden',
              },
            });
            prevPixels = null;
            prevPath = 'hidden';
            continue;
          }

          const rig = await ensureRig(s.cpu.displayPath, c.unitType, c.modelChoice);
          scene.add(rig.mesh);
          const arr = rig.values.array;
          arr[0] = 0; arr[1] = 0; arr[2] = 0; arr[3] = -0.35;
          arr[4] = s.cpu.aAnim[0];
          arr[5] = s.cpu.aAnim[1];
          arr[6] = s.cpu.aAnim[2];
          arr[7] = s.cpu.aAnim[3];
          arr[8] = 0.24; arr[9] = 0.48; arr[10] = 0.86; arr[11] = 1.0;
          rig.values.needsUpdate = true;
          renderer.render(scene, rig.camera);
          const px = readFramePixels();
          scene.remove(rig.mesh);

          const fg = countForeground(px);
          const vsIdle = compareBuffers(px, rig.idlePixels);
          const samePath = prevPath === s.cpu.displayPath && prevPixels !== null;
          const vsPrev = samePath ? compareBuffers(px, prevPixels) : { rms: 0, upperDelta: 0 };

          // Pure Stage 3 pixel-truth classification (zero reliance on clip IDs):
          // active_motion if consecutive rendered frame pixels changed by > 0.012 RMS
          const observedMotionState =
            fg === 0 ? 'hidden' : vsPrev.rms > 0.012 ? 'active_motion' : 'static';

          sampleResults.push({
            stepIndex: s.stepIndex,
            rendered: {
              measured: true,
              viewport: [W, H],
              foregroundPixels: fg,
              diffFromIdleRms: vsIdle.rms,
              idleCycleEnvelopeRms: rig.idleCycleEnvelopeRms,
              consecutiveFrameDiffRms: vsPrev.rms,
              weaponZoneDeltaPixels: vsIdle.upperDelta,
              observedMotionState,
            },
          });

          if (stripStepSet.has(s.stepIndex)) {
            capturedFrames.push({
              label: s.phaseLabel,
              displayPath: s.cpu.displayPath,
              aAnim: s.cpu.aAnim,
              diffFromIdleRms: vsIdle.rms,
              frameDiffRms: vsPrev.rms,
              dataUrl: captureDataUrl(),
            });
          }

          prevPixels = px;
          prevPath = s.cpu.displayPath;
        }

        out.cases[c.caseId] = sampleResults;

        // Composite compact local PNG strip on 2D canvas if requested
        if (wantStrips && capturedFrames.length > 0) {
          const cols = capturedFrames.length;
          const stripCanvas = document.createElement('canvas');
          stripCanvas.width = cols * W;
          stripCanvas.height = H + 36;
          const ctx = stripCanvas.getContext('2d');
          ctx.fillStyle = '#0c1018';
          ctx.fillRect(0, 0, stripCanvas.width, stripCanvas.height);
          for (let idx = 0; idx < cols; idx++) {
            const f = capturedFrames[idx];
            const img = new Image();
            await new Promise((res, rej) => {
              img.onload = res;
              img.onerror = rej;
              img.src = f.dataUrl;
            });
            ctx.drawImage(img, idx * W, 0, W, H);
            ctx.fillStyle = '#e2e8f0';
            ctx.font = '10px monospace';
            ctx.fillText(f.label.slice(0, 22), idx * W + 4, H + 13);
            ctx.fillStyle = '#94a3b8';
            ctx.fillText(
              'dIdle=' + f.diffFromIdleRms.toFixed(3) + ' dF=' + f.frameDiffRms.toFixed(3),
              idx * W + 4,
              H + 27,
            );
          }
          out.strips[c.caseId] = stripCanvas.toDataURL('image/png');
        }
      }

      return out;
    };

    window.__harnessReady = true;
  </script>
</body>
</html>`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const casesPayload = JSON.parse(await readFile(args.input, 'utf8'));

  const threePkgDir = path.resolve(args.root, 'packages/renderer/node_modules/three');
  const html = buildHarnessHtml();

  const server = await createServer({
    configFile: false,
    root: args.root,
    publicDir: path.resolve(args.root, 'assets'),
    logLevel: 'warn',
    resolve: {
      dedupe: ['three'],
      alias: [
        { find: /^three$/, replacement: path.join(threePkgDir, 'build/three.module.js') },
        { find: /^three\/(.*)/, replacement: path.join(threePkgDir, '$1') },
        { find: '@battlelab/scenario-schema', replacement: path.resolve(args.root, 'packages/scenario-schema/src/index.ts') },
        { find: '@battlelab/terrain', replacement: path.resolve(args.root, 'packages/terrain/src/index.ts') },
        { find: '@battlelab/simulation-core', replacement: path.resolve(args.root, 'packages/simulation-core/src/index.ts') },
        { find: '@battlelab/analytics', replacement: path.resolve(args.root, 'packages/analytics/src/index.ts') },
        { find: '@battlelab/renderer', replacement: path.resolve(args.root, 'packages/renderer/src/index.ts') },
      ],
    },
    optimizeDeps: {
      noDiscovery: true,
      include: [],
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: { allow: [args.root, process.cwd()] },
    },
    plugins: [
      {
        name: 'action-audit-harness',
        configureServer(srv) {
          srv.middlewares.use(async (req, res, next) => {
            if (req.url === '/' || req.url === '/index.html') {
              try {
                const transformed = await srv.transformIndexHtml(req.url, html);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(transformed);
              } catch (err) {
                next(err);
              }
              return;
            }
            next();
          });
        },
      },
    ],
  });

  await server.listen();
  const address = server.httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 5179;
  const baseUrl = `http://127.0.0.1:${port}/`;

  const executablePath =
    process.env.CHROMIUM_PATH ||
    (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

  const browser = await chromium.launch({
    executablePath,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const consoleErrors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 200, height: 200 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(45000);
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error('[browser console.error]', m.text());
        consoleErrors.push(m.text());
      }
    });
    page.on('pageerror', (e) => {
      console.error('[browser pageerror]', e.message);
      consoleErrors.push(e.message);
    });
    page.on('response', (r) => {
      if (!r.ok() && r.status() !== 304) {
        console.error('[browser http error]', r.status(), r.url());
        consoleErrors.push(`HTTP ${r.status()} ${r.url()}`);
      }
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => window.__harnessReady === true,
      null,
      { timeout: 30000 },
    );

    const result = await page.evaluate(
      ({ payload, wantStrips }) => window.__runWebglAudit(payload, wantStrips),
      { payload: casesPayload, wantStrips: Boolean(args.screenshots) },
    );

    if (args.screenshots && result.strips) {
      await mkdir(args.screenshots, { recursive: true });
      for (const [caseId, dataUrl] of Object.entries(result.strips)) {
        const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
        await writeFile(path.join(args.screenshots, `strip-${caseId}.png`), Buffer.from(b64, 'base64'));
      }
    }

    const cleanOutput = {
      browser: `Chromium ${browser.version()}`,
      gl: result.gl,
      consoleErrors,
      cases: result.cases,
    };
    await mkdir(path.dirname(args.output), { recursive: true });
    await writeFile(args.output, JSON.stringify(cleanOutput, null, 2));
    if (consoleErrors.length > 0) {
      console.error('WebGL audit console/network errors:', consoleErrors);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
