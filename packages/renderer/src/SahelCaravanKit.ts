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

export function buildSahelCaravanLod0(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.62, 0.8, 1.54, 0, 1.0, 0, 0xd97706), // quilted textile horse cloth
    box(0.64, 0.22, 1.56, 0, 0.72, 0, 0x1e3a8a), // indigo woven border stripe
    box(0.24, 0.5, 0.36, 0, 1.52, 0.64, 0x78350f), // mount head & woven browband
    box(0.46, 0.68, 0.34, 0, 1.66, -0.04, 0xfef3c7), // flowing cotton riding robe
    box(0.28, 0.24, 0.28, 0, 2.12, -0.04, 0x1e3a8a), // wrapped cloth headwrap
  ]);
}

export function buildSahelCaravanLod2Fallback(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.62, 0.82, 1.52, 0, 1.0, 0, 0xd97706),
    box(0.44, 0.85, 0.34, 0, 1.72, -0.04, 0xfef3c7)
  ]);
}

export function inspectSahelCaravanKit(): WearableKitMetrics {
  const g0 = buildSahelCaravanLod0();
  const g2 = buildSahelCaravanLod2Fallback();
  const lod0Triangles = Math.round(g0.attributes.position.count / 3);
  const lod2Triangles = Math.round(g2.attributes.position.count / 3);
  g0.dispose();
  g2.dispose();
  return { id: 'sahel-caravan', license: 'MIT', externalAssetBytes: 0, lod0Triangles, lod2Triangles, optIn: true };
}
