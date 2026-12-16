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

export function buildLateRomanCourierCharacterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintedBox(0.55, 0.72, 1.45, 0, 1.02, 0, 0x7c5434), // cursus publicus mount torso
    tintedBox(0.24, 0.48, 0.36, 0, 1.48, 0.62, 0x6e472b), // mount neck & head
    tintedBox(0.46, 0.68, 0.34, 0, 1.64, -0.05, 0xc8b89a), // late-antique belted tunic
    tintedBox(0.52, 0.42, 0.42, 0, 1.72, -0.18, 0x8b2e2e), // riding chlamys cloak
    tintedBox(0.26, 0.24, 0.26, 0, 2.12, -0.05, 0x9a8c76), // Pannonian pillbox cap
  ];
  return mergeSimple(parts);
}

export function buildLateRomanCourierLandmarkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintedBox(0.98, 0.62, 0.98, 0, 0.31, 0, 0xd4c3a3), // mansio relay-house plaster base
    tintedBox(1.0, 0.26, 1.0, 0, 0.75, 0, 0xa84c32), // low Roman pantile roof
    tintedBox(0.22, 0.24, 0.22, 0, 0.96, 0, 0xe2d5be), // dispatch lantern
  ];
  return mergeSimple(parts);
}

export function inspectLateRomanCourierKit(): ProceduralKitSpec {
  const charGeo = buildLateRomanCourierCharacterGeometry();
  const lmGeo = buildLateRomanCourierLandmarkGeometry();
  const vertexCount = charGeo.attributes.position.count + lmGeo.attributes.position.count;
  const triangleCount = Math.round(vertexCount / 3);
  charGeo.dispose();
  lmGeo.dispose();
  return {
    id: 'lateromancourier',
    license: 'MIT',
    externalAssetBytes: 0,
    vertexCount,
    triangleCount,
  };
}
