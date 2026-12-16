import * as THREE from 'three';

export interface WearableKitMetrics {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly lod0Triangles: number;
  readonly lod2Triangles: number;
  readonly optIn: true;
}

function mergeSimple(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  const list = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let off = 0;
  for (const g of list) {
    g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, off * 3);
    norm.set(g.attributes.normal.array as Float32Array, off * 3);
    const c = g.attributes.color?.array as Float32Array | undefined;
    if (c) col.set(c, off * 3);
    else for (let i = 0; i < g.attributes.position.count * 3; i++) col[off * 3 + i] = 0.85;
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

function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function buildRoadPortersLod0(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.38, 0.64, 0.24, 0, 0.88, 0, 0x334155), // short indigo travel coat (hanten)
    box(0.32, 0.36, 0.26, 0, 1.06, -0.22, 0xb45309), // tied straw-wrapped travel load
    box(0.56, 0.14, 0.56, 0, 1.58, 0, 0xd6b87c), // wide woven sedge hat (kasa)
    box(0.28, 0.1, 0.28, 0, 1.68, 0, 0xc2a164), // conical kasa crown
  ]);
}

export function buildRoadPortersLod2Fallback(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.4, 1.1, 0.34, 0, 0.88, 0, 0x334155),
    box(0.58, 0.18, 0.58, 0, 1.6, 0, 0xd6b87c)
  ]);
}

export function inspectRoadPortersKit(): WearableKitMetrics {
  const g0 = buildRoadPortersLod0();
  const g2 = buildRoadPortersLod2Fallback();
  const lod0Triangles = Math.round(g0.attributes.position.count / 3);
  const lod2Triangles = Math.round(g2.attributes.position.count / 3);
  g0.dispose();
  g2.dispose();
  return { id: 'road-porters', license: 'MIT', externalAssetBytes: 0, lod0Triangles, lod2Triangles, optIn: true };
}
