import * as THREE from 'three';

/**
 * Procedural low-poly civilian shuttle cart kit for V3 Market District & Village Relay.
 * All geometry is original (MIT), stays strictly within the existing transport footprint
 * (<= 2.02 m wide, <= 2.75 m long, <= 2.20 m tall), and batches across all carts in O(1)
 * draw calls (5 InstancedMeshes total regardless of whether 3, 60, or 120 carts exist).
 *
 * Wheel spin is derived purely from the current interpolated world pose (x, z, angle),
 * guaranteeing zero extra timers, zero motion while paused or stationary, and exact
 * restoration on seek or reset.
 */

export interface CartPose {
  x: number;
  y: number;
  z: number;
  angle: number;
  staffed: boolean;
  ready: boolean;
  hasPassenger: boolean;
  teamColor: THREE.Color;
}

export const CART_WHEEL_RADIUS = 0.38;
export const CART_FOOTPRINT = {
  maxHalfWidth: 1.01,
  maxHalfLength: 1.375,
  maxHeight: 2.2,
} as const;

export function computeWheelSpin(x: number, z: number, angle: number): number {
  // Project world position onto the cart's forward (+Z rotated by angle) axis:
  // forward = (sin(angle), cos(angle)). Pure function of pose => 0 motion when still/paused.
  return (x * Math.sin(angle) + z * Math.cos(angle)) / CART_WHEEL_RADIUS;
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
  const nonIndexedParts: { pos: Float32Array; norm: Float32Array; idx: Uint32Array | null; r: number; g: number; b: number }[] = [];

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
    nonIndexedParts.push({ pos, norm, idx, r: p.r, g: p.g, b: p.b });
    g.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (const p of nonIndexedParts) {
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
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  g.translate(x, y, z);
  return g;
}

function buildShuttleChassisGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [
    // Main lower deck / timber chassis bed (stays inside 1.54 x 2.66 m)
    { geo: boxAt(1.52, 0.24, 2.62, 0, 0.50, 0), r: 0.72, g: 0.68, b: 0.62 },
    // Under-axle beam front & rear
    { geo: boxAt(1.66, 0.14, 0.18, 0, 0.38, 0.80), r: 0.36, g: 0.33, b: 0.30 },
    { geo: boxAt(1.66, 0.14, 0.18, 0, 0.38, -0.82), r: 0.36, g: 0.33, b: 0.30 },
    // Lower side skirts (team-tinted panel zone via vertex color white)
    { geo: boxAt(0.14, 0.44, 2.54, -0.71, 0.80, 0), r: 0.96, g: 0.96, b: 0.96 },
    { geo: boxAt(0.14, 0.44, 2.54, 0.71, 0.80, 0), r: 0.96, g: 0.96, b: 0.96 },
    // Front dashboard apron & bumper rail
    { geo: boxAt(1.52, 0.56, 0.22, 0, 0.88, 1.20), r: 0.92, g: 0.92, b: 0.92 },
    { geo: boxAt(1.56, 0.14, 0.12, 0, 0.54, 1.31), r: 0.38, g: 0.35, b: 0.32 },
    // Forward driver cab bulkhead & bench (dark slate interior)
    { geo: boxAt(1.30, 0.52, 0.86, 0, 0.92, 0.52), r: 0.48, g: 0.52, b: 0.55 },
    // Open rear seating bay floor & wooden rear step
    { geo: boxAt(1.28, 0.12, 1.18, 0, 0.66, -0.62), r: 0.64, g: 0.54, b: 0.42 },
    { geo: boxAt(1.18, 0.08, 0.20, 0, 0.46, -1.27), r: 0.52, g: 0.44, b: 0.34 },
    // Rear backrest rail framing the open seat
    { geo: boxAt(1.48, 0.34, 0.12, 0, 0.96, -1.24), r: 0.82, g: 0.78, b: 0.72 },
    // Four slender canopy corner struts (forward & mid bay, leaving rear seat open)
    { geo: boxAt(0.08, 0.76, 0.08, -0.68, 1.38, 1.12), r: 0.40, g: 0.36, b: 0.31 },
    { geo: boxAt(0.08, 0.76, 0.08, 0.68, 1.38, 1.12), r: 0.40, g: 0.36, b: 0.31 },
    { geo: boxAt(0.08, 0.76, 0.08, -0.68, 1.38, -0.02), r: 0.40, g: 0.36, b: 0.31 },
    { geo: boxAt(0.08, 0.76, 0.08, 0.68, 1.38, -0.02), r: 0.40, g: 0.36, b: 0.31 },
  ];
  return mergeColoredParts(parts);
}

function buildShuttleCanopyGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [
    // Slightly pitched canvas canopy over forward cab & mid-deck (leaves rear seat visible from above)
    { geo: boxAt(1.56, 0.12, 1.34, 0, 1.76, 0.54), r: 1.0, g: 1.0, b: 1.0 },
    // Raised crown ridge along canopy center for readable silhouette
    { geo: boxAt(1.16, 0.12, 1.26, 0, 1.86, 0.54), r: 0.94, g: 0.94, b: 0.94 },
    // Side eaves / valance trim
    { geo: boxAt(0.06, 0.14, 1.34, -0.77, 1.67, 0.54), r: 0.84, g: 0.84, b: 0.84 },
    { geo: boxAt(0.06, 0.14, 1.34, 0.77, 1.67, 0.54), r: 0.84, g: 0.84, b: 0.84 },
    // Front awning lip
    { geo: boxAt(1.54, 0.10, 0.14, 0, 1.72, 1.24, 0.25, 0, 0), r: 0.88, g: 0.88, b: 0.88 },
  ];
  return mergeColoredParts(parts);
}

function buildSpokedWheelGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [];
  // Outer dark tire/iron rim (12-segment cylinder rotated so axle is along X)
  const rim = new THREE.CylinderGeometry(CART_WHEEL_RADIUS, CART_WHEEL_RADIUS, 0.22, 12, 1);
  rim.rotateZ(Math.PI / 2);
  parts.push({ geo: rim, r: 0.16, g: 0.18, b: 0.20 });

  // Inner wooden felloe ring
  const felloe = new THREE.CylinderGeometry(CART_WHEEL_RADIUS * 0.76, CART_WHEEL_RADIUS * 0.76, 0.24, 12, 1);
  felloe.rotateZ(Math.PI / 2);
  parts.push({ geo: felloe, r: 0.44, g: 0.35, b: 0.25 });

  // Central axle hub
  const hub = new THREE.CylinderGeometry(0.11, 0.11, 0.27, 8, 1);
  hub.rotateZ(Math.PI / 2);
  parts.push({ geo: hub, r: 0.62, g: 0.56, b: 0.46 });

  // Two cross-spokes so wheel rotation is visibly clear at ground level
  parts.push({ geo: boxAt(0.25, CART_WHEEL_RADIUS * 1.48, 0.065, 0, 0, 0), r: 0.74, g: 0.66, b: 0.54 });
  parts.push({ geo: boxAt(0.25, 0.065, CART_WHEEL_RADIUS * 1.48, 0, 0, 0), r: 0.74, g: 0.66, b: 0.54 });

  return mergeColoredParts(parts);
}

function buildStatusMarkerGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [
    // Open rear passenger bench cushion (primary availability & staffed indicator)
    { geo: boxAt(1.16, 0.20, 0.76, 0, 0.88, -0.64), r: 1.0, g: 1.0, b: 1.0 },
    // Small roof-edge beacon bar visible from overhead & phone zoom
    { geo: boxAt(0.64, 0.10, 0.18, 0, 1.96, 0.54), r: 1.0, g: 1.0, b: 1.0 },
  ];
  return mergeColoredParts(parts);
}

function buildPassengerGeometry(): THREE.BufferGeometry {
  const parts: GeomPart[] = [
    // Seated torso / tunic (tinted by teamColor via instanceColor)
    { geo: boxAt(0.56, 0.54, 0.40, 0, 1.32, -0.64), r: 0.98, g: 0.98, b: 0.98 },
    // Shoulders mantle for distinct human silhouette at phone zoom
    { geo: boxAt(0.68, 0.16, 0.34, 0, 1.54, -0.64), r: 0.88, g: 0.88, b: 0.88 },
    // Head (warm neutral tone mixed softly so silhouette pops against dark cab)
    { geo: boxAt(0.32, 0.34, 0.32, 0, 1.80, -0.64), r: 0.94, g: 0.84, b: 0.70 },
    // Cap / brim accent
    { geo: boxAt(0.38, 0.10, 0.38, 0, 1.98, -0.64), r: 0.76, g: 0.76, b: 0.76 },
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

const UNSTAFFED_BODY = new THREE.Color(0x635d56);
const UNSTAFFED_CANOPY = new THREE.Color(0x524d47);
const UNSTAFFED_STATUS = new THREE.Color(0x453b38);
const READY_STATUS = new THREE.Color(0xd3e19c);
const COOLDOWN_STATUS = new THREE.Color(0xe4bf79);
const WHEEL_NEUTRAL = new THREE.Color(0xffffff);
const WHEEL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-0.87, -0.82],
  [0.87, -0.82],
  [-0.87, 0.80],
  [0.87, 0.80],
];

export class DistrictCartKit {
  readonly group = new THREE.Group();
  readonly capacity: number;
  readonly chassis: THREE.InstancedMesh;
  readonly canopy: THREE.InstancedMesh;
  readonly wheels: THREE.InstancedMesh;
  readonly status: THREE.InstancedMesh;
  readonly passengers: THREE.InstancedMesh;
  private readonly sharedMat: THREE.MeshStandardMaterial;
  private readonly statusMat: THREE.MeshStandardMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly wheelDummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private disposed = false;

  constructor(capacity: number) {
    this.capacity = Math.max(0, capacity);
    this.group.name = 'District shuttle kit';

    this.sharedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.08,
    });
    this.statusMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.02,
    });

    const cap = Math.max(1, this.capacity);
    this.chassis = makeBatch(buildShuttleChassisGeometry(), this.sharedMat, cap, 'Shuttle chassis');
    this.canopy = makeBatch(buildShuttleCanopyGeometry(), this.sharedMat, cap, 'Shuttle canopy');
    this.wheels = makeBatch(buildSpokedWheelGeometry(), this.sharedMat, cap * 4, 'Shuttle wheels');
    this.status = makeBatch(buildStatusMarkerGeometry(), this.statusMat, cap, 'Shuttle availability');
    this.passengers = makeBatch(buildPassengerGeometry(), this.sharedMat, cap, 'Shuttle passengers');

    this.group.add(this.chassis, this.canopy, this.wheels, this.status, this.passengers);
    this.group.visible = this.capacity > 0;
  }

  get activeDrawCalls(): number {
    if (!this.group.visible || this.disposed) return 0;
    let n = 0;
    for (const m of [this.chassis, this.canopy, this.wheels, this.status, this.passengers]) {
      if (m.visible && m.count > 0) n++;
    }
    return n;
  }

  update(poses: readonly CartPose[]): void {
    if (this.disposed) return;
    const count = Math.min(poses.length, this.capacity);
    this.chassis.count = 0;
    this.canopy.count = 0;
    this.wheels.count = 0;
    this.status.count = 0;
    this.passengers.count = 0;

    for (let i = 0; i < count; i++) {
      const p = poses[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.angle, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();

      // Chassis & canopy
      const bodyColor = p.staffed ? p.teamColor : UNSTAFFED_BODY;
      const canopyColor = p.staffed ? this.tint.copy(p.teamColor).lerp(WHEEL_NEUTRAL, 0.14) : UNSTAFFED_CANOPY;

      this.chassis.setMatrixAt(i, this.dummy.matrix);
      this.chassis.setColorAt(i, bodyColor);
      this.chassis.count = i + 1;

      this.canopy.setMatrixAt(i, this.dummy.matrix);
      this.canopy.setColorAt(i, canopyColor);
      this.canopy.count = i + 1;

      // Status / open-seat availability marker
      const statusColor = !p.staffed ? UNSTAFFED_STATUS : p.ready ? READY_STATUS : COOLDOWN_STATUS;
      this.status.setMatrixAt(i, this.dummy.matrix);
      this.status.setColorAt(i, statusColor);
      this.status.count = i + 1;

      // Passenger silhouette (appears at most once per cart when carrying)
      if (p.hasPassenger) {
        const pi = this.passengers.count++;
        this.passengers.setMatrixAt(pi, this.dummy.matrix);
        this.passengers.setColorAt(pi, p.teamColor);
      }

      // 4 spoked wheels rotated strictly from current world pose (zero timers)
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
        this.wheels.setColorAt(wi, WHEEL_NEUTRAL);
      }
    }

    flushBatch(this.chassis);
    flushBatch(this.canopy);
    flushBatch(this.wheels);
    flushBatch(this.status);
    flushBatch(this.passengers);
    this.group.visible = count > 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    for (const m of [this.chassis, this.canopy, this.wheels, this.status, this.passengers]) {
      m.dispose();
      m.geometry.dispose();
    }
    this.sharedMat.dispose();
    this.statusMat.dispose();
  }
}
