import * as THREE from 'three';
import { LifecycleState, unpackLifecycle, type BattleSimulation } from '@battlelab/simulation-core';
import type { DisplayMotion } from './DisplayMotion.js';

// Dedicated world-space marks, with no reads back from the renderer into rules.
const TAU = 2 * Math.PI;
const smoothAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
type Batch = THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;
function boxes(capacity: number, name: string, flat = false) {
  const material = flat
    ? new THREE.MeshBasicMaterial({ toneMapped: false })
    : new THREE.MeshStandardMaterial({ roughness: 0.88 });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, Math.max(1, capacity));
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = !flat;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}
function flush(mesh: Batch) {
  mesh.visible = !!mesh.count;
  if (!mesh.visible) return;
  for (const attr of [mesh.instanceMatrix, mesh.instanceColor])
    if (attr) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, mesh.count * attr.itemSize);
      attr.needsUpdate = true;
    }
}
function ring(sim: BattleSimulation) {
  const n = 144,
    positions: number[] = [],
    indices: number[] = [];
  for (const m of sim.mission!.current.score.zones) {
    const base = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i * TAU) / n;
      for (const r of [m.radius - Math.max(0.59, m.radius * 0.023), m.radius]) {
        const x = m.x + r * Math.cos(a),
          z = m.z + r * Math.sin(a);
        positions.push(x, sim.terrain.getHeight(x, z) + 0.35, z);
      }
      if (i) {
        const j = base + 2 * i;
        indices.push(j - 2, j - 1, j, j - 1, j + 1, j);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    color: '#ffcf68',
    side: THREE.DoubleSide,
    toneMapped: false,
    transparent: true,
    opacity: 0.91,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -1,
  });
  const result = new THREE.Mesh(geometry, material);
  result.name = 'Objective perimeter';
  return result;
}
export class MissionView {
  readonly group = new THREE.Group();
  readonly circle;
  readonly buildings: Batch;
  readonly guards: Batch;
  readonly transports: Batch;
  readonly flag = boxes(12, 'Claim pennant', true);
  readonly strip = boxes(10, 'Entry marker', true);
  readonly people: number;
  readonly platforms: number;
  private colors;
  private readonly tmp = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private lastTick = -1;
  private alpha = -1;
  private lastOwner = -2;
  private close = false;
  constructor(w: BattleSimulation) {
    const { groups } = w.mission!.current;
    this.people = w.agentCount;
    this.platforms = groups.reduce((n, g) => n + g.crews.length, 0);
    this.circle = ring(w);
    this.colors = w.scenario.armies.map((a) => new THREE.Color(a.primaryColor));
    this.buildings = boxes(12 * w.terrain.blocks.length, 'Market blocks');
    this.transports = boxes(this.platforms * 10, 'Crewed platforms');
    this.guards = boxes(
      groups.reduce((n, g) => n + (g.profile.panel ? g.active : 0), 0),
      'Guard panels',
    );
    this.group.add(this.circle, this.buildings, this.guards, this.transports, this.flag, this.strip);
    this.group.name = 'Mission';
    this.blocks(w);
    this.update(w, 1, 20);
  }
  private add(
    batch: Batch,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    angle: number,
    tint: THREE.Color | number,
  ) {
    const transform = this.tmp;
    transform.position.set(x, y, z);
    transform.rotation.y = angle;
    transform.scale.set(sx, sy, sz);
    transform.updateMatrix();
    batch.setMatrixAt(batch.count, transform.matrix);
    batch.setColorAt(batch.count++, typeof tint === 'number' ? this.color.set(tint) : tint);
  }
  private blocks(w: BattleSimulation) {
    const blocks = w.terrain.blocks;
    for (const [i, b] of blocks.entries()) {
      const y = w.terrain.getHeight(b.x, b.z),
        front = i % 2 ? 1 : -1;
      const paint = [0xac9176, 0xc4ae95, 0x927969, 0xd6c3a1, 0xacaca0][(i * 7) % 5];
      const roof = [0x825045, 0x514c4d, 0x9e7053, 0x626665][i % 4];
      const { x, z, halfX, halfZ, height: h } = b;
      this.add(this.buildings, x, y + h * 0.5 - 1, z, halfX * 2, h + 2, halfZ * 2, 0, paint);
      this.add(this.buildings, x, y + h, z, halfX * 2, 0.9, halfZ * 2, 0, roof);
      this.add(this.buildings, x + 5, y + h + 1, z - 3, 6, 2, 7, 0, paint);
      this.add(this.buildings, x + 5, y + h + 2, z - 3, 6.6, 0.5, 7.6, 0, 0x555358);
      this.add(this.buildings, x - 7, y + h + 1.3, z + 6, 3, 2.6, 4, 0, 0x83867d);
      for (const sign of [-1, 1]) {
        this.add(this.buildings, x + sign * (halfX - 0.45), y + h + 0.65, z, 0.9, 1.1, halfZ * 2, 0, paint);
        this.add(this.buildings, x, y + h * 0.67, z + sign * halfZ, 24, 1.6, 0.1, 0, 0x424b4e);
        this.add(this.buildings, x + sign * halfX, y + h * 0.67, z, 0.1, 1.6, 24, 0, 0x454647);
      }
      this.add(this.buildings, x - 4, y + 1.45, z + front * halfZ, 4, 3, 0.2, 0, 0x48413e);
    }
    flush(this.buildings);
  }
  private goal(w: BattleSimulation) {
    const t = w.terrain,
      m = w.mission!.spec,
      s = w.mission!.current,
      zones = s.score.zones;
    const key = zones.reduce((v, z) => v * 3 + z.leader + 1, 0);
    if (this.lastOwner !== key) {
      this.lastOwner = key;
      this.flag.count = 0;
      for (const zone of zones) {
        const { x, z, leader } = zone,
          y = t.getHeight(x, z);
        this.add(this.flag, x, y + 3.3, z, 0.23, 6.6, 0.23, 0, 0xf9da92);
        this.add(
          this.flag,
          x + 1.7,
          y + 5.55,
          z,
          3.4,
          2,
          0.2,
          0,
          leader === -1 ? 0xffcf68 : this.colors[leader],
        );
        this.add(this.flag, x + 1.7, y + 6.55, z, 3.4, 0.14, 0.2, 0, 0xffde91);
      }
      flush(this.flag);
    }
    const gate = t.fortifications[4];
    const claim = gate?.breached && m.opening === 'open' ? t.fortifications[5] : gate;
    this.strip.count = 0;
    if (claim && !claim.breached && m.opening !== 'sealed' && m.opening !== 'switch') {
      for (let i = 0; i < 10; i++) {
        const x = claim.centerX + (i - 4.5) * claim.length * 0.095,
          z = claim.centerZ + 7;
        this.add(
          this.strip,
          x,
          t.getHeight(x, z) + 0.24,
          z,
          claim.length * 0.079,
          0.25,
          1.2,
          0,
          i < Math.ceil((1 - claim.hp / claim.maxHp) * 10) ? 0x70dfc4 : 0xffcf68,
        );
      }
    }
    flush(this.strip);
  }
  update(w: BattleSimulation, alpha: number, height: number, motion?: DisplayMotion) {
    const close = height < (this.close ? 85 : 70);
    if (this.lastTick === w.tick && this.alpha === alpha && close === this.close) return;
    if (this.lastTick !== w.tick) this.goal(w);
    this.lastTick = w.tick;
    this.alpha = alpha;
    this.close = close;
    this.guards.count = 0;
    this.transports.count = 0;
    const state = w.mission!.current;
    let token = 0;
    for (const f of w.formations) {
      const g = state.groups[f.index],
        paint = this.colors[f.armyId];
      for (const crew of g.crews) {
        const p = motion?.crews?.[token++];
        const x = p ? p.x + (crew.x - p.x) * alpha : crew.x;
        const z = p ? p.z + (crew.z - p.z) * alpha : crew.z;
        const a = p ? smoothAngle(p.angle, crew.angle, alpha) : crew.angle;
        const y = w.terrain.getHeight(x, z),
          c = Math.cos(a),
          s = Math.sin(a);
        const box = (
          dx: number,
          dy: number,
          dz: number,
          bx: number,
          by: number,
          bz: number,
          tint: THREE.Color | number,
        ) => this.add(this.transports, x + c * dx + s * dz, y + dy, z - s * dx + c * dz, bx, by, bz, a, tint);
        const staffed = crew.active >= 2;
        box(0, 0.7, 0, 1.65, 0.65, 2.75, staffed ? paint : 0x635d56);
        box(0, 1.35, 0.55, 1.45, 0.7, 1.15, 0x526365);
        box(0, 1.77, 0.55, 1.65, 0.2, 1.35, staffed ? paint : 0x635d56);
        box(
          0,
          1.18,
          -0.62,
          1.15,
          0.3,
          0.75,
          !staffed ? 0x453b38 : crew.ready >= 20 && crew.availableAt <= w.tick ? 0xd3e19c : 0xe4bf79,
        );
        if (crew.passenger >= 0) {
          box(0, 1.56, -0.62, 0.6, 0.57, 0.45, paint);
          box(0, 2, -0.62, 0.41, 0.37, 0.4, 0xdcbd91);
        }
        for (const side of [-1, 1]) {
          box(side * 0.87, 0.38, -0.82, 0.27, 0.76, 0.74, 0x20252a);
          box(side * 0.87, 0.38, 0.8, 0.27, 0.76, 0.74, 0x20252a);
        }
      }
      if (!close || g.intent !== 'guard' || !g.profile.panel) continue;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE || w.mission!.carried[i]) continue;
        const k = i * 4,
          b = w.kinematicsB,
          p = w.prevPose,
          ky = motion?.previousHeight[i] ?? b[k];
        const a = motion ? smoothAngle(p[k + 2], b[k + 1], alpha) : b[k + 1];
        const x = p[k] + (w.kinematicsA[k] - p[k]) * alpha,
          z = p[k + 1] + (w.kinematicsA[k + 1] - p[k + 1]) * alpha;
        this.add(
          this.guards,
          x + 0.49 * Math.sin(a),
          ky + (b[k] - ky) * alpha + 1.08,
          z + 0.49 * Math.cos(a),
          0.79,
          1.05,
          0.12,
          a,
          paint,
        );
      }
    }
    flush(this.guards);
    flush(this.transports);
  }
  dispose() {
    this.group.removeFromParent();
    for (const mesh of [this.transports, this.guards, this.buildings, this.flag, this.strip]) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.circle.geometry.dispose();
    this.circle.material.dispose();
  }
}
