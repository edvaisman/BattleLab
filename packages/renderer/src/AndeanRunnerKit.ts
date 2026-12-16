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

export function buildAndeanRunnerCharacterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintedBox(0.36, 0.72, 0.24, 0, 0.96, 0, 0xb83a2d), // woven unku tunic
    tintedBox(0.4, 0.22, 0.28, 0, 1.05, 0, 0xe8c468), // geometric woven belt band
    tintedBox(0.24, 0.28, 0.24, 0, 1.52, 0, 0x3b2f2a), // head & woven headband
    tintedBox(0.28, 0.34, 0.16, 0, 1.12, -0.18, 0x4f7a65), // woven courier satchel
  ];
  return mergeSimple(parts);
}

export function buildAndeanRunnerLandmarkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintedBox(0.08, 2.2, 0.08, 0, 1.1, 0, 0x6e5136), // standard pole
    tintedBox(0.75, 0.55, 0.04, 0.4, 1.85, 0, 0xd97706), // geometric woven cloth banner (non-ceremonial)
    tintedBox(0.75, 0.16, 0.05, 0.4, 1.85, 0, 0x1d4ed8), // contrasting stripe
  ];
  return mergeSimple(parts);
}

export function inspectAndeanRunnerKit(): ProceduralKitSpec {
  const charGeo = buildAndeanRunnerCharacterGeometry();
  const lmGeo = buildAndeanRunnerLandmarkGeometry();
  const vertexCount = charGeo.attributes.position.count + lmGeo.attributes.position.count;
  const triangleCount = Math.round(vertexCount / 3);
  charGeo.dispose();
  lmGeo.dispose();
  return {
    id: 'andeanrunner',
    license: 'MIT',
    externalAssetBytes: 0,
    vertexCount,
    triangleCount,
  };
}
