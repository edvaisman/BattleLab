import * as THREE from 'three';
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';

/**
 * Deterministic, tileable procedural battlefield ground surface kit (MIT, zero external files).
 *
 * Provides three mipmapped 256x256 RGBA DataTextures (RGB = subdued albedo, A = micro-height relief)
 * blended in a single shared-mesh terrain draw call for V3:
 *  - Worn courtyard stone paving with intentional tonal variation and dirt/wear patches
 *  - Packed earth roads with soft worn edges
 *  - Irregular multi-scale grassland with zero repeating checker artifacts
 *
 * Selection is driven strictly by terrain surfaces, enclosure geometry, and world coordinates.
 */

export const GROUND_TEXTURE_SIZE = 256;
export const GROUND_TEXTURE_COUNT = 3;
export const GROUND_TEXTURE_BYTES =
  GROUND_TEXTURE_SIZE * GROUND_TEXTURE_SIZE * 4 * GROUND_TEXTURE_COUNT;

export interface GroundSurfaceHandle {
  courtyardTex: THREE.DataTexture;
  roadTex: THREE.DataTexture;
  grassTex: THREE.DataTexture;
  textureBytes: number;
  releaseDeviceResources(): void;
  dispose(): void;
}

/** Deterministic integer hash in [0, 1). */
function hash2(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth periodic 2D value noise on [0, period) x [0, period). */
function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = ((u % period) + period) % period;
  const y = ((v % period) + period) % period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/** Multi-octave periodic fBm in [0, 1]. */
function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise(u * p, v * p, p, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/** Non-periodic world-space smooth noise in [0, 1] for macro variation. */
export function worldFbm(x: number, z: number, seed: number): number {
  const sample = (sx: number, sz: number, s: number) => {
    const x0 = Math.floor(sx);
    const z0 = Math.floor(sz);
    const tx = sx - x0;
    const tz = sz - z0;
    const ux = tx * tx * (3 - 2 * tx);
    const uz = tz * tz * (3 - 2 * tz);
    const a = hash2(x0, z0, s);
    const b = hash2(x0 + 1, z0, s);
    const c = hash2(x0, z0 + 1, s);
    const d = hash2(x0 + 1, z0 + 1, s);
    return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
  };
  return (
    sample(x * 0.032, z * 0.032, seed) * 0.55 +
    sample(x * 0.078 + 13.7, z * 0.078 - 7.3, seed + 31) * 0.3 +
    sample(x * 0.17 - 4.1, z * 0.17 + 19.2, seed + 67) * 0.15
  );
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function makeDataTexture(data: Uint8Array, size: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tileable 256x256 worn medieval stone courtyard paving.
 * Staggered limestone/sandstone courses, per-stone warm/cool variation, dusty mortar joints,
 * and organic dirt/wear patches. Subdued values keep red/blue groups, shadows and gold objectives crisp.
 */
export function buildCourtyardPavingData(size = GROUND_TEXTURE_SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  const rows = 8;
  const cols = 6;

  for (let py = 0; py < size; py++) {
    const v = py / size;


    for (let px = 0; px < size; px++) {
      const u = px / size;
      // Subtle organic mortar wobble so stone courses never look like a rigid CAD grid
      const wobbleX = (periodicNoise(u * 8, v * 8, 8, 103) - 0.5) * 0.045;
      const wobbleY = (periodicNoise(u * 8, v * 8, 8, 211) - 0.5) * 0.045;

      const wy = ((v + wobbleY + 1) % 1) * rows;
      const wRow = Math.floor(wy);
      const wyFrac = wy - wRow;
      const wOff = (wRow % 2) * 0.5 + (hash2(wRow, 11, 901) - 0.5) * 0.18;
      const wCols = cols + (wRow % 3 === 0 ? 1 : 0);
      const wx = ((((u + wobbleX + 1) % 1) * wCols + wOff) % wCols + wCols) % wCols;
      const wCol = Math.floor(wx);
      const wxFrac = wx - wCol;

      // Distance to nearest mortar seam (softened, chipped edge)
      const edgeX = Math.min(wxFrac, 1 - wxFrac);
      const edgeY = Math.min(wyFrac, 1 - wyFrac);
      const seamWidthX = 0.055;
      const seamWidthY = 0.07;
      const chip = (periodicNoise(u * 32, v * 32, 32, 307) - 0.5) * 0.025;
      const sx = Math.max(0, Math.min(1, (edgeX + chip) / seamWidthX));
      const sy = Math.max(0, Math.min(1, (edgeY + chip) / seamWidthY));
      const stoneMask = Math.min(sx, sy);
      const smoothStone = stoneMask * stoneMask * (3 - 2 * stoneMask);

      // Per-stone muted limestone / weathered sandstone / slate variation
      const stoneTone = hash2(wCol, wRow, 409);
      const stoneWarm = hash2(wCol + 17, wRow + 29, 521) - 0.5;
      const micro = periodicFbm(u, v, 8, 4, 613);
      const wearPatch = periodicFbm(u, v, 2, 3, 733);
      // Soft dust/earth filling worn pockets across the paving
      const dustBlend = Math.max(0, Math.min(0.62, (wearPatch - 0.52) * 1.65));

      const baseLuma = 152 + (stoneTone - 0.5) * 32 + (micro - 0.5) * 22;
      let r = baseLuma + 7 + stoneWarm * 14;
      let g = baseLuma + 2 + stoneWarm * 7;
      let b = baseLuma - 9 - stoneWarm * 8;

      // Dusty earth mortar color
      const mortarR = 104 + (micro - 0.5) * 18;
      const mortarG = 95 + (micro - 0.5) * 16;
      const mortarB = 79 + (micro - 0.5) * 14;

      r = mortarR + (r - mortarR) * smoothStone;
      g = mortarG + (g - mortarG) * smoothStone;
      b = mortarB + (b - mortarB) * smoothStone;

      // Blend dusty wear patches over worn stone sections
      const dustR = 132 + (micro - 0.5) * 16;
      const dustG = 120 + (micro - 0.5) * 14;
      const dustB = 98 + (micro - 0.5) * 12;
      r = r + (dustR - r) * dustBlend;
      g = g + (dustG - g) * dustBlend;
      b = b + (dustB - b) * dustBlend;

      // Micro-height relief in alpha (high on intact stone faces, recessed in mortar & wear)
      const height = (0.28 + 0.58 * smoothStone * (1 - dustBlend * 0.55) + (micro - 0.5) * 0.16) * 255;

      const idx = (py * size + px) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = clampByte(height);
    }
  }
  return data;
}

/**
 * Tileable 256x256 packed-earth road texture with subtle wheel/foot wear grain and fine gravel.
 */
export function buildPackedRoadData(size = GROUND_TEXTURE_SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const broad = periodicFbm(u, v, 4, 3, 1103);
      // Anisotropic compacted soil streaks
      const streak = periodicFbm(u * 2.0, v * 0.5, 4, 3, 1217);
      const fine = periodicFbm(u, v, 16, 3, 1301);
      const pebble = periodicNoise(u * 48, v * 48, 48, 1409);
      const isPebble = pebble > 0.88 ? (pebble - 0.88) / 0.12 : 0;

      let r = 152 + (broad - 0.5) * 22 + (streak - 0.5) * 14 + (fine - 0.5) * 16;
      let g = 135 + (broad - 0.5) * 20 + (streak - 0.5) * 12 + (fine - 0.5) * 14;
      let b = 104 + (broad - 0.5) * 16 + (streak - 0.5) * 10 + (fine - 0.5) * 12;

      // Occasional muted gravel fleck
      r = r + (174 - r) * isPebble * 0.55;
      g = g + (165 - g) * isPebble * 0.55;
      b = b + (148 - b) * isPebble * 0.55;

      const height = (0.42 + (broad - 0.5) * 0.22 + (fine - 0.5) * 0.24 + isPebble * 0.28) * 255;

      const idx = (py * size + px) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = clampByte(height);
    }
  }
  return data;
}

/**
 * Tileable 256x256 irregular Mediterranean/temperate grassland texture.
 * Subdued olive-sage turf, irregular soil/clover mottling, and soft blade texture with no grid.
 */
export function buildGrasslandData(size = GROUND_TEXTURE_SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const macro = periodicFbm(u, v, 3, 3, 2111);
      const clump = periodicFbm(u, v, 8, 3, 2207);
      const blade = periodicNoise(u * 40, v * 40, 40, 2309);
      const dryMask = Math.max(0, Math.min(1, (macro - 0.54) * 2.1));

      // Subdued olive/meadow green
      let r = 104 + (clump - 0.5) * 20 + (blade - 0.5) * 16;
      let g = 125 + (clump - 0.5) * 22 + (blade - 0.5) * 18;
      let b = 70 + (clump - 0.5) * 14 + (blade - 0.5) * 12;

      // Blend warm muted ochre/dry grass tufts organically
      r = r + (134 - r) * dryMask * 0.45;
      g = g + (128 - g) * dryMask * 0.35;
      b = b + (80 - b) * dryMask * 0.38;

      const height = (0.45 + (clump - 0.5) * 0.26 + (blade - 0.5) * 0.28) * 255;

      const idx = (py * size + px) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = clampByte(height);
    }
  }
  return data;
}

/**
 * Computes per-vertex surface blend weights purely from terrain surfaces, enclosure geometry,
 * and world coordinates:
 *   x = courtyard paving weight [0..1]
 *   y = packed earth road weight [0..1]
 *   z = irregular grassland weight [0..1]
 *   w = macro wear / dirt variation [0..1]
 */
export function computeGroundWeights(terrain: BattlefieldTerrain, posAttr: THREE.BufferAttribute): Float32Array {
  const rows = terrain.rows;
  const cols = terrain.cols;
  const weights = new Float32Array(posAttr.count * 4);
  const box = terrain.enclosure;
  const seed = (terrain.config.seed | 0) ^ 0x51a7;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const idx = r * cols + col;
      const surf = terrain.surfaces[idx] as SurfaceType;
      const x = posAttr.getX(idx);
      const z = posAttr.getZ(idx);
      const slope = terrain.getSlopeMagnitude(x, z);

      // Soft 3x3 neighborhood road filter for organic worn road edges
      let roadHits = 0;
      let roadSamples = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = col + dc;
          if (cc < 0 || cc >= cols) continue;
          const weight = dr === 0 && dc === 0 ? 2.2 : dr === 0 || dc === 0 ? 1.0 : 0.65;
          roadSamples += weight;
          if (terrain.surfaces[rr * cols + cc] === SurfaceType.ROAD) roadHits += weight;
        }
      }
      const rawRoad = roadSamples > 0 ? roadHits / roadSamples : 0;

      const isWaterOrBridge =
        surf === SurfaceType.DEEP_WATER ||
        surf === SurfaceType.SHALLOW_WATER ||
        surf === SurfaceType.BRIDGE;
      const isSteepRock = surf === SurfaceType.ROCK || slope > 0.34;

      let courtyard = 0;
      let road = 0;
      let grass = 0;

      const macroWear = worldFbm(x, z, seed);
      const edgeNoise = (worldFbm(x * 1.9 + 31, z * 1.9 - 17, seed + 13) - 0.5) * 0.24;

      if (!isWaterOrBridge) {
        if (box) {
          // Signed distance inside the rectangular enclosure perimeter (metres)
          const dLeftRight = box.halfSpan - Math.abs(x);
          const dRear = z - box.rearZ;
          const dFront = terrain.fortLineZ - z;
          const distInside = Math.min(dLeftRight, dRear, dFront);
          if (distInside > -1.5) {
            // Feather courtyard paving cleanly right up to the inner wall base
            courtyard = Math.max(0, Math.min(1, (distInside + 1.0) / 3.2));
          }
        }

        // Packed earth road with worn organic edges
        if (rawRoad > 0.04) {
          road = Math.max(0, Math.min(1, (rawRoad + edgeNoise * 0.55) * 1.25));
        }

        // Roads passing through a courtyard blend into worn earth/cobble transition
        if (courtyard > 0 && road > 0) {
          courtyard *= 1 - road * 0.72;
        }

        // Soft 3x3 neighborhood dirt filter so dirt patches feather organically into textured earth + grass
        let dirtHits = 0;
        let dirtSamples = 0;
        if (surf === SurfaceType.DIRT || surf === SurfaceType.GRASS) {
          for (let dr = -1; dr <= 1; dr++) {
            const rr = r + dr;
            if (rr < 0 || rr >= rows) continue;
            for (let dc = -1; dc <= 1; dc++) {
              const cc = col + dc;
              if (cc < 0 || cc >= cols) continue;
              const wt = dr === 0 && dc === 0 ? 2.0 : dr === 0 || dc === 0 ? 1.0 : 0.65;
              dirtSamples += wt;
              if (terrain.surfaces[rr * cols + cc] === SurfaceType.DIRT) dirtHits += wt;
            }
          }
        }
        const softDirt = dirtSamples > 0 ? dirtHits / dirtSamples : 0;

        // Irregular grassland & worn dirt patches outside courtyard (always textured, never flat untextured tan)
        if (!isSteepRock) {
          const remain = Math.max(0, 1 - courtyard - road);
          if (surf === SurfaceType.GRASS || surf === SurfaceType.DIRT) {
            const dirtBlend = Math.max(0, Math.min(1, softDirt * 0.72 + (surf === SurfaceType.DIRT ? 0.16 : 0)));
            road = Math.min(1, road + remain * dirtBlend);
            grass = Math.max(0, 1 - courtyard - road);
          } else if (surf === SurfaceType.FOREST_FLOOR) {
            grass = Math.max(0, remain * 0.65);
          }
        }
      }

      // Courtyard wall-base dirt accumulation: slightly higher wear near enclosure walls
      let wear = macroWear;
      if (box && courtyard > 0.01) {
        const wallDist = Math.min(
          Math.abs(box.halfSpan - Math.abs(x)),
          Math.abs(z - box.rearZ),
          Math.abs(terrain.fortLineZ - z),
        );
        const wallDust = Math.max(0, 1 - wallDist / 8.5) * 0.42;
        wear = Math.min(1, wear * 0.78 + wallDust);
      }

      const o = idx * 4;
      weights[o] = courtyard;
      weights[o + 1] = road;
      weights[o + 2] = grass;
      weights[o + 3] = wear;
    }
  }
  return weights;
}

/**
 * Installs the single-draw V3 battlefield surface kit onto the shared terrain MeshStandardMaterial.
 * Preserves existing Three.js lighting, shadows, fog, vertex normals, water, bridges, and TerrainLod.
 */
export function installGroundSurfaceKit(
  terrain: BattlefieldTerrain,
  terrGeo: THREE.BufferGeometry,
  terrMat: THREE.MeshStandardMaterial,
): GroundSurfaceHandle {
  const posAttr = terrGeo.getAttribute('position') as THREE.BufferAttribute;
  const weights = computeGroundWeights(terrain, posAttr);
  terrGeo.setAttribute('aGroundWeights', new THREE.BufferAttribute(weights, 4));

  const courtyardTex = makeDataTexture(buildCourtyardPavingData(), GROUND_TEXTURE_SIZE);
  const roadTex = makeDataTexture(buildPackedRoadData(), GROUND_TEXTURE_SIZE);
  const grassTex = makeDataTexture(buildGrasslandData(), GROUND_TEXTURE_SIZE);

  // Neutralize base map/bumpMap on the material since the custom fragment pass blends the three kits
  terrMat.map = null;
  terrMat.bumpMap = null;
  terrMat.roughness = 0.93;
  terrMat.metalness = 0.02;

  const priorCompile = terrMat.onBeforeCompile.bind(terrMat);
  const priorKey = terrMat.customProgramCacheKey();
  terrMat.customProgramCacheKey = () => priorKey + '-ground-surface-kit-v1';

  terrMat.onBeforeCompile = (shader, renderer) => {
    priorCompile(shader, renderer);
    shader.uniforms.uCourtyardTex = { value: courtyardTex };
    shader.uniforms.uRoadTex = { value: roadTex };
    shader.uniforms.uGrassTex = { value: grassTex };

    shader.vertexShader =
      'attribute vec4 aGroundWeights;\nvarying vec4 vGroundWeights;\nvarying vec3 vGroundWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vGroundWeights = aGroundWeights;
        vGroundWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader =
      `uniform sampler2D uCourtyardTex;
      uniform sampler2D uRoadTex;
      uniform sampler2D uGrassTex;
      varying vec4 vGroundWeights;
      varying vec3 vGroundWorldPos;

      // Dual-scale rotated anti-tiling lookup to eliminate repeating checker artifacts
      vec4 sampleDualTile(sampler2D tex, vec2 wp, float scaleA, float scaleB, float macroMix) {
        vec2 uvA = wp / scaleA;
        // Prime-ratio rotated second octave (cos/sin of ~37 deg)
        vec2 rot = vec2(wp.x * 0.7986 - wp.y * 0.6018, wp.x * 0.6018 + wp.y * 0.7986);
        vec2 uvB = rot / scaleB + vec2(0.37, 0.61);
        vec4 sA = texture2D(tex, uvA);
        vec4 sB = texture2D(tex, uvB);
        return mix(sA, sB, clamp(macroMix, 0.22, 0.58));
      }
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 wp = vGroundWorldPos.xz;
          float wCourt = clamp(vGroundWeights.x, 0.0, 1.0);
          float wRoad  = clamp(vGroundWeights.y, 0.0, 1.0);
          float wGrass = clamp(vGroundWeights.z, 0.0, 1.0);
          float wear   = clamp(vGroundWeights.w, 0.0, 1.0);

          // Sample three tileable kits at prime-ratio dual scales (zero checker repetition)
          vec4 courtS = sampleDualTile(uCourtyardTex, wp, 9.5, 21.3, wear * 0.65);
          vec4 roadS  = sampleDualTile(uRoadTex, wp, 8.2, 19.7, 0.38 + wear * 0.25);
          vec4 grassS = sampleDualTile(uGrassTex, wp, 11.4, 27.9, 0.35 + wear * 0.32);

          // Blend organic dusty wear patches into courtyard paving
          vec3 courtCol = mix(courtS.rgb, roadS.rgb * vec3(0.92, 0.90, 0.87), smoothstep(0.46, 0.86, wear) * 0.55);

          // Subtle macro tonal variation across grassland & roads (subdued, no bright grid)
          float macroShade = 0.92 + 0.16 * wear;
          vec3 grassCol = grassS.rgb * macroShade;
          vec3 roadCol  = roadS.rgb * (0.94 + 0.12 * (1.0 - wear));

          // Modulate gently with terrain elevation/ambient vertex tint for natural hills
          float kitSum = min(1.0, wCourt + wRoad + wGrass);
          vec3 kitCol = (courtCol * wCourt + roadCol * wRoad + grassCol * wGrass) / max(0.0001, wCourt + wRoad + wGrass);

          // Preserve water, bridges, steep cliffs, and forest floor vertex colors cleanly
          diffuseColor.rgb = mix(diffuseColor.rgb, kitCol, kitSum);

          // Subtle close-range micro-relief contrast (fades cleanly by 65m to prevent shimmer)
          float camDist = distance(cameraPosition, vGroundWorldPos);
          float reliefFade = 1.0 - smoothstep(18.0, 68.0, camDist);
          float hVal = (courtS.a * wCourt + roadS.a * wRoad + grassS.a * wGrass) / max(0.0001, wCourt + wRoad + wGrass);
          float dhx = dFdx(hVal);
          float dhy = dFdy(hVal);
          float microShade = clamp(1.0 + (dhx * 1.35 - dhy * 1.15) * 0.55 * reliefFade * kitSum, 0.86, 1.14);
          diffuseColor.rgb *= microShade;
        }`,
      );
  };

  return {
    courtyardTex,
    roadTex,
    grassTex,
    textureBytes: GROUND_TEXTURE_BYTES,
    releaseDeviceResources() {
      courtyardTex.dispose();
      roadTex.dispose();
      grassTex.dispose();
    },
    dispose() {
      courtyardTex.dispose();
      roadTex.dispose();
      grassTex.dispose();
    },
  };
}
