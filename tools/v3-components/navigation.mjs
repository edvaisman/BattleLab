import { init, NavMeshQuery } from 'recast-navigation';
import { generateSoloNavMesh } from 'recast-navigation/generators';
import { NavigationGrid } from '../../packages/terrain/src/navigation.ts';

const width = 48,
  height = 24;
function build(gap) {
  const blocked = new Uint8Array(width * height);
  const positions = [],
    indices = [];
  function rectangle(x, z, w, h) {
    const k = positions.length / 3;
    positions.push(x, 0, z, x, 0, z + h, x + w, 0, z + h, x + w, 0, z);
    indices.push(k, k + 1, k + 2, k + 2, k + 3, k);
  }
  rectangle(0, 0, 23, height);
  rectangle(25, 0, 23, height);
  if (gap) rectangle(23, 14, 2, gap);
  for (let i = 0; i < height; i++)
    if (i < 14 || i >= 14 + gap) blocked.fill(1, i * width + 23, i * width + 25);
  return { blocked, positions, indices };
}
function pathIsOpen(path, blocked) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 40);
    for (let j = 0; j <= steps; j++) {
      const t = j / (steps || 1);
      if (blocked[Math.floor(a.z + t * (b.z - a.z)) * width + Math.floor(a.x + t * (b.x - a.x))])
        return false;
    }
  }
  return true;
}
function check(kind, gap) {
  const { blocked, positions, indices } = build(gap);
  const start = performance.now();
  const grid = kind === 'grid' ? new NavigationGrid(width, height, blocked) : null;
  const mesh = grid
    ? null
    : generateSoloNavMesh(positions, indices, {
        cs: 0.25,
        ch: 0.2,
        walkableHeight: 5,
        walkableRadius: 1,
        walkableClimb: 0,
        minRegionArea: 1,
        mergeRegionArea: 2,
        maxSimplificationError: 0.35,
      }).navMesh;
  const query = grid ? null : new NavMeshQuery(mesh, { maxNodes: 2048 });
  const ready = performance.now();
  const n = 80;
  let reported = 0,
    arrived = 0,
    solidCrossing = 0;
  function world(cell) {
    return { x: (cell % width) + 0.5, y: 0, z: Math.floor(cell / width) + 0.5 };
  }
  try {
    for (let i = 0; i < n; i++) {
      const s = (2 + (i % 8)) * width + 4 + Math.floor(i / 8),
        e = (4 + (i % 6)) * width + 42;
      const expected = world(e);
      let path;
      if (grid) {
        path = grid.trace(s, e).map(world);
        if (!path.length) continue;
      } else {
        const result = query.computePath(world(s), expected);
        if (!result.success) continue;
        path = result.path;
      }
      reported++;
      const last = path.at(-1);
      if (last && Math.hypot(last.x - expected.x, last.z - expected.z) < 0.15) arrived++;
      if (!pathIsOpen(path, blocked)) solidCrossing++;
    }
    const result = {
      kind,
      gap,
      n,
      reported,
      arrived,
      solidCrossing,
      buildMs: ready - start,
      queriesMs: performance.now() - ready,
    };
    if (arrived !== (gap ? n : 0) || solidCrossing) throw Error(JSON.stringify(result));
    return result;
  } finally {
    query?.destroy();
    mesh?.destroy();
  }
}
export async function navigation() {
  const start = performance.now();
  await init();
  const initMs = performance.now() - start;
  const rows = [];
  for (const gap of [0, 5, 0]) for (const kind of ['grid', 'recast']) rows.push(check(kind, gap));
  return { initMs, rows };
}
