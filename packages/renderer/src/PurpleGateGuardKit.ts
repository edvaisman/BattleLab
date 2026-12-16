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

export function buildPurpleGateGuardLod0(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.42, 0.78, 0.28, 0, 0.9, 0, 0x581c87), // layered purple court tunic
    box(0.44, 0.14, 0.3, 0, 0.56, 0, 0xfbbf24), // patterned gold hem band
    box(0.5, 0.62, 0.14, 0, 1.02, -0.18, 0x7e22ce), // court cloak clear of stride
    box(0.28, 0.28, 0.28, 0, 1.54, 0, 0x3b0764), // distinctive court cap
  ]);
}

export function buildPurpleGateGuardLod2Fallback(): THREE.BufferGeometry {
  return mergeSimple([
    box(0.44, 1.25, 0.32, 0, 0.9, 0, 0x581c87),
    box(0.28, 0.28, 0.28, 0, 1.62, 0, 0xfbbf24)
  ]);
}

export function inspectPurpleGateGuardKit(): WearableKitMetrics {
  const g0 = buildPurpleGateGuardLod0();
  const g2 = buildPurpleGateGuardLod2Fallback();
  const lod0Triangles = Math.round(g0.attributes.position.count / 3);
  const lod2Triangles = Math.round(g2.attributes.position.count / 3);
  g0.dispose();
  g2.dispose();
  return { id: 'purple-gate', license: 'MIT', externalAssetBytes: 0, lod0Triangles, lod2Triangles, optIn: true };
}
