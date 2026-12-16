import * as THREE from 'three';
import {
  LifecycleState,
  unpackLifecycle,
  type BattleSimulation,
} from '@battlelab/simulation-core';

export interface SquadChipInfo {
  groupIndex: number;
  id: string;
  name: string;
  armyId: number;
  initialCount: number;
  aliveCount: number;
  withdrawnCount: number;
  carriedCount: number;
  isPairedDrill: boolean;
  recordedOrder: {
    intent: string;
    reason: string;
    goalX: number;
    goalZ: number;
  } | null;
  achievedCentroid: { x: number; z: number } | null;
}

export interface SquadMemberSample {
  tick: number;
  x: number;
  y: number;
  z: number;
}

export interface SquadFollowStats {
  selectedGroup: number | null;
  followCamera: boolean;
  sampleInterval: number;
  lastTick: number;
  trackedMembers: number;
  livingMembers: number;
  withdrawnMembers: number;
  carriedMembers: number;
  activePairLinks: number;
  renderedTrackSegments: number;
}

const MAX_HISTORY_SAMPLES = 24;
const SAMPLE_INTERVAL_TICKS = 4;
const MAX_TRACK_SEGMENTS = 2048;
const MAX_PAIR_SEGMENTS = 256;

/**
 * Pure read-only Squad Follow & Movement Inspector (Issue #44).
 * Works across any V3 scenario without hard-coded group IDs or names.
 * Renders fading per-member movement tracks, actual pair links (only when drill==='pairs'
 * and both members are alive/uncarried), and an order-vs-achieved vector without mutating sim state.
 */
export class SquadFollowView {
  readonly group = new THREE.Group();
  private selectedGroup: number | null = null;
  private followCamera = false;
  private lastTick = -1;
  private lastRecordedTick = -1;
  private lastScenarioKey = '';

  private readonly memberTracks = new Map<number, SquadMemberSample[]>();
  private smoothFocusX = 0;
  private smoothFocusZ = 0;
  private hasSmoothFocus = false;

  private trackLine: THREE.LineSegments | null = null;
  private pairLine: THREE.LineSegments | null = null;
  private orderLine: THREE.LineSegments | null = null;
  private memberDots: THREE.Points | null = null;

  private stats: SquadFollowStats = {
    selectedGroup: null,
    followCamera: false,
    sampleInterval: SAMPLE_INTERVAL_TICKS,
    lastTick: -1,
    trackedMembers: 0,
    livingMembers: 0,
    withdrawnMembers: 0,
    carriedMembers: 0,
    activePairLinks: 0,
    renderedTrackSegments: 0,
  };

  constructor() {
    this.group.name = 'SquadFollowView';
    this.group.visible = false;
  }

  /** Lists all groups dynamically (optionally filtered by armyId) with no hard-coded IDs/names. */
  getSquadChips(sim: BattleSimulation, armyId?: number): SquadChipInfo[] {
    const chips: SquadChipInfo[] = [];
    for (let i = 0; i < sim.formations.length; i++) {
      const f = sim.formations[i];
      if (armyId !== undefined && f.armyId !== armyId) continue;
      const place = sim.deployment.formations[i];
      const comp = sim.mission?.current.groups[i];

      let aliveCount = 0;
      let withdrawnCount = 0;
      let carriedCount = 0;
      let sumX = 0;
      let sumZ = 0;
      for (let j = 0; j < f.initialCount; j++) {
        const id = f.startAgentIdx + j;
        const life = unpackLifecycle(sim.identityPacked[id]);
        if (life === LifecycleState.WITHDRAWN) {
          withdrawnCount++;
        } else if (sim.mission?.carried[id]) {
          carriedCount++;
        } else if (life === LifecycleState.ALIVE) {
          aliveCount++;
          sumX += sim.kinematicsA[id * 4];
          sumZ += sim.kinematicsA[id * 4 + 1];
        }
      }

      chips.push({
        groupIndex: i,
        id: place?.id ?? `group_${i}`,
        name: f.name,
        armyId: f.armyId,
        initialCount: f.initialCount,
        aliveCount,
        withdrawnCount,
        carriedCount,
        isPairedDrill: place?.drill === 'pairs',
        recordedOrder: comp
          ? { intent: comp.intent, reason: comp.reason, goalX: comp.goalX, goalZ: comp.goalZ }
          : null,
        achievedCentroid: aliveCount > 0 ? { x: sumX / aliveCount, z: sumZ / aliveCount } : null,
      });
    }
    return chips;
  }

  selectGroup(groupIndex: number | null, followCamera = false): void {
    if (this.selectedGroup !== groupIndex) {
      this.selectedGroup = groupIndex;
      this.memberTracks.clear();
      this.hasSmoothFocus = false;
    }
    this.followCamera = groupIndex !== null && followCamera;
    this.group.visible = groupIndex !== null;
    if (groupIndex === null) {
      this.clearGeometry();
    } else {
      this.ensureGeometry();
    }
    this.stats.selectedGroup = this.selectedGroup;
    this.stats.followCamera = this.followCamera;
  }

  /** Cleanly exits opt-in camera follow on manual pan without losing group selection. */
  exitFollowOnManualPan(): void {
    this.followCamera = false;
    this.stats.followCamera = false;
  }

  getStats(): SquadFollowStats {
    return { ...this.stats };
  }

  /** Returns a smoothly damped target point for opt-in camera follow (zero leader-change jumps). */
  getFollowTarget(): { x: number; z: number } | null {
    if (!this.followCamera || !this.hasSmoothFocus || this.stats.livingMembers === 0) return null;
    return { x: this.smoothFocusX, z: this.smoothFocusZ };
  }

  reset(): void {
    this.memberTracks.clear();
    this.lastTick = -1;
    this.lastRecordedTick = -1;
    this.hasSmoothFocus = false;
    this.clearDrawRange();
    this.stats = {
      selectedGroup: this.selectedGroup,
      followCamera: this.followCamera,
      sampleInterval: SAMPLE_INTERVAL_TICKS,
      lastTick: -1,
      trackedMembers: 0,
      livingMembers: 0,
      withdrawnMembers: 0,
      carriedMembers: 0,
      activePairLinks: 0,
      renderedTrackSegments: 0,
    };
  }

  sample(sim: BattleSimulation): void {
    if (this.selectedGroup === null) return;
    const f = sim.formations[this.selectedGroup];
    if (!f) {
      this.reset();
      return;
    }

    const scenarioKey = `${sim.scenario.id}:${sim.scenario.seed}:${sim.agentCount}`;
    if (scenarioKey !== this.lastScenarioKey || sim.tick === 0 || (this.lastTick >= 0 && sim.tick < this.lastTick)) {
      this.reset();
      this.lastScenarioKey = scenarioKey;
    }

    const shouldRecord =
      this.lastRecordedTick < 0 ||
      sim.tick === 0 ||
      sim.tick - this.lastRecordedTick >= SAMPLE_INTERVAL_TICKS;

    if (sim.tick !== this.lastTick) {
      this.lastTick = sim.tick;
    }
    if (shouldRecord) {
      this.lastRecordedTick = sim.tick;
    }

    const place = sim.deployment.formations[this.selectedGroup];
    const isPaired = place?.drill === 'pairs';
    let livingMembers = 0;
    let withdrawnMembers = 0;
    let carriedMembers = 0;
    let sumX = 0;
    let sumZ = 0;
    const livingPositions: number[] = [];
    const aliveIds = new Set<number>();

    for (let j = 0; j < f.initialCount; j++) {
      const id = f.startAgentIdx + j;
      const life = unpackLifecycle(sim.identityPacked[id]);
      if (life === LifecycleState.WITHDRAWN) {
        withdrawnMembers++;
        continue;
      }
      if (sim.mission?.carried[id]) {
        carriedMembers++;
        continue;
      }
      if (life !== LifecycleState.ALIVE) continue;

      const x = sim.kinematicsA[id * 4];
      const z = sim.kinematicsA[id * 4 + 1];
      const y = sim.terrain.getHeight(x, z) + 0.35;
      livingMembers++;
      sumX += x;
      sumZ += z;
      aliveIds.add(id);
      livingPositions.push(x, y + 0.2, z);

      if (shouldRecord) {
        let hist = this.memberTracks.get(id);
        if (!hist) {
          hist = [];
          this.memberTracks.set(id, hist);
        }
        const prev = hist[hist.length - 1];
        if (!prev || prev.tick !== sim.tick) {
          hist.push({ tick: sim.tick, x, y, z });
          if (hist.length > MAX_HISTORY_SAMPLES) hist.shift();
        }
      }
    }

    // Smooth focus target across all living members (no sudden jumps when a single leader changes)
    if (livingMembers > 0) {
      const cx = sumX / livingMembers;
      const cz = sumZ / livingMembers;
      if (!this.hasSmoothFocus) {
        this.smoothFocusX = cx;
        this.smoothFocusZ = cz;
        this.hasSmoothFocus = true;
      } else {
        this.smoothFocusX += (cx - this.smoothFocusX) * 0.25;
        this.smoothFocusZ += (cz - this.smoothFocusZ) * 0.25;
      }
    }

    this.ensureGeometry();
    this.rebuildGeometry(sim, f.startAgentIdx, f.initialCount, isPaired, aliveIds, livingPositions, livingMembers);

    this.stats = {
      selectedGroup: this.selectedGroup,
      followCamera: this.followCamera,
      sampleInterval: SAMPLE_INTERVAL_TICKS,
      lastTick: this.lastTick,
      trackedMembers: this.memberTracks.size,
      livingMembers,
      withdrawnMembers,
      carriedMembers,
      activePairLinks: this.stats.activePairLinks,
      renderedTrackSegments: this.stats.renderedTrackSegments,
    };
  }

  private ensureGeometry(): void {
    if (this.trackLine) return;

    const trackGeo = new THREE.BufferGeometry();
    trackGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_TRACK_SEGMENTS * 6), 3));
    trackGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_TRACK_SEGMENTS * 6), 3));
    trackGeo.setDrawRange(0, 0);
    this.trackLine = new THREE.LineSegments(
      trackGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.trackLine.frustumCulled = false;
    this.trackLine.renderOrder = 16;

    const pairGeo = new THREE.BufferGeometry();
    pairGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PAIR_SEGMENTS * 6), 3));
    pairGeo.setDrawRange(0, 0);
    this.pairLine = new THREE.LineSegments(
      pairGeo,
      new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.pairLine.frustumCulled = false;
    this.pairLine.renderOrder = 17;

    const orderGeo = new THREE.BufferGeometry();
    orderGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    orderGeo.setDrawRange(0, 0);
    this.orderLine = new THREE.LineSegments(
      orderGeo,
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.orderLine.frustumCulled = false;
    this.orderLine.renderOrder = 17;

    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(256 * 3), 3));
    dotGeo.setDrawRange(0, 0);
    this.memberDots = new THREE.Points(
      dotGeo,
      new THREE.PointsMaterial({ color: 0x38bdf8, size: 6, sizeAttenuation: false, depthTest: false }),
    );
    this.memberDots.frustumCulled = false;
    this.memberDots.renderOrder = 20;

    this.group.add(this.trackLine, this.pairLine, this.orderLine, this.memberDots);
  }

  private rebuildGeometry(
    sim: BattleSimulation,
    startIdx: number,
    initialCount: number,
    isPaired: boolean,
    aliveIds: Set<number>,
    livingPositions: number[],
    livingMembers: number,
  ): void {
    if (!this.trackLine || !this.pairLine || !this.orderLine || !this.memberDots) return;

    // 1. Per-member fading tracks
    const tPos = (this.trackLine.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const tCol = (this.trackLine.geometry.attributes.color as THREE.BufferAttribute).array as Float32Array;
    let seg = 0;
    for (const [, hist] of this.memberTracks) {
      for (let i = 1; i < hist.length && seg < MAX_TRACK_SEGMENTS; i++) {
        const a = hist[i - 1];
        const b = hist[i];
        const fade = i / (hist.length - 1);
        const idx = seg * 6;
        tPos[idx] = a.x; tPos[idx + 1] = a.y; tPos[idx + 2] = a.z;
        tPos[idx + 3] = b.x; tPos[idx + 4] = b.y; tPos[idx + 5] = b.z;
        tCol[idx] = 0.22 * fade; tCol[idx + 1] = 0.74 * fade; tCol[idx + 2] = 0.97 * fade;
        tCol[idx + 3] = 0.35 * fade; tCol[idx + 4] = 0.92 * fade; tCol[idx + 5] = 1.0 * fade;
        seg++;
      }
    }
    this.trackLine.geometry.setDrawRange(0, seg * 2);
    this.trackLine.geometry.attributes.position.needsUpdate = true;
    this.trackLine.geometry.attributes.color.needsUpdate = true;
    this.stats.renderedTrackSegments = seg;

    // 2. Actual pair links ONLY when drill === 'pairs' and both members are alive/uncarried
    const pPos = (this.pairLine.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    let pairs = 0;
    if (isPaired) {
      for (let j = 0; j + 1 < initialCount && pairs < MAX_PAIR_SEGMENTS; j += 2) {
        const idA = startIdx + j;
        const idB = startIdx + j + 1;
        if (!aliveIds.has(idA) || !aliveIds.has(idB)) continue;
        const ax = sim.kinematicsA[idA * 4], az = sim.kinematicsA[idA * 4 + 1];
        const bx = sim.kinematicsA[idB * 4], bz = sim.kinematicsA[idB * 4 + 1];
        const idx = pairs * 6;
        pPos[idx] = ax; pPos[idx + 1] = sim.terrain.getHeight(ax, az) + 0.55; pPos[idx + 2] = az;
        pPos[idx + 3] = bx; pPos[idx + 4] = sim.terrain.getHeight(bx, bz) + 0.55; pPos[idx + 5] = bz;
        pairs++;
      }
    }
    this.pairLine.geometry.setDrawRange(0, pairs * 2);
    this.pairLine.geometry.attributes.position.needsUpdate = true;
    this.stats.activePairLinks = pairs;

    // 3. Recorded order vs achieved centroid vector
    const comp = this.selectedGroup !== null ? sim.mission?.current.groups[this.selectedGroup] : undefined;
    if (comp && livingMembers > 0) {
      const oPos = (this.orderLine.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
      oPos[0] = this.smoothFocusX;
      oPos[1] = sim.terrain.getHeight(this.smoothFocusX, this.smoothFocusZ) + 0.6;
      oPos[2] = this.smoothFocusZ;
      oPos[3] = comp.goalX;
      oPos[4] = sim.terrain.getHeight(comp.goalX, comp.goalZ) + 0.6;
      oPos[5] = comp.goalZ;
      this.orderLine.geometry.setDrawRange(0, 2);
      this.orderLine.geometry.attributes.position.needsUpdate = true;
    } else {
      this.orderLine.geometry.setDrawRange(0, 0);
    }

    // 4. Living member highlight dots
    const dPos = (this.memberDots.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const count = Math.min(256, livingPositions.length / 3);
    for (let i = 0; i < count * 3; i++) dPos[i] = livingPositions[i];
    this.memberDots.geometry.setDrawRange(0, count);
    this.memberDots.geometry.attributes.position.needsUpdate = true;
  }

  private clearDrawRange(): void {
    this.trackLine?.geometry.setDrawRange(0, 0);
    this.pairLine?.geometry.setDrawRange(0, 0);
    this.orderLine?.geometry.setDrawRange(0, 0);
    this.memberDots?.geometry.setDrawRange(0, 0);
  }

  private clearGeometry(): void {
    for (const obj of [this.trackLine, this.pairLine, this.orderLine, this.memberDots]) {
      if (!obj) continue;
      obj.removeFromParent();
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
    this.trackLine = null;
    this.pairLine = null;
    this.orderLine = null;
    this.memberDots = null;
  }

  dispose(): void {
    this.selectedGroup = null;
    this.followCamera = false;
    this.group.visible = false;
    this.memberTracks.clear();
    this.clearGeometry();
    this.group.removeFromParent();
  }
}
