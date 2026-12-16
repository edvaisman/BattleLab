import * as THREE from 'three';
import { UNIT_CATALOG, type UnitTypeId } from '@battlelab/scenario-schema';
import { CART_FOOTPRINT, CART_WHEEL_RADIUS, computeWheelSpin, type CartPose } from './DistrictCartKit.js';

/**
 * Procedural painted-wood period relay/freight cart kit (Issue #32 Delivery 2).
 * Selected deterministically from public faction/unit metadata (never scenario name or index):
 * modern club / pulse-weapon units use the civilian shuttle; earlier-period historical units
 * use this painted wood wagon with arched canvas tilt, cloth trim, and visible cargo.
 *
 * Original MIT procedural geometry, strictly inside CART_FOOTPRINT (<= 2.02 x 2.75 x 2.20 m),
 * batched in <= 5 InstancedMeshes with pose-derived spoked wooden wagon wheels.
 */

export type TransportStyle = 'shuttle' | 'period';

export function selectTransportStyle(factionId: string, unitType: UnitTypeId): TransportStyle {
  if (factionId === 'lumen_club' || factionId === 'cobalt_club') return 'shuttle';
  if (UNIT_CATALOG[unitType]?.visual.weapon === 'pulse') return 'shuttle';
  return 'period';
}

interface GeomPart {
  geo: THREE.BufferGeometry;
  r: number;
  g: number;
  b: number;
}

function mergeColoredParts(parts: GeomPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  const cached: { pos: Float32Array; norm: Float32Array; idx: Uint32Array | null; r: number; g: number; b: number }[] = [];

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
    cached.push({ pos, norm, idx, r: p.r, g: p.g, b: p.b });
    g.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (const p of cached) {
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

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  return g;
}

function buildPeriodWagonBodyGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [
    // Heavy timber wagon bed & twin longitudinal stringers
    { geo: boxAt(1.48, 0.20, 2.52, 0, 0.54, -0.04), r: 0.56, g: 0.42, b: 0.28 },
    { geo: boxAt(1.66, 0.14, 0.16, 0, 0.38, 0.78), r: 0.38, g: 0.28, b: 0.20 },
    { geo: boxAt(1.66, 0.14, 0.16, 0, 0.38, -0.82), r: 0.38, g: 0.28, b: 0.20 },
    // Painted wood sideboards with slatted upper rails (team-tinted panel zone)
    { geo: boxAt(0.11, 0.46, 2.40, -0.70, 0.86, -0.06), r: 0.92, g: 0.88, b: 0.82 },
    { geo: boxAt(0.11, 0.46, 2.40, 0.70, 0.86, -0.06), r: 0.92, g: 0.88, b: 0.82 },
    // Dark oak corner posts & headboard
    { geo: boxAt(1.46, 0.50, 0.12, 0, 0.88, 1.12), r: 0.48, g: 0.36, b: 0.24 },
    { geo: boxAt(1.46, 0.28, 0.10, 0, 0.78, -1.24), r: 0.48, g: 0.36, b: 0.24 },
    // Forward wooden draft shafts (inside maxHalfLength 1.375)
    { geo: boxAt(0.08, 0.08, 0.34, -0.44, 0.58, 1.20), r: 0.44, g: 0.33, b: 0.22 },
    { geo: boxAt(0.08, 0.08, 0.34, 0.44, 0.58, 1.20), r: 0.44, g: 0.33, b: 0.22 },
    // Visible lashed cargo: wooden supply crate + strapped barrel tucked in the rear-left corner
    { geo: boxAt(0.46, 0.34, 0.48, -0.36, 0.81, -0.86), r: 0.72, g: 0.57, b: 0.36 },
    { geo: boxAt(0.48, 0.05, 0.50, -0.36, 0.82, -0.86), r: 0.30, g: 0.24, b: 0.18 },
    { geo: boxAt(0.32, 0.30, 0.34, 0.38, 0.79, -0.92), r: 0.60, g: 0.44, b: 0.26 },
  ];
  return mergeColoredParts(parts);
}

function buildCanvasTiltGeometry(): THREE.BufferGeometry {
  // Arched 5-facet hooped canvas wagon tilt over forward/mid bay + team-colored cloth trim band
  const parts: GeomPart[] = [
    // Lower canvas side walls (warm unbleached linen)
    { geo: boxAt(0.08, 0.52, 1.44, -0.68, 1.34, 0.38), r: 0.92, g: 0.88, b: 0.78 },
    { geo: boxAt(0.08, 0.52, 1.44, 0.68, 1.34, 0.38), r: 0.92, g: 0.88, b: 0.78 },
    // Angled upper canvas shoulders
    { geo: boxAt(0.46, 0.10, 1.46, -0.46, 1.72, 0.38, 0, 0, 0.62), r: 0.95, g: 0.91, b: 0.82 },
    { geo: boxAt(0.46, 0.10, 1.46, 0.46, 1.72, 0.38, 0, 0, -0.62), r: 0.95, g: 0.91, b: 0.82 },
    // Crown ridge of the arched canvas tilt
    { geo: boxAt(0.58, 0.10, 1.48, 0, 1.88, 0.38), r: 0.97, g: 0.93, b: 0.85 },
    // Wooden hoop ribs protruding slightly for unmistakable covered-wagon silhouette
    { geo: boxAt(1.42, 0.06, 0.07, 0, 1.62, 1.06), r: 0.50, g: 0.38, b: 0.25 },
    { geo: boxAt(1.42, 0.06, 0.07, 0, 1.62, -0.30), r: 0.50, g: 0.38, b: 0.25 },
    // Front canvas flap
    { geo: boxAt(1.30, 0.54, 0.08, 0, 1.42, 1.08), r: 0.86, g: 0.82, b: 0.72 },
  ];
  return mergeColoredParts(parts);
}

function buildClothTrimAndStatusGeometry(): THREE.BufferGeometry {
  // Team-colored cloth pennant/valance strips along tilt flanks + readiness marker cushion in open rear bay
  const parts: GeomPart[] = [
    { geo: boxAt(0.06, 0.18, 1.44, -0.73, 1.16, 0.38), r: 1.0, g: 1.0, b: 1.0 },
    { geo: boxAt(0.06, 0.18, 1.44, 0.73, 1.16, 0.38), r: 1.0, g: 1.0, b: 1.0 },
    // Rear open-bay readiness cushion / status lantern
    { geo: boxAt(0.68, 0.18, 0.56, 0.02, 0.74, -0.62), r: 1.0, g: 1.0, b: 1.0 },
    // Crown heraldic crest bar visible from overhead
    { geo: boxAt(0.48, 0.10, 0.22, 0, 1.98, 0.38), r: 1.0, g: 1.0, b: 1.0 },
  ];
  return mergeColoredParts(parts);
}

function buildWoodenWagonWheelGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [];
  // Iron-tired wooden wagon wheel (slightly narrower wooden rim + 6 spokes)
  const tire = new THREE.CylinderGeometry(CART_WHEEL_RADIUS, CART_WHEEL_RADIUS, 0.14, 12, 1);
  tire.rotateZ(Math.PI / 2);
  parts.push({ geo: tire, r: 0.22, g: 0.20, b: 0.18 });

  const woodRim = new THREE.CylinderGeometry(CART_WHEEL_RADIUS * 0.82, CART_WHEEL_RADIUS * 0.82, 0.16, 12, 1);
  woodRim.rotateZ(Math.PI / 2);
  parts.push({ geo: woodRim, r: 0.58, g: 0.42, b: 0.26 });

  const hub = new THREE.CylinderGeometry(0.10, 0.10, 0.22, 8, 1);
  hub.rotateZ(Math.PI / 2);
  parts.push({ geo: hub, r: 0.44, g: 0.32, b: 0.20 });

  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    parts.push({ geo: boxAt(0.15, CART_WHEEL_RADIUS * 1.56, 0.055, 0, 0, 0, a, 0, 0), r: 0.66, g: 0.50, b: 0.32 });
  }
  return mergeColoredParts(parts);
}

function buildPeriodPassengerGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [
    { geo: boxAt(0.54, 0.52, 0.38, 0.02, 1.26, -0.62), r: 0.96, g: 0.96, b: 0.96 },
    { geo: boxAt(0.66, 0.16, 0.34, 0.02, 1.48, -0.62), r: 0.84, g: 0.84, b: 0.84 },
    { geo: boxAt(0.30, 0.32, 0.30, 0.02, 1.74, -0.62), r: 0.94, g: 0.83, b: 0.68 },
    { geo: boxAt(0.42, 0.10, 0.42, 0.02, 1.92, -0.62), r: 0.42, g: 0.36, b: 0.28 },
  ];
  return mergeColoredParts(parts);
}

function makeBatch(geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, capacity));
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

function flushBatch(mesh: THREE.InstancedMesh): void {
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

const UNSTAFFED_WOOD = new THREE.Color(0x635d56);
const CANVAS_STAFFED = new THREE.Color(0xf7f1e1);
const CANVAS_UNSTAFFED = new THREE.Color(0x888176);
const UNSTAFFED_STATUS = new THREE.Color(0x453b38);
const READY_STATUS = new THREE.Color(0xd3e19c);
const COOLDOWN_STATUS = new THREE.Color(0xe4bf79);
const WHITE = new THREE.Color(0xffffff);
const WHEEL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-0.87, -0.82],
  [0.87, -0.82],
  [-0.87, 0.78],
  [0.87, 0.78],
];

export class PeriodCartKit {
  readonly group = new THREE.Group();
  readonly capacity: number;
  readonly body: THREE.InstancedMesh;
  readonly tilt: THREE.InstancedMesh;
  readonly wheels: THREE.InstancedMesh;
  readonly trimStatus: THREE.InstancedMesh;
  readonly passengers: THREE.InstancedMesh;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly statusMat: THREE.MeshStandardMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly wheelDummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private disposed = false;

  constructor(capacity: number) {
    this.capacity = Math.max(0, capacity);
    this.group.name = 'Period relay cart kit';

    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.05,
    });
    this.statusMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.02,
    });

    const cap = Math.max(1, this.capacity);
    this.body = makeBatch(buildPeriodWagonBodyGeometry(), this.mat, cap, 'Period wagon body');
    this.tilt = makeBatch(buildCanvasTiltGeometry(), this.mat, cap, 'Period canvas tilt');
    this.wheels = makeBatch(buildWoodenWagonWheelGeometry(), this.mat, cap * 4, 'Period wagon wheels');
    this.trimStatus = makeBatch(buildClothTrimAndStatusGeometry(), this.statusMat, cap, 'Period cloth trim & status');
    this.passengers = makeBatch(buildPeriodPassengerGeometry(), this.mat, cap, 'Period wagon passengers');

    this.group.add(this.body, this.tilt, this.wheels, this.trimStatus, this.passengers);
    this.group.visible = this.capacity > 0;
  }

  get activeDrawCalls(): number {
    if (!this.group.visible || this.disposed) return 0;
    let n = 0;
    for (const m of [this.body, this.tilt, this.wheels, this.trimStatus, this.passengers]) {
      if (m.visible && m.count > 0) n++;
    }
    return n;
  }

  update(poses: readonly CartPose[]): void {
    if (this.disposed) return;
    const count = Math.min(poses.length, this.capacity);
    this.body.count = 0;
    this.tilt.count = 0;
    this.wheels.count = 0;
    this.trimStatus.count = 0;
    this.passengers.count = 0;

    for (let i = 0; i < count; i++) {
      const p = poses[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.angle, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();

      // Painted wood body retains warm wood tone blended with team paint when staffed
      const bodyColor = p.staffed ? this.tint.copy(p.teamColor).lerp(CANVAS_STAFFED, 0.25) : UNSTAFFED_WOOD;
      this.body.setMatrixAt(i, this.dummy.matrix);
      this.body.setColorAt(i, bodyColor);
      this.body.count = i + 1;

      // Arched canvas tilt stays warm unbleached linen (dimmed when unstaffed)
      this.tilt.setMatrixAt(i, this.dummy.matrix);
      this.tilt.setColorAt(i, p.staffed ? CANVAS_STAFFED : CANVAS_UNSTAFFED);
      this.tilt.count = i + 1;

      // Cloth trim & status marker
      const statusColor = !p.staffed ? UNSTAFFED_STATUS : p.ready ? READY_STATUS : COOLDOWN_STATUS;
      this.trimStatus.setMatrixAt(i, this.dummy.matrix);
      this.trimStatus.setColorAt(i, statusColor);
      this.trimStatus.count = i + 1;

      if (p.hasPassenger) {
        const pi = this.passengers.count++;
        this.passengers.setMatrixAt(pi, this.dummy.matrix);
        this.passengers.setColorAt(pi, p.teamColor);
      }

      const c = Math.cos(p.angle);
      const s = Math.sin(p.angle);
      const spin = computeWheelSpin(p.x, p.z, p.angle);
      for (let w = 0; w < 4; w++) {
        const [dx, dz] = WHEEL_OFFSETS[w];
        const wi = this.wheels.count++;
        this.wheelDummy.position.set(p.x + c * dx + s * dz, p.y + CART_WHEEL_RADIUS, p.z - s * dx + c * dz);
        this.wheelDummy.rotation.order = 'YXZ';
        this.wheelDummy.rotation.set(spin, p.angle, 0);
        this.wheelDummy.scale.set(1, 1, 1);
        this.wheelDummy.updateMatrix();
        this.wheels.setMatrixAt(wi, this.wheelDummy.matrix);
        this.wheels.setColorAt(wi, WHITE);
      }
    }

    flushBatch(this.body);
    flushBatch(this.tilt);
    flushBatch(this.wheels);
    flushBatch(this.trimStatus);
    flushBatch(this.passengers);
    this.group.visible = count > 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    for (const m of [this.body, this.tilt, this.wheels, this.trimStatus, this.passengers]) {
      m.dispose();
      m.geometry.dispose();
    }
    this.mat.dispose();
    this.statusMat.dispose();
  }
}

export { CART_FOOTPRINT };
