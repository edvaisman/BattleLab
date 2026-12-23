import * as THREE from 'three';
import { LifecycleState, unpackLifecycle, withdrawalExits, type BattleSimulation } from '@battlelab/simulation-core';
import type { DisplayMotion } from './DisplayMotion.js';
import { sceneLandmark } from './SceneLandmark.js';
import { MarketBuildings } from './MarketBuildings.js';
import { resolveObjectiveFlagPalette } from './FieldStandardsKit.js';
import { DistrictCartKit, type CartPose } from './DistrictCartKit.js';
import { PeriodCartKit, selectTransportStyle } from './PeriodCartKit.js';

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
function perimeter(sim: BattleSimulation) {
  const wards = sim.mission!.spec.kind === 'occupation';
  const n = 144,
    positions: number[] = [],
    indices: number[] = [];
  const exits = withdrawalExits(sim);
  const shapes = exits.length ? exits : sim.mission!.current.score.zones;
  for (const m of shapes) {
    const base = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i * TAU) / n;
      const dx = Math.cos(a),
        dz = Math.sin(a);
      // n is divisible by eight so the projection includes all four corners.
      // The outer edge coincides with the exact street boundary used by scoring.
      const exit = 'halfX' in m;
      const scale = wards || exit ? Math.max(Math.abs(dx), Math.abs(dz)) : 1;
      const stroke = wards || exit ? 0.72 : Math.max(0.59, m.radius * 0.023);
      for (const inset of [stroke, 0]) {
        const x = m.x + ((exit ? m.halfX : m.radius) - inset) * dx / scale,
          z = m.z + ((exit ? m.halfZ : m.radius) - inset) * dz / scale;
        positions.push(x, sim.terrain.getHeight(x, z) + (wards ? 0.16 : 0.35), z);
      }
      if (i) {
        const j = base + 2 * i;
        indices.push(j - 2, j - 1, j, j - 1, j + 1, j);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (wards) geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(positions.length), 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: wards,
    color: wards ? '#ffffff' : '#ffcf68',
    side: THREE.DoubleSide,
    toneMapped: false,
    transparent: true,
    opacity: wards ? 0.78 : 0.91,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -1,
  });
  const result = new THREE.Mesh(geometry, material);
  result.visible = positions.length > 0;
  result.name = wards ? 'Town ward boundaries' : exits.length ? 'Home exits' : 'Objective perimeter';
  return result;
}
export class MissionView {
  readonly group = new THREE.Group();
  readonly circle;
  readonly buildings: MarketBuildings;
  readonly landmark: ReturnType<typeof sceneLandmark>;
  readonly guards: Batch;
  readonly transports: Batch;
  readonly cartKit?: DistrictCartKit;
  readonly periodCartKit?: PeriodCartKit;
  private useTransportFallback = false;
  private readonly cartPoses: CartPose[] = [];
  private readonly periodPoses: CartPose[] = [];
  readonly flag: Batch;
  readonly flagDetail: Batch;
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
    const { groups, score } = w.mission!.current;
    // Each non-ward zone draws three boxes and five trim pieces. An instance
    // count beyond the buffer can produce invalid geometry across the screen.
    const pennants = w.mission!.spec.kind === 'withdraw' ? 0 : score.zones.filter((z) => !z.ward).length;
    this.flag = boxes(pennants * 3, 'Claim pennant', true);
    this.flagDetail = boxes(pennants * 5, 'Claim pennant trim', true);
    this.people = w.agentCount;
    this.platforms = groups.reduce((n, g) => n + g.crews.length, 0);
    this.circle = perimeter(w);
    this.colors = w.scenario.armies.map((a) => new THREE.Color(a.primaryColor));
    this.landmark = sceneLandmark(w.scenario.id, w.terrain);
    if (this.landmark) this.group.add(this.landmark.art.group);
    const blocks = w.terrain.blocks.filter(b => b !== this.landmark?.replaced);
    this.buildings = new MarketBuildings(blocks, (x, z) => w.terrain.getHeight(x, z), {
      bellstone: w.mission!.spec.kind === 'occupation' || w.scenario.id.includes('bellstone'),
    });
    this.transports = boxes(this.platforms * 10, 'Crewed platforms');
    if (this.platforms > 0) {
      let shuttleCount = 0;
      let periodCount = 0;
      for (const f of w.formations) {
        const count = groups[f.index]?.crews.length ?? 0;
        if (count === 0) continue;
        const style = selectTransportStyle(w.scenario.armies[f.armyId].factionId, f.unitType);
        if (style === 'shuttle') shuttleCount += count;
        else periodCount += count;
      }
      try {
        if (shuttleCount > 0) {
          this.cartKit = new DistrictCartKit(shuttleCount);
          this.transports.add(this.cartKit.group);
        }
        if (periodCount > 0) {
          this.periodCartKit = new PeriodCartKit(periodCount);
          this.transports.add(this.periodCartKit.group);
        }
        if (this.cartKit || this.periodCartKit) {
          this.transports.material.visible = false;
        }
      } catch {
        this.cartKit?.dispose();
        this.periodCartKit?.dispose();
        this.cartKit = undefined;
        this.periodCartKit = undefined;
        this.useTransportFallback = true;
      }
    }
    this.guards = boxes(
      groups.reduce((n, g) => n + (g.profile.panel ? g.active : 0), 0),
      'Guard panels',
    );
    this.flag.add(this.flagDetail);
    this.group.add(this.circle, this.buildings.group, this.guards, this.transports, this.flag, this.strip);
    this.group.name = 'Mission';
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
  private goal(w: BattleSimulation) {
    const t = w.terrain,
      m = w.mission!.spec,
      s = w.mission!.current,
      zones = m.kind === 'withdraw' ? [] : s.score.zones;
    const key = zones.reduce((v, z) => v * 4 + (z.ward?.groups.every(Boolean) ? 3 : z.leader + 1), 0);
    if (this.lastOwner !== key) {
      this.lastOwner = key;
      this.flag.count = 0;
      this.flagDetail.count = 0;
      for (const [index, zone] of zones.entries()) {
        if (zone.ward) {
          const colors = this.circle.geometry.getAttribute('color');
          const count = colors.count / zones.length;
          const tint =
            zone.leader === -1
              ? this.color.set(zone.ward.groups.every(Boolean) ? 0xffcb66 : 0xb8c2c3)
              : this.color.copy(this.colors[zone.leader]).multiplyScalar(1.55);
          for (let j = index * count; j < (index + 1) * count; j++) colors.setXYZ(j, tint.r, tint.g, tint.b);
          colors.needsUpdate = true;
          continue;
        }
        const { x, z, leader } = zone,
          y = t.getHeight(x, z);
        const pal = resolveObjectiveFlagPalette(leader, this.colors);
        // Core 3 instances in this.flag (tall mast, horizontal pennant body, top trim)
        this.add(this.flag, x, y + 4.7, z, 0.28, 9.0, 0.28, 0, 0xf9da92);
        this.add(this.flag, x + 2.15, y + 7.7, z, 4.1, 2.2, 0.22, 0, pal.clothColor);
        this.add(this.flag, x + 2.15, y + 8.85, z, 4.15, 0.2, 0.24, 0, pal.trimColor);
        // Distinct monumental objective guidon detail (plinth, crown finial, lower trim, twin fly-streamers)
        this.add(this.flagDetail, x, y + 0.35, z, 1.5, 0.7, 1.5, 0, 0x8f887d);
        this.add(this.flagDetail, x, y + 9.45, z, 0.72, 0.72, 0.28, 0, 0xffde91);
        this.add(this.flagDetail, x + 2.15, y + 6.55, z, 4.15, 0.2, 0.24, 0, pal.trimColor);
        this.add(this.flagDetail, x + 5.05, y + 8.22, z, 1.85, 0.72, 0.18, 0, pal.streamerColor);
        this.add(this.flagDetail, x + 5.05, y + 7.18, z, 1.85, 0.72, 0.18, 0, pal.streamerColor);
      }
      flush(this.flag);
      flush(this.flagDetail);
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
    this.cartPoses.length = 0;
    this.periodPoses.length = 0;
    const state = w.mission!.current;
    let token = 0;
    for (const f of w.formations) {
      const g = state.groups[f.index],
        paint = this.colors[f.armyId];
      const style =
        g.crews.length > 0
          ? selectTransportStyle(w.scenario.armies[f.armyId].factionId, f.unitType)
          : 'period';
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
        if (this.cartKit || this.periodCartKit) {
          const pose: CartPose = {
            x,
            y,
            z,
            angle: a,
            staffed,
            ready: crew.ready >= 20 && crew.availableAt <= w.tick,
            hasPassenger: crew.passenger >= 0,
            teamColor: paint,
          };
          if (style === 'shuttle' && this.cartKit) this.cartPoses.push(pose);
          else if (style === 'period' && this.periodCartKit) this.periodPoses.push(pose);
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
    if (this.cartKit) {
      this.cartKit.group.visible = !this.useTransportFallback && this.cartPoses.length > 0;
      if (!this.useTransportFallback) this.cartKit.update(this.cartPoses);
    }
    if (this.periodCartKit) {
      this.periodCartKit.group.visible = !this.useTransportFallback && this.periodPoses.length > 0;
      if (!this.useTransportFallback) this.periodCartKit.update(this.periodPoses);
    }
  }
  setTransportFallback(fallback: boolean) {
    const hasKit = Boolean(this.cartKit || this.periodCartKit);
    this.useTransportFallback = fallback || !hasKit;
    this.transports.material.visible = this.useTransportFallback;
    // Playback can advance or seek while the box fallback is active. Restore
    // the current pose immediately, even when paused on the same frame.
    if (!this.useTransportFallback) {
      this.cartKit?.update(this.cartPoses);
      this.periodCartKit?.update(this.periodPoses);
    }
    if (this.cartKit) this.cartKit.group.visible = !this.useTransportFallback && this.cartPoses.length > 0;
    if (this.periodCartKit)
      this.periodCartKit.group.visible = !this.useTransportFallback && this.periodPoses.length > 0;
  }
  dispose() {
    this.group.removeFromParent();
    this.landmark?.art.dispose();
    this.buildings.dispose();
    this.cartKit?.dispose();
    this.periodCartKit?.dispose();
    for (const mesh of [this.transports, this.guards, this.flag, this.flagDetail, this.strip]) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.circle.geometry.dispose();
    this.circle.material.dispose();
  }
}
