import * as THREE from 'three';

export interface ProceduralKitSpec {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

function mergeSimple(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalPos = 0;
  const nonIndexed = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed) totalPos += g.attributes.position.count;
  const pos = new Float32Array(totalPos * 3);
  const norm = new Float32Array(totalPos * 3);
  const col = new Float32Array(totalPos * 3);
  let off = 0;
  for (const g of nonIndexed) {
    g.computeVertexNormals();
    const p = g.attributes.position.array as Float32Array;
    const n = g.attributes.normal.array as Float32Array;
    const c = g.attributes.color?.array as Float32Array | undefined;
    pos.set(p, off * 3);
    norm.set(n, off * 3);
    if (c) {
      col.set(c, off * 3);
    } else {
      for (let i = 0; i < g.attributes.position.count * 3; i++) col[off * 3 + i] = 0.85;
    }
    off += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingBox();
  return out;
}

function tintedBox(w: number, h: number, d: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const c = new THREE.Color(hex);
  const count = g.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function buildHeianFestivalCharacterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintedBox(0.42, 0.74, 0.28, 0, 0.94, 0, 0x3b5998), // layered kariginu travel robe
    tintedBox(0.48, 0.26, 0.3, 0, 1.06, 0, 0x9a3412), // wide sleeve overhang
    tintedBox(0.24, 0.34, 0.24, 0, 1.56, 0, 0x1e293b), // tall eboshi cap silhouette
  ];
  return mergeSimple(parts);
}

export function buildHeianFestivalLandmarkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintedBox(0.98, 0.56, 0.98, 0, 0.28, 0, 0xd6c7b2), // timber stall frame inside unit footprint
    tintedBox(0.98, 0.2, 0.98, 0, 0.66, 0, 0x991b1b), // dyed cloth canopy roof
    tintedBox(0.98, 0.14, 0.98, 0, 0.86, 0, 0xf5f0e6), // ridge banner valence
  ];
  return mergeSimple(parts);
}

export function inspectHeianFestivalKit(): ProceduralKitSpec {
  const charGeo = buildHeianFestivalCharacterGeometry();
  const lmGeo = buildHeianFestivalLandmarkGeometry();
  const vertexCount = charGeo.attributes.position.count + lmGeo.attributes.position.count;
  const triangleCount = Math.round(vertexCount / 3);
  charGeo.dispose();
  lmGeo.dispose();
  return {
    id: 'heianfestival',
    license: 'MIT',
    externalAssetBytes: 0,
    vertexCount,
    triangleCount,
  };
}
