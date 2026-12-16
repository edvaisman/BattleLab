import * as THREE from 'three';
import { overviewIndices } from './TerrainLod.js';
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';
import { createTerrainDetailTexture } from './ProceduralTextures.js';
import { installGroundSurfaceKit, type GroundSurfaceHandle } from './GroundSurfaceKit.js';
import { FortressView } from './FortressView.js';
import { buildRiverCrossings } from './RiverCrossingKit.js';
import { buildWoodlandKit, type WoodlandBuildResult } from './WoodlandKit.js';

export interface FortificationVisual {
  id: number;
  baseY: number;
  fullHeight: number;
  lastHpRatio: number;
  wasBreached: boolean;
}

export interface TerrainSceneHandle {
  group: THREE.Group;
  waterMesh: THREE.Mesh | null;
  fortificationVisuals: FortificationVisual[];
  fortress?: FortressView;
  releaseDeviceResources(): void;
  update(timeSec: number, terrain: BattlefieldTerrain, cameraHeight?: number): void;
  dispose(): void;
}

export function buildTerrainScene(
  terrain: BattlefieldTerrain,
  fortressTint?: string,
  useMissionArt = false,
): TerrainSceneHandle {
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

  const detailTex = useMissionArt ? null : createTerrainDetailTexture();
  if (detailTex) disposables.push(detailTex);
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detailTex,
    bumpMap: detailTex,
    bumpScale: 0.045,
    roughness: 0.94,
    metalness: 0.02,
  });
  let groundKit: GroundSurfaceHandle | undefined;
  if (useMissionArt) {
    groundKit = installGroundSurfaceKit(terrain, terrGeo, terrMat);
    disposables.push(groundKit);
  }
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

    if (useMissionArt) {
      const crossingsKit = buildRiverCrossings(terrain);
      group.add(crossingsKit.group);
      disposables.push(...crossingsKit.disposables);
    } else {
      // Production V2.1 fallback: simple timber/stone bridge arches & ford markers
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
  }

  // 4 & 5. Woodland Silhouettes & Weathered Outcrops (V3) or V2.1 fallback
  let woodland: WoodlandBuildResult | undefined;
  if (useMissionArt) {
    woodland = buildWoodlandKit(terrain);
    group.add(woodland.group);
    disposables.push(...woodland.disposables);
  }

  // 4. Instanced Trees (V2.1 fallback: 2 draw calls for entire forest)
  if (!useMissionArt && terrain.trees.length > 0) {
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

  // 5. Instanced Boulders (V2.1 fallback)
  if (!useMissionArt && terrain.rocks.length > 0) {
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
  // Batch the entire perimeter into one box mesh and one rubble mesh.
  // The transform tables only change on damage, a breach or a seek.
  let updateWalls: ((t: BattlefieldTerrain) => void) | undefined;
  let fortress: FortressView | undefined;
  if (terrain.fortifications.length > 0) {
    const count = terrain.fortifications.length;
    const merlons = (length: number) => Math.max(3, Math.floor(length / 4.2));
    const capacity = terrain.fortifications.reduce((n, w) => n + merlons(w.length) + 3, 0);
    const masonry = new THREE.MeshStandardMaterial({ roughness: 0.92, flatShading: true });
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(), masonry, capacity);
    const rubble = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.7, 0), masonry, 7 * count);
    boxes.castShadow = true;
    boxes.receiveShadow = rubble.receiveShadow = true;
    group.add(boxes, rubble);
    disposables.push(boxes, rubble, boxes.geometry, rubble.geometry, masonry);
    const pose = new THREE.Object3D();
    const stone = new THREE.Color('#a89f8e'),
      dark = new THREE.Color('#736a5b'),
      wood = new THREE.Color('#794328');
    for (const w of terrain.fortifications) {
      fortificationVisuals.push({
        id: w.id,
        baseY: w.baseY,
        fullHeight: w.height,
        lastHpRatio: -1,
        wasBreached: false,
      });
    }
    updateWalls = (t) => {
      let dirty = false;
      for (const v of fortificationVisuals) {
        const w = t.fortifications[v.id];
        const ratio = w.hp / w.maxHp;
        if (w.breached !== v.wasBreached || Math.abs(v.lastHpRatio - ratio) > 0.01) {
          v.wasBreached = w.breached;
          v.lastHpRatio = ratio;
          dirty = true;
        }
      }
      if (!dirty) return;
      boxes.count = rubble.count = 0;
      for (const w of t.fortifications) {
        const vertical = w.x0 === w.x1;
        const normal = w.face === 'west' || w.face === 'back' ? -1 : 1;
        const h = w.height * (0.48 + 0.52 * Math.max(0.35, w.hp / w.maxHp));
        const place = (along: number, y: number, across: number) => {
          pose.position.set(
            w.centerX + (vertical ? across * normal : along),
            w.baseY + y,
            w.centerZ + (vertical ? along : across * normal),
          );
        };
        if (w.breached) {
          for (let j = 0; j < 7; j++) {
            place((j / 6 - 0.5) * w.length * 0.76, 0.35, (((j * 37) % 10) - 5) * 0.35);
            pose.scale.set(1.3, 0.42 + (j % 3) * 0.14, 1.15);
            pose.rotation.set(j * 0.4, j * 1.1, j * 0.25);
            pose.updateMatrix();
            rubble.setColorAt(rubble.count, dark);
            rubble.setMatrixAt(rubble.count++, pose.matrix);
          }
          continue;
        }
        const box = (
          x: number,
          y: number,
          z: number,
          l: number,
          height: number,
          d: number,
          color: THREE.Color,
        ) => {
          place(x, y, z);
          pose.rotation.set(0, 0, 0);
          pose.scale.set(vertical ? d : l, height, vertical ? l : d);
          pose.updateMatrix();
          boxes.setColorAt(boxes.count, color);
          boxes.setMatrixAt(boxes.count++, pose.matrix);
        };
        // Foundations extend below the slope to avoid daylight under a wall.
        box(0, h / 2 - 1.5, 0, w.length + 0.04, h + 3, w.thickness, w.isGate ? wood : stone);
        box(0, h - 0.35, 0, w.length, 0.8, w.thickness + 0.55, dark);
        if (w.isGate) box(0, h - 0.35, 0, w.length + 0.6, 1.6, w.thickness + 1, stone);
        const n = merlons(w.length);
        for (let j = 0; j < n; j++)
          box(((j + 0.5) / n - 0.5) * w.length, h + 0.62, w.thickness * 0.4, 1.8, 1.35, 1.1, stone);
      }
      for (const mesh of [boxes, rubble]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.visible = mesh.count > 0;
        mesh.computeBoundingSphere();
      }
    };
    updateWalls(terrain);
    if(fortressTint&&terrain.enclosure){
      fortress=new FortressView(terrain,fortressTint,[boxes,rubble]);
      group.add(fortress.group);
      disposables.push(fortress);
    }
  }

  return {
    group,
    waterMesh,
    fortificationVisuals,
    fortress,
    releaseDeviceResources() {
      // Traversing the scene only visits the currently selected detail tiers.
      terrGeo.dispose();
      overview.dispose();
      groundKit?.releaseDeviceResources();
      fortress?.releaseDeviceResources();
    },
    update(timeSec: number, curTerrain: BattlefieldTerrain, cameraHeight = 0) {
      if (cameraHeight > 64) terrMesh.geometry = overview;
      else if (cameraHeight < 52) terrMesh.geometry = terrGeo;
      cover.visible = cameraHeight < 60;
      if (waterMesh) {
        waterMesh.position.y = curTerrain.waterLevel + Math.sin(timeSec * 1.6) * 0.06;
      }
      updateWalls?.(curTerrain);
      woodland?.update(cameraHeight);
      fortress?.update(curTerrain,cameraHeight);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
