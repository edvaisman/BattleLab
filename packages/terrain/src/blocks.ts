export interface Block {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
}

/** A fixed street lattice. The 30-unit clear lanes fit compact columns. */
export function districtBlocks() {
  const blocks: Block[] = [];
  for (let z = -90; z <= 90; z += 60)
    for (let x = -150; x <= 150; x += 60) {
      blocks.push({ x, z, halfX: 15, halfZ: 15, height: 8 + (((x + z + 240) / 60) % 3) * 2 });
    }
  return blocks;
}

export function blockAt(blocks: Block[], x: number, z: number, r: number) {
  if (!blocks.length) return;
  const col = Math.round((x + 150) / 60),
    row = Math.round((z + 90) / 60);
  if (col < 0 || col >= 6 || row < 0 || row >= 4) return;
  const b = blocks[row * 6 + col];
  return Math.abs(x - b.x) < b.halfX + r && Math.abs(z - b.z) < b.halfZ + r ? b : undefined;
}

// First normalized time on the finite segment, including contact at an endpoint.
export function segmentBox(
  x: number,
  z: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
) {
  const a = cx - x,
    b = cz - z;
  if (Math.abs(a) > Math.abs(dx) + hx || Math.abs(b) > Math.abs(dz) + hz) return Infinity;
  const tx0 = dx ? (a - hx) / dx : -Infinity,
    tx1 = dx ? (a + hx) / dx : Infinity;
  const tz0 = dz ? (b - hz) / dz : -Infinity,
    tz1 = dz ? (b + hz) / dz : Infinity;
  const first = Math.max(0, Math.min(tx0, tx1), Math.min(tz0, tz1));
  return first <= Math.min(1, Math.max(tx0, tx1), Math.max(tz0, tz1)) ? first : Infinity;
}
