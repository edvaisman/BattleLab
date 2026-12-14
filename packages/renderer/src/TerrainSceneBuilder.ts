import * as THREE from 'three';
import { overviewIndices } from './TerrainLod.js';
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';
import { createTerrainDetailTexture } from './ProceduralTextures.js';

export interface FortificationVisual {
  id: number;
  intactGroup: THREE.Group;
  rubbleGroup: THREE.Group;
  baseY: number;
  fullHeight: number;
  lastHpRatio: number;
  wasBreached: boolean;
}

export interface TerrainSceneHandle {
  group: THREE.Group;
  waterMesh: THREE.Mesh | null;
  fortificationVisuals: FortificationVisual[];
  update(timeSec: number, terrain: BattlefieldTerrain, cameraHeight?: number): void;
  dispose(): void;
}

export function buildTerrainScene(terrain: BattlefieldTerrain): TerrainSceneHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  // 1. Atmospheric Golden-Hour Mediterranean Sky Dome
  const skyGeo = new THREE.SphereGeometry(1650, 28, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#2c4b75') },
      uMidColor: { value: new THREE.Color('#8ea9c4') },
      uHorizonColor: { value: new THREE.Color('#e8d5b7') },
      uSunDir: { value: new THREE.Vector3(0.55, 0.36, -0.75).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uTopColor, smoothstep(0.24, 0.85, h));
        float sunDot = max(0.0, dot(dir, uSunDir));
        col += vec3(1.0, 0.88, 0.65) * pow(sunDot, 48.0) * 0.65;
        col += vec3(1.0, 0.94, 0.78) * smoothstep(0.9982, 0.9994, sunDot) * 1.1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. High-Resolution Vertex-Colored Terrain Surface
  const segX = terrain.cols - 1;
  const segZ = terrain.rows - 1;
  const terrGeo = new THREE.PlaneGeometry(terrain.width, terrain.depth, segX, segZ);
  terrGeo.rotateX(-Math.PI / 2);

  const posAttr = terrGeo.getAttribute('position');
  const colors = new Float32Array(posAttr.count * 3);
  const c = new THREE.Color();

  for (let r = 0; r < terrain.rows; r++) {
    for (let col = 0; col < terrain.cols; col++) {
      const idx = r * terrain.cols + col;
      const h = terrain.heights[idx];
      posAttr.setY(idx, h);

      const surf = terrain.surfaces[idx] as SurfaceType;
      const x = posAttr.getX(idx);
      const z = posAttr.getZ(idx);
      const slope = terrain.getSlopeMagnitude(x, z);
      const vary = Math.sin(x * 0.045) * Math.cos(z * 0.045) * 0.035;

      if (surf === SurfaceType.DEEP_WATER) {
        c.setRGB(0.18, 0.27, 0.31);
      } else if (surf === SurfaceType.SHALLOW_WATER) {
        c.setRGB(0.46, 0.43, 0.33);
      } else if (surf === SurfaceType.BRIDGE) {
        c.setRGB(0.51, 0.42, 0.31);
      } else if (surf === SurfaceType.ROAD) {
        c.setRGB(0.61 + vary, 0.54 + vary, 0.41 + vary);
      } else if (surf === SurfaceType.FOREST_FLOOR) {
        c.setRGB(0.32 + vary, 0.39 + vary, 0.22 + vary);
      } else if (surf === SurfaceType.ROCK || slope > 0.34) {
        c.setRGB(0.49 + vary, 0.47 + vary, 0.42 + vary);
      } else if (surf === SurfaceType.DIRT) {
        c.setRGB(0.55 + vary, 0.49 + vary, 0.35 + vary);
      } else {
        // Sunlit Mediterranean olive/golden grassland blended with elevation
        const elevT = Math.max(0, Math.min(1, h / 18));
        c.setRGB(0.42 + elevT * 0.12 + vary, 0.51 + elevT * 0.04 + vary, 0.27 + elevT * 0.05 + vary);
      }
      colors[idx * 3] = c.r;
      colors[idx * 3 + 1] = c.g;
      colors[idx * 3 + 2] = c.b;
    }
  }
  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();

  const detailTex = createTerrainDetailTexture();
  if (detailTex) disposables.push(detailTex);
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detailTex ?? undefined,
    bumpMap: detailTex ?? undefined,
    bumpScale: 0.045,
    roughness: 0.94,
    metalness: 0.02,
  });
  // Share static position, color, normal and UV buffers. Switching cameras changes
  // just the index buffer. Physics and the close surface retain the full height map.
  const overview = new THREE.BufferGeometry();
  for (const [key, attr] of Object.entries(terrGeo.attributes)) overview.setAttribute(key, attr);
  overview.setIndex(new THREE.BufferAttribute(overviewIndices(terrain), 1));
  const terrMesh = new THREE.Mesh<THREE.BufferGeometry>(terrGeo, terrMat);
  terrMesh.receiveShadow = true;
  terrMesh.name = 'battlefield-terrain';
  group.add(terrMesh);
  disposables.push(terrGeo, overview, terrMat);

  // Ground cover follows the seeded terrain surface. One static batch with a
  // distance fade keeps grass from flashing at the camera's detail threshold.
  const blade = new THREE.BufferGeometry();
  blade.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        -0.13, 0, 0, 0.0, 0, 0, -0.2, 0.22, 0.03, 0.0, 0, 0.04, 0.11, 0, 0.04, 0.1, 0.29, 0.03, 0, 0, -0.08,
        0, 0, 0.09, 0.04, 0.25, 0.12,
      ],
      3,
    ),
  );
  const straw = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  straw.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vec3 base=instanceMatrix[3].xyz;
      transformed.y*=1.-smoothstep(30.,60.,distance(cameraPosition,base));
      if(transformed.y>0.)vColor.rgb*=1.6;
    `,
    );
  };
  const cover = new THREE.InstancedMesh(
    blade,
    straw,
    Math.min(18000, Math.ceil(terrain.width * terrain.depth * 0.08)),
  );
  const patch = new THREE.Object3D(),
    shade = new THREE.Color();
  let state = terrain.config.seed;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  let planted = 0;
  for (let i = 0; i < cover.count; i++) {
    const x = (random() - 0.5) * terrain.width,
      z = (random() - 0.5) * terrain.depth;
    const surface = terrain.getSurfaceAt(x, z);
    if (surface !== SurfaceType.GRASS && surface !== SurfaceType.FOREST_FLOOR) continue;
    patch.position.set(x, terrain.getHeight(x, z) - 0.04, z);
    patch.rotation.y = random() * 6.28;
    patch.scale.setScalar(0.62 + random() * 0.82);
    patch.updateMatrix();
    cover.setMatrixAt(planted, patch.matrix);
    cover.setColorAt(planted++, shade.setHSL(0.17 + random() * 0.07, 0.35, 0.28 + random() * 0.14));
  }
  cover.count = planted;
  if (planted) group.add(cover);
  disposables.push(cover, blade, straw);

  // Seamless outer horizon skirt so battlefield blends smoothly into distant haze
  const skirtGeo = new THREE.RingGeometry(terrain.halfW * 0.96, 1500, 48);
  skirtGeo.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: '#6b7548',
    roughness: 0.98,
    metalness: 0.0,
  });
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.position.y = -0.35;
  group.add(skirtMesh);
  disposables.push(skirtGeo, skirtMat);

  // 3. River Water & Bridge Structures
  let waterMesh: THREE.Mesh | null = null;
  if (terrain.hasRiver) {
    const wGeo = new THREE.PlaneGeometry(terrain.width * 1.04, terrain.depth * 0.55, 64, 24);
    wGeo.rotateX(-Math.PI / 2);
    const wMat = new THREE.MeshStandardMaterial({
      color: '#256178',
      roughness: 0.22,
      metalness: 0.25,
      transparent: true,
      opacity: 0.84,
    });
    waterMesh = new THREE.Mesh(wGeo, wMat);
    waterMesh.position.y = terrain.waterLevel;
    waterMesh.receiveShadow = true;
    group.add(waterMesh);
    disposables.push(wGeo, wMat);

    // Build visible timber/stone bridge arches & railings for bridge crossings
    const deckMat = new THREE.MeshStandardMaterial({ color: '#7a5c3d', roughness: 0.88 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#59422b', roughness: 0.9 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#8a857b', roughness: 0.92 });
    disposables.push(deckMat, railMat, stoneMat);

    for (const crossing of terrain.crossings) {
      if (crossing.isBridge) {
        const deckGeo = new THREE.BoxGeometry(crossing.width, 0.55, crossing.length);
        const deck = new THREE.Mesh(deckGeo, deckMat);
        deck.position.set(crossing.x, 0.45, crossing.z);
        deck.receiveShadow = true;
        deck.castShadow = true;
        group.add(deck);
        disposables.push(deckGeo);

        // Side parapets & piers
        const railGeo = new THREE.BoxGeometry(0.65, 1.05, crossing.length);
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(railGeo, railMat);
          rail.position.set(crossing.x + side * (crossing.width * 0.5 - 0.35), 1.15, crossing.z);
          rail.castShadow = true;
          group.add(rail);
        }
        const pierGeo = new THREE.BoxGeometry(crossing.width + 0.8, 3.2, 2.2);
        for (const pz of [-crossing.length * 0.3, 0, crossing.length * 0.3]) {
          const pier = new THREE.Mesh(pierGeo, stoneMat);
          pier.position.set(crossing.x, -1.2, crossing.z + pz);
          group.add(pier);
        }
        disposables.push(railGeo, pierGeo);
      } else {
        // Shallow ford stepping markers along flanks
        const postGeo = new THREE.CylinderGeometry(0.18, 0.22, 2.2, 6);
        for (const side of [-1, 1]) {
          for (const pz of [-crossing.length * 0.4, crossing.length * 0.4]) {
            const post = new THREE.Mesh(postGeo, railMat);
            post.position.set(
              crossing.x + side * (crossing.width * 0.5),
              terrain.waterLevel + 0.9,
              crossing.z + pz,
            );
            group.add(post);
          }
        }
        disposables.push(postGeo);
      }
    }
  }

  // 4. Instanced Trees (2 draw calls for entire forest!)
  if (terrain.trees.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.45, 1.0, 6);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5a3e28', roughness: 0.95 });
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, terrain.trees.length);
    trunkMesh.castShadow = terrain.trees.length < 700;
    trunkMesh.receiveShadow = true;

    const canopyGeo = new THREE.DodecahedronGeometry(1.0, 1);
    const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, terrain.trees.length);
    canopyMesh.castShadow = terrain.trees.length < 700;
    canopyMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (let i = 0; i < terrain.trees.length; i++) {
      const t = terrain.trees[i];
      const trunkH = t.height * (t.variant === 2 ? 0.32 : 0.42);
      dummy.position.set(t.x, t.y - 0.2, t.z);
      dummy.rotation.set(0, (i * 1.73) % (Math.PI * 2), 0);
      dummy.scale.set(t.trunkRadius * 2.2, trunkH, t.trunkRadius * 2.2);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);

      // Canopy shape varies by species (oak broad, pine tall, cypress slender)
      const cx = t.variant === 2 ? t.canopyRadius * 0.42 : t.canopyRadius;
      const cy =
        t.variant === 2 ? t.height * 0.72 : t.variant === 1 ? t.height * 0.62 : t.canopyRadius * 0.95;
      dummy.position.set(t.x, t.y + trunkH + cy * 0.45, t.z);
      dummy.scale.set(cx, cy, cx);
      dummy.updateMatrix();
      canopyMesh.setMatrixAt(i, dummy.matrix);

      if (t.variant === 0) col.setHSL(0.27 + (i % 5) * 0.01, 0.36, 0.26 + (i % 4) * 0.025);
      else if (t.variant === 1) col.setHSL(0.35 + (i % 4) * 0.01, 0.34, 0.2 + (i % 3) * 0.02);
      else col.setHSL(0.32, 0.32, 0.18 + (i % 3) * 0.02);
      canopyMesh.setColorAt(i, col);
    }

    trunkMesh.instanceMatrix.needsUpdate = true;
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
    group.add(trunkMesh, canopyMesh);
    disposables.push(trunkMesh, canopyMesh);
    disposables.push(trunkGeo, trunkMat, canopyGeo, canopyMat);
  }

  // 5. Instanced Boulders
  if (terrain.rocks.length > 0) {
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: '#78756d', roughness: 0.94, flatShading: true });
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, terrain.rocks.length);
    rockMesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < terrain.rocks.length; i++) {
      const r = terrain.rocks[i];
      dummy.position.set(r.x, r.y + r.scaleY * 0.35, r.z);
      dummy.rotation.set(0.2 * (i % 3), r.rotY, 0.15 * (i % 4));
      dummy.scale.set(r.scaleX, r.scaleY, r.scaleZ);
      dummy.updateMatrix();
      rockMesh.setMatrixAt(i, dummy.matrix);
    }
    rockMesh.instanceMatrix.needsUpdate = true;
    group.add(rockMesh);
    disposables.push(rockMesh);
    disposables.push(rockGeo, rockMat);
  }

  // 6. Destructible Stone Fortifications (Walls, Towers, Gatehouse + Rubble Breaches)
  const fortificationVisuals: FortificationVisual[] = [];
  if (terrain.fortifications.length > 0) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c9588', roughness: 0.92, flatShading: true });
    const darkStoneMat = new THREE.MeshStandardMaterial({
      color: '#767066',
      roughness: 0.95,
      flatShading: true,
    });
    const gateWoodMat = new THREE.MeshStandardMaterial({ color: '#5c3c22', roughness: 0.88 });
    disposables.push(stoneMat, darkStoneMat, gateWoodMat);

    for (const seg of terrain.fortifications) {
      const intactGroup = new THREE.Group();
      intactGroup.position.set(seg.centerX, seg.baseY, seg.centerZ);

      const mainGeo = new THREE.BoxGeometry(seg.length - 0.2, seg.height, seg.thickness);
      const mainMesh = new THREE.Mesh(mainGeo, seg.isGate ? gateWoodMat : stoneMat);
      mainMesh.position.y = seg.height * 0.5 - 0.6;
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      intactGroup.add(mainMesh);
      disposables.push(mainGeo);

      // Crenelated merlons along top
      const merlonCount = Math.max(3, Math.floor(seg.length / 4.2));
      const merlonGeo = new THREE.BoxGeometry(1.7, 1.35, 1.1);
      disposables.push(merlonGeo);
      for (let m = 0; m < merlonCount; m++) {
        const mx = -seg.length * 0.42 + (m / Math.max(1, merlonCount - 1)) * (seg.length * 0.84);
        const merlon = new THREE.Mesh(merlonGeo, darkStoneMat);
        merlon.position.set(mx, seg.height + 0.05, seg.thickness * 0.42);
        merlon.castShadow = true;
        intactGroup.add(merlon);
      }

      if (seg.isGate) {
        // Stone lintel arch above wooden gate
        const archGeo = new THREE.BoxGeometry(seg.length + 0.6, 2.2, seg.thickness + 0.8);
        const arch = new THREE.Mesh(archGeo, stoneMat);
        arch.position.y = seg.height - 0.6;
        intactGroup.add(arch);
        disposables.push(archGeo);
      }

      // Passable rubble pile shown once breached
      const rubbleGroup = new THREE.Group();
      rubbleGroup.position.set(seg.centerX, seg.baseY, seg.centerZ);
      rubbleGroup.visible = seg.breached;
      const rubGeo = new THREE.DodecahedronGeometry(1.7, 0);
      disposables.push(rubGeo);
      for (let k = 0; k < 7; k++) {
        const rx = -seg.length * 0.38 + (k / 6) * seg.length * 0.76;
        const rz = (((k * 37) % 10) - 5) * 0.35;
        const chunk = new THREE.Mesh(rubGeo, darkStoneMat);
        chunk.position.set(rx, 0.35, rz);
        chunk.scale.set(1.3, 0.42 + (k % 3) * 0.14, 1.15);
        chunk.rotation.set(k * 0.4, k * 1.1, k * 0.25);
        chunk.receiveShadow = true;
        rubbleGroup.add(chunk);
      }

      intactGroup.visible = !seg.breached;
      group.add(intactGroup, rubbleGroup);
      fortificationVisuals.push({
        id: seg.id,
        intactGroup,
        rubbleGroup,
        baseY: seg.baseY,
        fullHeight: seg.height,
        lastHpRatio: 1,
        wasBreached: seg.breached,
      });
    }
  }

  return {
    group,
    waterMesh,
    fortificationVisuals,
    update(timeSec: number, curTerrain: BattlefieldTerrain, cameraHeight = 0) {
      if (cameraHeight > 64) terrMesh.geometry = overview;
      else if (cameraHeight < 52) terrMesh.geometry = terrGeo;
      cover.visible = cameraHeight < 60;
      if (waterMesh) {
        waterMesh.position.y = curTerrain.waterLevel + Math.sin(timeSec * 1.6) * 0.06;
      }
      for (let i = 0; i < fortificationVisuals.length; i++) {
        const fv = fortificationVisuals[i];
        const seg = curTerrain.fortifications[i];
        if (!seg) continue;
        if (seg.breached !== fv.wasBreached) {
          fv.wasBreached = seg.breached;
          fv.intactGroup.visible = !seg.breached;
          fv.rubbleGroup.visible = seg.breached;
        }
        if (!seg.breached) {
          const ratio = Math.max(0.35, seg.hp / Math.max(1, seg.maxHp));
          if (Math.abs(ratio - fv.lastHpRatio) > 0.01) {
            fv.lastHpRatio = ratio;
            fv.intactGroup.scale.y = 0.48 + 0.52 * ratio;
          }
        }
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
