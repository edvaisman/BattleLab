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

export function buildBrassIndigoLod0(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.4, 0.72, 0.26, 0, 0.94, 0, 0x1e3a8a), // indigo two-tone parade coat
    box(0.42, 0.16, 0.28, 0, 1.06, 0, 0xeab308), // brass braided chest trim
    box(0.24, 0.42, 0.24, 0, 1.66, 0, 0x0f172a), // high ceremonial shako silhouette
    box(0.08, 0.18, 0.08, 0, 1.94, 0.08, 0xfef08a), // shako pompon
  ]);
}

export function buildBrassIndigoLod2Fallback(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.42, 1.15, 0.28, 0, 0.92, 0, 0x1e3a8a),
    box(0.24, 0.42, 0.24, 0, 1.66, 0, 0x0f172a)
  ]);
}

export function inspectBrassIndigoKit(): WearableKitMetrics {
  const g0 = buildBrassIndigoLod0();
  const g2 = buildBrassIndigoLod2Fallback();
  const lod0Triangles = Math.round(g0.attributes.position.count / 3);
  const lod2Triangles = Math.round(g2.attributes.position.count / 3);
  g0.dispose();
  g2.dispose();
  return { id: 'brass-indigo', license: 'MIT', externalAssetBytes: 0, lod0Triangles, lod2Triangles, optIn: true };
}
