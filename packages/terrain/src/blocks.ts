export interface Block {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
}

/** A fixed street lattice. The 30-unit clear lanes fit compact columns. */
export function districtBlocks(expanded = false, streets?: 'regular') {
  const blocks: Block[] = [];
  const extentX = expanded ? 210 : 150,
    extentZ = expanded ? 150 : 90;
  for (let z = -extentZ; z <= extentZ; z += 60)
    for (let x = -extentX; x <= extentX; x += 60) {
      // A 16-unit pinch on the central avenue. Side streets remain 30 wide.
      blocks.push({
        x,
        z,
        halfX: !streets && Math.abs(x) === 30 && z === 30 ? 22 : 15,
        halfZ: 15,
        height: 8 + (((x + z + 240) / 60) % 3) * 2,
      });
    }
  return blocks;
}

export function blockAt(blocks: Block[], x: number, z: number, r: number) {
  if (!blocks.length) return;
  const cols = blocks.length === 48 ? 8 : 6;
  const col = Math.round((x - blocks[0].x) / 60),
    row = Math.round((z - blocks[0].z) / 60);
  if (col < 0 || col >= cols || row < 0 || row >= blocks.length / cols) return;
  const b = blocks[row * cols + col];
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
