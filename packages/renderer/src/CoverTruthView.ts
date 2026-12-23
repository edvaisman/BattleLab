import * as THREE from 'three';
import type { ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';

export type CoverObservationStatus =
  | 'blocked_opportunity'
  | 'marker_stopped'
  | 'blocked_path'
  | 'crowded_path'
  | 'clear_or_active'
  | 'missing_observation';

export interface GroupCoverObservation {
  groupIndex: number;
  groupName: string;
  tick: number;
  lastRecordedTick: number;
  intent: string;
  reason: string;
  status: CoverObservationStatus;
  terrainCoverAtCenter: number;
  sightBlockedByBarrier: boolean;
  hasObservation: boolean;
  /** Decorative scenery / render meshes never contribute to gameplay cover. */
  sceneryGameplayEffect: 'none';
}

export interface CoverTruthStats {
  enabled: boolean;
  blockFootprints: number;
  pinchBlocks: number;
  forestCoverCells: number;
  isOpenControl: boolean;
  seed: number;
}

export interface OpenControlComparisonPair {
  seed: number;
  districtLabel: string;
  openLabel: string;
  districtScenario: ScenarioV1;
  openControlScenario: ScenarioV1;
}

/**
 * Creates a recoverable one-tap comparison pair between a district map and its
 * otherwise identical open-field control (zero ghost buildings).
 */
export function createOpenControlPair(scenario: ScenarioV1): OpenControlComparisonPair {
  const m = scenario.mission;
  if (!m || m.supply || m.kind === 'occupation' || m.kind === 'plazas' ||
      scenario.terrain.preset !== 'open_plains' || scenario.terrain.size === 'small' ||
      scenario.terrain.riverWidth > .05 || scenario.terrain.fortificationStrength > .1)
    throw new Error('An open comparison needs an objective that works on both maps.');
  const clone = (s: ScenarioV1) => structuredClone(s);
  const districtScenario = clone(scenario);
  const openControlScenario = clone(scenario);

  if (districtScenario.mission) {
    districtScenario.mission.district = true;
    if (districtScenario.terrain.size === 'large' && scenario.mission?.expanded) {
      districtScenario.mission.expanded = true;
    }
  }
  if (openControlScenario.mission) {
    openControlScenario.mission.district = false;
    delete openControlScenario.mission.expanded;
  }

  return {
    seed: scenario.seed,
    districtLabel: `${scenario.name} · District (${districtScenario.mission?.expanded ? '48 blocks' : '24 blocks'})`,
    openLabel: `${scenario.name} · Open control (0 blocks)`,
    districtScenario,
    openControlScenario,
  };
}

/**
 * Pure read-only Cover Truth spectator overlay (Issue #43).
 * Renders authoritative terrain.blocks footprints (solid cyan-blue outlines + translucent pads)
 * and authoritative terrain.getForestCover(x, z) patches (distinct amber-olive diagonal hatches)
 * draped over real terrain height. Zero simulation state mutation; zero decorative props counted.
 */
export class CoverTruthView {
  readonly group = new THREE.Group();
  private enabled = false;
  private blockPads: THREE.Mesh | null = null;
  private blockOutlines: THREE.LineSegments | null = null;
  private coverHatches: THREE.LineSegments | null = null;
  private stats: CoverTruthStats = {
    enabled: false,
    blockFootprints: 0,
    pinchBlocks: 0,
    forestCoverCells: 0,
    isOpenControl: true,
    seed: 0,
  };

  constructor() {
    this.group.name = 'CoverTruthView';
    this.group.visible = false;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getStats(): CoverTruthStats {
    return { ...this.stats };
  }

  setEnabled(enabled: boolean, sim?: BattleSimulation): void {
    this.enabled = enabled;
    this.group.visible = enabled;
    if (!enabled) {
      this.clearGeometry();
      this.stats.enabled = false;
      return;
    }
    this.stats.enabled = true;
    if (sim) {
      this.rebuild(sim);
    }
  }

  rebuild(sim: BattleSimulation): void {
    this.clearGeometry();
    const blocks = sim.terrain.blocks;
    const pinchBlocks = blocks.filter((b) => b.halfX > b.halfZ + 1).length;

    // 1. Authoritative district block footprints (only when blocks.length > 0 — zero ghost buildings)
    if (blocks.length > 0) {
      const padPos: number[] = [];
      const linePos: number[] = [];
      const lift = 0.18;

      for (const b of blocks) {
        const x0 = b.x - b.halfX;
        const x1 = b.x + b.halfX;
        const z0 = b.z - b.halfZ;
        const z1 = b.z + b.halfZ;
        const y00 = sim.terrain.getHeight(x0, z0) + lift;
        const y10 = sim.terrain.getHeight(x1, z0) + lift;
        const y11 = sim.terrain.getHeight(x1, z1) + lift;
        const y01 = sim.terrain.getHeight(x0, z1) + lift;

        // Two triangles for translucent footprint pad
        padPos.push(x0, y00, z0, x1, y10, z0, x1, y11, z1);
        padPos.push(x0, y00, z0, x1, y11, z1, x0, y01, z1);

        // Perimeter + diagonal cross to distinguish solid barriers at a glance
        const topLift = b.height + 0.15;
        const addEdge = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
          linePos.push(ax, ay, az, bx, by, bz);
        };
        addEdge(x0, y00, z0, x1, y10, z0);
        addEdge(x1, y10, z0, x1, y11, z1);
        addEdge(x1, y11, z1, x0, y01, z1);
        addEdge(x0, y01, z1, x0, y00, z0);
        // Roof-level perimeter outline so footprints stay legible over dark roofs too
        addEdge(x0, y00 + topLift, z0, x1, y10 + topLift, z0);
        addEdge(x1, y10 + topLift, z0, x1, y11 + topLift, z1);
        addEdge(x1, y11 + topLift, z1, x0, y01 + topLift, z1);
        addEdge(x0, y01 + topLift, z1, x0, y00 + topLift, z0);
      }

      const padGeo = new THREE.BufferGeometry();
      padGeo.setAttribute('position', new THREE.Float32BufferAttribute(padPos, 3));
      const padMat = new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.blockPads = new THREE.Mesh(padGeo, padMat);
      this.blockPads.name = 'CoverTruthBlockPads';
      this.blockPads.frustumCulled = false;
      this.blockPads.renderOrder = 14;

      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      this.blockOutlines = new THREE.LineSegments(lineGeo, lineMat);
      this.blockOutlines.name = 'CoverTruthBlockOutlines';
      this.blockOutlines.frustumCulled = false;
      this.blockOutlines.renderOrder = 15;

      this.group.add(this.blockPads, this.blockOutlines);
    }

    // 2. Authoritative terrain forest cover patches (distinct amber-olive diagonal hatches)
    const step = 8;
    const hatchPos: number[] = [];
    let forestCoverCells = 0;
    const halfW = sim.terrain.halfW;
    const halfD = sim.terrain.halfD;

    for (let z = -halfD + step; z <= halfD - step; z += step) {
      for (let x = -halfW + step; x <= halfW - step; x += step) {
        const cov = sim.terrain.getForestCover(x, z);
        if (cov <= 0.12) continue;
        forestCoverCells++;
        const r = step * 0.42;
        const y0 = sim.terrain.getHeight(x - r, z - r) + 0.22;
        const y1 = sim.terrain.getHeight(x + r, z + r) + 0.22;
        const y2 = sim.terrain.getHeight(x - r, z + r) + 0.22;
        const y3 = sim.terrain.getHeight(x + r, z - r) + 0.22;
        hatchPos.push(x - r, y0, z - r, x + r, y1, z + r);
        if (cov >= 0.45) {
          hatchPos.push(x - r, y2, z + r, x + r, y3, z - r);
        }
      }
    }

    if (hatchPos.length > 0) {
      const hatchGeo = new THREE.BufferGeometry();
      hatchGeo.setAttribute('position', new THREE.Float32BufferAttribute(hatchPos, 3));
      const hatchMat = new THREE.LineBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      this.coverHatches = new THREE.LineSegments(hatchGeo, hatchMat);
      this.coverHatches.name = 'CoverTruthTerrainHatches';
      this.coverHatches.frustumCulled = false;
      this.coverHatches.renderOrder = 13;
      this.group.add(this.coverHatches);
    }

    this.stats = {
      enabled: this.enabled,
      blockFootprints: blocks.length,
      pinchBlocks,
      forestCoverCells,
      isOpenControl: blocks.length === 0,
      seed: sim.scenario.seed,
    };
  }

  /**
   * Reads existing immutable simulation/mission observations for one selected group.
   * Never treats meshes/scenery as evidence and never recommends firing positions.
   */
  inspectGroup(sim: BattleSimulation, groupIndex: number): GroupCoverObservation {
    const form = sim.formations[groupIndex];
    const groupName = form?.name ?? `Group ${groupIndex}`;
    const comp = sim.mission?.current.groups[groupIndex];
    const cx = form?.centroidX ?? 0;
    const cz = form?.centroidZ ?? 0;
    const terrainCoverAtCenter = sim.terrain.getForestCover(cx, cz);

    if (!form || !comp) {
      return {
        groupIndex,
        groupName,
        tick: sim.tick,
        lastRecordedTick: -1,
        intent: 'none',
        reason: 'no_mission_observation',
        status: 'missing_observation',
        terrainCoverAtCenter,
        sightBlockedByBarrier: false,
        hasObservation: false,
        sceneryGameplayEffect: 'none',
      };
    }

    // An inferred ray from the current centroid says nothing about a
    // previous individual action. Use observations recorded by the engine.
    const ticks = sim.mission!.coverTicks;
    const blocked = ticks[groupIndex * 2], stopped = ticks[groupIndex * 2 + 1];
    const stalled = comp.stuck ? comp.progressAt : -1;
    const lastRecordedTick = Math.max(blocked, stopped, stalled, comp.field?.shotsAt ?? -1);
    let status: CoverObservationStatus = 'missing_observation';
    if (lastRecordedTick >= 0) {
      if (lastRecordedTick === stalled) status = comp.crowded ? 'crowded_path' : 'blocked_path';
      else if (lastRecordedTick === stopped) status = 'marker_stopped';
      else if (lastRecordedTick === blocked) status = 'blocked_opportunity';
      else status = 'clear_or_active';
    }

    return {
      groupIndex,
      groupName,
      tick: sim.tick,
      lastRecordedTick,
      intent: comp.intent,
      reason: comp.reason || 'recorded',
      status,
      terrainCoverAtCenter,
      sightBlockedByBarrier: status === 'blocked_opportunity',
      hasObservation: status !== 'missing_observation',
      sceneryGameplayEffect: 'none',
    };
  }

  private clearGeometry(): void {
    for (const obj of [this.blockPads, this.blockOutlines, this.coverHatches]) {
      if (!obj) continue;
      obj.removeFromParent();
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
    this.blockPads = null;
    this.blockOutlines = null;
    this.coverHatches = null;
  }

  dispose(): void {
    this.enabled = false;
    this.group.visible = false;
    this.clearGeometry();
    this.group.removeFromParent();
  }
}
