import * as THREE from 'three';

// Keep one recipe for each new outfit, shared by the static inspection meshes
// and the animated, instanced crowd. Positions are in the kit's bind pose.
export type PaintedPart = readonly [
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  tint: number,
];

export function paintedGeometry(parts: readonly PaintedPart[]): THREE.BufferGeometry {
  const vertices = 36 * parts.length;
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * 3);
  let cursor = 0;
  for (const [w, h, d, x, y, z, hex] of parts) {
    const mesh = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const rgb = new THREE.Color(hex);
    const index = mesh.index!;
    for (let i = 0; i < index.count; i++) {
      const offset = index.getX(i) * 3;
      for (let j = 0; j < 3; j++) {
        position[cursor + j] = mesh.attributes.position.array[offset + j];
        normal[cursor + j] = mesh.attributes.normal.array[offset + j];
      }
      rgb.toArray(color, cursor);
      cursor += 3;
    }
    mesh.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.computeBoundingBox();
  return geometry;
}
