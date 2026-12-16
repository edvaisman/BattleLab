import * as THREE from 'three';

export interface GeomPart {
  geo: THREE.BufferGeometry;
  r: number;
  g: number;
  b: number;
}

export function mergeColoredParts(parts: GeomPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  const partsByColor: {
    pos: Float32Array;
    norm: Float32Array;
    idx: Uint32Array | null;
    r: number;
    g: number;
    b: number;
  }[] = [];

  for (const p of parts) {
    const g = p.geo;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position').array as Float32Array;
    const norm = g.getAttribute('normal').array as Float32Array;
    const idxAttr = g.getIndex();
    const vCount = pos.length / 3;
    const idx = idxAttr ? Uint32Array.from(idxAttr.array) : null;
    totalVerts += vCount;
    totalIndices += idx ? idx.length : vCount;
    partsByColor.push({ pos, norm, idx, r: p.r, g: p.g, b: p.b });
    g.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (const p of partsByColor) {
    const vCount = p.pos.length / 3;
    positions.set(p.pos, vOff * 3);
    normals.set(p.norm, vOff * 3);
    for (let i = 0; i < vCount; i++) {
      colors[(vOff + i) * 3] = p.r;
      colors[(vOff + i) * 3 + 1] = p.g;
      colors[(vOff + i) * 3 + 2] = p.b;
    }
    if (p.idx) {
      for (let i = 0; i < p.idx.length; i++) indices[iOff + i] = p.idx[i] + vOff;
      iOff += p.idx.length;
    } else {
      for (let i = 0; i < vCount; i++) indices[iOff + i] = vOff + i;
      iOff += vCount;
    }
    vOff += vCount;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

export function boxAt(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  g.translate(x, y, z);
  return g;
}

export function makeBatch(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  capacity: number,
  name: string,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, capacity));
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

export function flushBatch(mesh: THREE.InstancedMesh): void {
  mesh.visible = mesh.count > 0;
  if (!mesh.visible) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
    mesh.instanceColor.needsUpdate = true;
  }
}
