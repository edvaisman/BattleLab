import * as THREE from 'three';
import type { BattlefieldTerrain, RockInstance, TreeInstance } from '@battlelab/terrain';

/** Hysteresis thresholds (camera height above terrain) for stable near <-> distant woodland LOD. */
export const WOODLAND_LOD_ENTER_DISTANT = 96;
export const WOODLAND_LOD_EXIT_DISTANT = 82;

export type TreeSpecies = 'oak' | 'pine' | 'cypress';
export type OutcropFamily = 'ledge' | 'crag' | 'cluster';

export interface WoodlandTreePlacement {
  sourceIndex: number;
  species: TreeSpecies;
  x: number;
  y: number;
  z: number;
  trunkRadius: number;
  canopyRadius: number;
  height: number;
  rotY: number;
}

export interface WoodlandRockPlacement {
  sourceIndex: number;
  family: OutcropFamily;
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotY: number;
}

export interface WoodlandLayout {
  treesBySpecies: Record<TreeSpecies, WoodlandTreePlacement[]>;
  rocksByFamily: Record<OutcropFamily, WoodlandRockPlacement[]>;
  totalTrees: number;
  totalRocks: number;
}

export function resolveWoodlandLod(currentlyDistant: boolean, cameraHeight: number): boolean {
  if (!currentlyDistant && cameraHeight >= WOODLAND_LOD_ENTER_DISTANT) return true;
  if (currentlyDistant && cameraHeight <= WOODLAND_LOD_EXIT_DISTANT) return false;
  return currentlyDistant;
}

function speciesForVariant(variant: number): TreeSpecies {
  if (variant === 1) return 'pine';
  if (variant === 2) return 'cypress';
  return 'oak';
}

function familyForRockIndex(index: number): OutcropFamily {
  const m = index % 3;
  if (m === 0) return 'ledge';
  if (m === 1) return 'crag';
  return 'cluster';
}

/** Pure deterministic planner mapping BattlefieldTerrain trees and rocks into species & outcrop families
 *  while preserving every original board location, radius, height, scale, and ground contact. */
export function buildWoodlandLayout(terrain: BattlefieldTerrain): WoodlandLayout {
  const treesBySpecies: Record<TreeSpecies, WoodlandTreePlacement[]> = {
    oak: [],
    pine: [],
    cypress: [],
  };
  const rocksByFamily: Record<OutcropFamily, WoodlandRockPlacement[]> = {
    ledge: [],
    crag: [],
    cluster: [],
  };

  for (let i = 0; i < terrain.trees.length; i++) {
    const t: TreeInstance = terrain.trees[i];
    const species = speciesForVariant(t.variant);
    treesBySpecies[species].push({
      sourceIndex: i,
      species,
      x: t.x,
      y: t.y,
      z: t.z,
      trunkRadius: t.trunkRadius,
      canopyRadius: t.canopyRadius,
      height: t.height,
      rotY: (i * 1.73) % (Math.PI * 2),
    });
  }

  for (let i = 0; i < terrain.rocks.length; i++) {
    const r: RockInstance = terrain.rocks[i];
    const family = familyForRockIndex(i);
    rocksByFamily[family].push({
      sourceIndex: i,
      family,
      x: r.x,
      y: r.y,
      z: r.z,
      scaleX: r.scaleX,
      scaleY: r.scaleY,
      scaleZ: r.scaleZ,
      rotY: r.rotY,
    });
  }

  return {
    treesBySpecies,
    rocksByFamily,
    totalTrees: terrain.trees.length,
    totalRocks: terrain.rocks.length,
  };
}

function hash1(n: number): number {
  let x = Math.imul(n | 0, 374761393) ^ 0x5bd1e995;
  x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

/** Merges multiple non-indexed BufferGeometries (position + normal) into one batched BufferGeometry. */
function mergePartGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    offset += pos.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

function perturbGeometry(geo: THREE.BufferGeometry, seed: number, ampX: number, ampY: number, ampZ: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    // Hash quantized vertex position so coincident vertices on seams move identically
    const kx = Math.round(vx * 100);
    const ky = Math.round(vy * 100);
    const kz = Math.round(vz * 100);
    const h = hash1(kx * 73856093 ^ ky * 19349663 ^ kz * 83492791 ^ seed);
    const s = (h - 0.5) * 2;
    pos.setXYZ(i, vx * (1 + s * ampX), vy * (1 + s * ampY), vz * (1 + s * ampZ));
  }
  geo.computeVertexNormals();
}

/** Oak canopy (unit radius = 1, unit height = 1 from y=0..1): broad multi-lobed asymmetric crown. */
function createOakCanopyGeo(distant: boolean): THREE.BufferGeometry {
  if (distant) {
    const g = new THREE.SphereGeometry(1.0, 7, 5);
    g.scale(1.05, 0.52, 1.02);
    g.translate(0, 0.5, 0);
    return g;
  }
  const lobes: Array<[number, number, number, number, number, number, number]> = [
    // [x, y, z, sx, sy, sz, seed]
    [0.0, 0.62, 0.0, 0.72, 0.44, 0.7, 11],
    [0.52, 0.44, 0.22, 0.54, 0.34, 0.52, 17],
    [-0.5, 0.48, 0.18, 0.56, 0.36, 0.5, 23],
    [0.14, 0.42, -0.5, 0.54, 0.34, 0.52, 29],
    [-0.18, 0.4, 0.48, 0.5, 0.32, 0.48, 37],
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, y, z, sx, sy, sz, seed] of lobes) {
    const g = new THREE.IcosahedronGeometry(1.0, 1);
    perturbGeometry(g, seed, 0.12, 0.1, 0.12);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    parts.push(g);
  }
  return mergePartGeometries(parts);
}

/** Pine canopy (unit radius = 1, unit height = 1 from y=0..1): 4 tiered conifer bough whorls. */
function createPineCanopyGeo(distant: boolean): THREE.BufferGeometry {
  if (distant) {
    const bot = new THREE.ConeGeometry(1.0, 0.72, 6);
    bot.translate(0, 0.36, 0);
    const top = new THREE.ConeGeometry(0.62, 0.52, 6);
    top.translate(0, 0.74, 0);
    return mergePartGeometries([bot, top]);
  }
  const tiers: Array<[number, number, number, number]> = [
    // [radius, height, yCenter, rotY]
    [1.02, 0.36, 0.18, 0.0],
    [0.84, 0.35, 0.42, 0.45],
    [0.62, 0.34, 0.65, 0.9],
    [0.38, 0.32, 0.85, 1.35],
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers.length; i++) {
    const [r, h, yc, ry] = tiers[i];
    const g = new THREE.ConeGeometry(r, h, 8, 1);
    perturbGeometry(g, 53 + i * 13, 0.09, 0.05, 0.09);
    g.rotateY(ry);
    g.translate(0, yc, 0);
    parts.push(g);
  }
  return mergePartGeometries(parts);
}

/** Cypress canopy (unit radius = 1, unit height = 1 from y=0..1): slender Mediterranean flame silhouette. */
function createCypressCanopyGeo(distant: boolean): THREE.BufferGeometry {
  if (distant) {
    const g = new THREE.ConeGeometry(0.95, 1.0, 6);
    g.translate(0, 0.5, 0);
    return g;
  }
  const low = new THREE.CylinderGeometry(0.92, 0.62, 0.36, 7);
  low.translate(0, 0.18, 0);
  const mid = new THREE.CylinderGeometry(0.76, 0.95, 0.38, 7);
  mid.translate(0, 0.52, 0);
  const tip = new THREE.ConeGeometry(0.76, 0.36, 7);
  tip.translate(0, 0.84, 0);
  for (const [i, p] of [low, mid, tip].entries()) {
    perturbGeometry(p, 97 + i * 19, 0.08, 0.04, 0.08);
  }
  return mergePartGeometries([low, mid, tip]);
}

/** Root-flared trunk (unit radius = 1 at mid-trunk, height = 1 from y=0..1). */
function createTrunkGeo(distant: boolean): THREE.BufferGeometry {
  if (distant) {
    const g = new THREE.CylinderGeometry(0.28, 0.46, 1.0, 5);
    g.translate(0, 0.5, 0);
    return g;
  }
  const base = new THREE.CylinderGeometry(0.42, 0.68, 0.25, 7);
  base.translate(0, 0.125, 0);
  const shaft = new THREE.CylinderGeometry(0.28, 0.42, 0.78, 7);
  shaft.translate(0, 0.61, 0);
  return mergePartGeometries([base, shaft]);
}

/** Three weathered outcrop rock families, seated at y=0..1. */
function createOutcropGeo(family: OutcropFamily): THREE.BufferGeometry {
  if (family === 'ledge') {
    // Stratified stepped limestone slab
    const bot = new THREE.CylinderGeometry(0.96, 1.12, 0.52, 7);
    perturbGeometry(bot, 131, 0.14, 0.08, 0.14);
    bot.translate(0, 0.24, 0);
    const top = new THREE.CylinderGeometry(0.72, 0.88, 0.42, 7);
    perturbGeometry(top, 137, 0.15, 0.09, 0.15);
    top.translate(0.12, 0.62, -0.06);
    return mergePartGeometries([bot, top]);
  }
  if (family === 'crag') {
    // Angular weathered granite tor
    const main = new THREE.DodecahedronGeometry(0.96, 0);
    perturbGeometry(main, 149, 0.18, 0.14, 0.18);
    main.scale(1.02, 0.82, 0.92);
    main.translate(0, 0.42, 0);
    const ridge = new THREE.OctahedronGeometry(0.58, 0);
    perturbGeometry(ridge, 157, 0.16, 0.12, 0.16);
    ridge.scale(1.05, 0.72, 0.85);
    ridge.translate(-0.34, 0.34, 0.22);
    return mergePartGeometries([main, ridge]);
  }
  // Clustered field outcrop (central boulder + two flank stones)
  const center = new THREE.IcosahedronGeometry(0.82, 0);
  perturbGeometry(center, 163, 0.16, 0.12, 0.16);
  center.scale(1.0, 0.76, 0.94);
  center.translate(0, 0.4, 0);
  const sideA = new THREE.DodecahedronGeometry(0.52, 0);
  perturbGeometry(sideA, 173, 0.15, 0.12, 0.15);
  sideA.scale(1.05, 0.64, 0.92);
  sideA.translate(0.62, 0.24, 0.24);
  const sideB = new THREE.DodecahedronGeometry(0.44, 0);
  perturbGeometry(sideB, 179, 0.15, 0.12, 0.15);
  sideB.scale(0.96, 0.58, 1.08);
  sideB.translate(-0.56, 0.2, -0.3);
  return mergePartGeometries([center, sideA, sideB]);
}

export interface WoodlandBuildResult {
  group: THREE.Group;
  layout: WoodlandLayout;
  batchCounts: {
    treeNearDrawCalls: number;
    treeDistantDrawCalls: number;
    rockDrawCalls: number;
  };
  update(cameraHeight: number): void;
  disposables: Array<{ dispose(): void }>;
}

/** Builds species-batched oak, pine, and cypress silhouettes with hysteresis distant LOD
 *  plus a 3-family weathered rock outcrop set, preserving all board positions and contacts. */
export function buildWoodlandKit(terrain: BattlefieldTerrain): WoodlandBuildResult {
  const group = new THREE.Group();
  group.name = 'woodland_silhouettes_kit';
  const nearGroup = new THREE.Group();
  nearGroup.name = 'woodland_near';
  const distantGroup = new THREE.Group();
  distantGroup.name = 'woodland_distant';
  distantGroup.visible = false;
  const rockGroup = new THREE.Group();
  rockGroup.name = 'woodland_outcrops';
  group.add(nearGroup, distantGroup, rockGroup);

  const disposables: Array<{ dispose(): void }> = [];
  const layout = buildWoodlandLayout(terrain);

  let treeNearDrawCalls = 0;
  let treeDistantDrawCalls = 0;
  let rockDrawCalls = 0;

  if (layout.totalTrees > 0) {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5a402a',
      roughness: 0.95,
      metalness: 0.01,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      roughness: 0.89,
      metalness: 0.01,
      flatShading: true,
    });
    disposables.push(trunkMat, foliageMat);

    const castShadows = layout.totalTrees < 700;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // 1. Single batched trunk InstancedMesh for all trees (near & distant variants)
    const trunkNearGeo = createTrunkGeo(false);
    const trunkDistGeo = createTrunkGeo(true);
    const trunkNearMesh = new THREE.InstancedMesh(trunkNearGeo, trunkMat, layout.totalTrees);
    const trunkDistMesh = new THREE.InstancedMesh(trunkDistGeo, trunkMat, layout.totalTrees);
    trunkNearMesh.castShadow = castShadows;
    trunkNearMesh.receiveShadow = true;
    trunkDistMesh.receiveShadow = true;

    let tIdx = 0;
    const speciesOrder: TreeSpecies[] = ['oak', 'pine', 'cypress'];
    for (const sp of speciesOrder) {
      for (const t of layout.treesBySpecies[sp]) {
        const trunkFrac = sp === 'cypress' ? 0.44 : sp === 'pine' ? 0.56 : 0.62;
        const trunkH = t.height * trunkFrac;
        dummy.position.set(t.x, t.y - 0.22, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(t.trunkRadius * 2.15, trunkH + 0.22, t.trunkRadius * 2.15);
        dummy.updateMatrix();
        trunkNearMesh.setMatrixAt(tIdx, dummy.matrix);
        trunkDistMesh.setMatrixAt(tIdx, dummy.matrix);
        tIdx++;
      }
    }
    trunkNearMesh.instanceMatrix.needsUpdate = true;
    trunkDistMesh.instanceMatrix.needsUpdate = true;
    trunkNearMesh.computeBoundingSphere();
    trunkDistMesh.computeBoundingSphere();
    nearGroup.add(trunkNearMesh);
    distantGroup.add(trunkDistMesh);
    disposables.push(trunkNearGeo, trunkDistGeo, trunkNearMesh, trunkDistMesh);
    treeNearDrawCalls++;
    treeDistantDrawCalls++;

    // 2. Species-batched canopies (1 near + 1 distant InstancedMesh per present species)
    for (const sp of speciesOrder) {
      const items = layout.treesBySpecies[sp];
      if (items.length === 0) continue;

      const nearGeo =
        sp === 'oak'
          ? createOakCanopyGeo(false)
          : sp === 'pine'
            ? createPineCanopyGeo(false)
            : createCypressCanopyGeo(false);
      const distGeo =
        sp === 'oak'
          ? createOakCanopyGeo(true)
          : sp === 'pine'
            ? createPineCanopyGeo(true)
            : createCypressCanopyGeo(true);

      const nearMesh = new THREE.InstancedMesh(nearGeo, foliageMat, items.length);
      const distMesh = new THREE.InstancedMesh(distGeo, foliageMat, items.length);
      nearMesh.name = `woodland_canopy_${sp}_near`;
      distMesh.name = `woodland_canopy_${sp}_distant`;
      nearMesh.castShadow = castShadows;
      nearMesh.receiveShadow = true;
      distMesh.receiveShadow = true;

      for (let i = 0; i < items.length; i++) {
        const t = items[i];
        const trunkFrac = sp === 'cypress' ? 0.32 : sp === 'pine' ? 0.36 : 0.42;
        const baseY = t.y + t.height * trunkFrac;
        const canopyH = t.height * (1 - trunkFrac + 0.08);
        const rx = sp === 'cypress' ? t.canopyRadius * 0.44 : t.canopyRadius * 0.96;

        dummy.position.set(t.x, baseY, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(rx, canopyH, rx);
        dummy.updateMatrix();
        nearMesh.setMatrixAt(i, dummy.matrix);
        distMesh.setMatrixAt(i, dummy.matrix);

        // Natural, slightly desaturated species palettes that preserve overhead formation contrast
        const v = t.sourceIndex;
        if (sp === 'oak') {
          col.setHSL(0.25 + (v % 5) * 0.011, 0.31, 0.25 + (v % 4) * 0.022);
        } else if (sp === 'pine') {
          col.setHSL(0.36 + (v % 4) * 0.009, 0.3, 0.19 + (v % 3) * 0.02);
        } else {
          col.setHSL(0.32 + (v % 3) * 0.008, 0.28, 0.17 + (v % 3) * 0.018);
        }
        nearMesh.setColorAt(i, col);
        distMesh.setColorAt(i, col);
      }

      nearMesh.instanceMatrix.needsUpdate = true;
      distMesh.instanceMatrix.needsUpdate = true;
      if (nearMesh.instanceColor) nearMesh.instanceColor.needsUpdate = true;
      if (distMesh.instanceColor) distMesh.instanceColor.needsUpdate = true;
      nearMesh.computeBoundingSphere();
      distMesh.computeBoundingSphere();
      nearGroup.add(nearMesh);
      distantGroup.add(distMesh);
      disposables.push(nearGeo, distGeo, nearMesh, distMesh);
      treeNearDrawCalls++;
      treeDistantDrawCalls++;
    }
  }

  // 3. Weathered rock outcrop families (batched by family)
  if (layout.totalRocks > 0) {
    const rockMat = new THREE.MeshStandardMaterial({
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    disposables.push(rockMat);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const families: OutcropFamily[] = ['ledge', 'crag', 'cluster'];
    for (const fam of families) {
      const items = layout.rocksByFamily[fam];
      if (items.length === 0) continue;
      const geo = createOutcropGeo(fam);
      const mesh = new THREE.InstancedMesh(geo, rockMat, items.length);
      mesh.name = `woodland_rock_${fam}`;
      mesh.receiveShadow = true;

      for (let i = 0; i < items.length; i++) {
        const r = items[i];
        // Seat rock slightly into hillside so slopes never expose floating undersides
        dummy.position.set(r.x, r.y - r.scaleY * 0.12, r.z);
        dummy.rotation.set(0.06 * ((r.sourceIndex % 3) - 1), r.rotY, 0.05 * ((r.sourceIndex % 4) - 1.5));
        dummy.scale.set(r.scaleX, r.scaleY, r.scaleZ);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        const tone = (r.sourceIndex % 5) * 0.018;
        if (fam === 'ledge') col.setRGB(0.51 + tone, 0.49 + tone, 0.44 + tone);
        else if (fam === 'crag') col.setRGB(0.45 + tone, 0.44 + tone, 0.42 + tone);
        else col.setRGB(0.47 + tone, 0.47 + tone * 1.1, 0.42 + tone);
        mesh.setColorAt(i, col);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      rockGroup.add(mesh);
      disposables.push(geo, mesh);
      rockDrawCalls++;
    }
  }

  let isDistant = false;
  return {
    group,
    layout,
    batchCounts: {
      treeNearDrawCalls,
      treeDistantDrawCalls,
      rockDrawCalls,
    },
    update(cameraHeight: number) {
      const next = resolveWoodlandLod(isDistant, cameraHeight);
      if (next !== isDistant) {
        isDistant = next;
        nearGroup.visible = !isDistant;
        distantGroup.visible = isDistant;
      }
    },
    disposables,
  };
}
