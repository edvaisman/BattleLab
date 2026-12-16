import * as THREE from 'three';
import type { BattleSimulation } from '@battlelab/simulation-core';

export type FlightStopCause = 'active' | 'unknown_unemitted';

export interface FlightSample {
  tick: number;
  x: number;
  y: number;
  z: number;
  /** True when the preceding tick was not observed (sparse update gap). */
  unsampledBefore: boolean;
}

export interface TrackedFlight {
  readonly id: number;
  readonly sourceAgentId: number;
  readonly groupIndex: number;
  readonly side: number;
  readonly vx: number;
  readonly vz: number;
  readonly maxDuration: number;
  readonly launchTick: number;
  lastAge: number;
  lastSeenTick: number;
  endedTick: number;
  stopCause: FlightStopCause;
  samples: FlightSample[];
}

export interface FlightViewStats {
  enabled: boolean;
  lastTick: number;
  authoritativeActiveCount: number;
  trackedActiveCount: number;
  trackedFadingCount: number;
  sampledFlightsTotal: number;
  unsampledGapCount: number;
  renderedSegments: number;
  focusGroup: number | null;
  stopCauseSource: 'unemitted_by_simulation';
}

const MAX_TRACKED_FLIGHTS = 256;
const MAX_SAMPLES_PER_FLIGHT = 16;
const FADE_TICKS = 10;
const MAX_SEGMENTS = MAX_TRACKED_FLIGHTS * MAX_SAMPLES_PER_FLIGHT;
const VERTEX_FLOATS = MAX_SEGMENTS * 2 * 3;

const SIDE_CORE_COLORS = [
  new THREE.Color(0xff9f1c), // Team 0: high-contrast amber-orange
  new THREE.Color(0x38bdf8), // Team 1: high-contrast sky cyan
];
const CASING_COLOR = new THREE.Color(0x0f172a); // Dark slate backing legible on pale streets

function resolveGroupIndex(sim: BattleSimulation, sourceAgentId: number): number {
  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    if (sourceAgentId >= f.startAgentIdx && sourceAgentId < f.startAgentIdx + f.initialCount) {
      return i;
    }
  }
  return -1;
}

/**
 * Pure read-only spectator overlay for simulated marker projectile flights (Issue #42).
 * Never mutates simulation state, never infers unemitted hit causes, and never paints
 * segments through real terrain/district barriers or across unsampled tick gaps.
 */
export class FlightView {
  readonly group = new THREE.Group();
  private enabled = false;
  private focusGroup: number | null = null;
  private nextFlightId = 1;
  private lastTick = -1;
  private lastScenarioKey = '';
  private authoritativeActiveCount = 0;
  private sampledFlightsTotal = 0;
  private unsampledGapCount = 0;
  private renderedSegments = 0;

  private readonly flights: TrackedFlight[] = [];

  private casingLine: THREE.LineSegments | null = null;
  private coreLine: THREE.LineSegments | null = null;
  private casingPos: Float32Array | null = null;
  private casingCol: Float32Array | null = null;
  private corePos: Float32Array | null = null;
  private coreCol: Float32Array | null = null;

  constructor() {
    this.group.name = 'FlightView';
    this.group.visible = false;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getFocusGroup(): number | null {
    return this.focusGroup;
  }

  setFocusGroup(groupIndex: number | null): void {
    this.focusGroup = groupIndex;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.group.visible = enabled;
    if (enabled) {
      this.allocateGeometry();
    } else {
      this.reset();
      this.releaseGeometry();
    }
  }

  reset(): void {
    this.flights.length = 0;
    this.lastTick = -1;
    this.authoritativeActiveCount = 0;
    this.sampledFlightsTotal = 0;
    this.unsampledGapCount = 0;
    this.renderedSegments = 0;
    this.clearDrawRange();
  }

  getTrackedFlights(): readonly TrackedFlight[] {
    return this.flights;
  }

  getStats(): FlightViewStats {
    let trackedActiveCount = 0;
    let trackedFadingCount = 0;
    for (const fl of this.flights) {
      if (fl.stopCause === 'active') trackedActiveCount++;
      else trackedFadingCount++;
    }
    return {
      enabled: this.enabled,
      lastTick: this.lastTick,
      authoritativeActiveCount: this.authoritativeActiveCount,
      trackedActiveCount,
      trackedFadingCount,
      sampledFlightsTotal: this.sampledFlightsTotal,
      unsampledGapCount: this.unsampledGapCount,
      renderedSegments: this.renderedSegments,
      focusGroup: this.focusGroup,
      stopCauseSource: 'unemitted_by_simulation',
    };
  }

  /**
   * Samples the current authoritative projectile pool read-only.
   * Safe under pause, 1-tick stepping, rewind, reset, mission switch, and sparse updates.
   */
  sample(sim: BattleSimulation): void {
    if (!this.enabled) return;

    const scenarioKey = `${sim.scenario.id}:${sim.scenario.seed}:${sim.agentCount}`;
    const tick = sim.tick;

    // Reset cleanly on mission change, rewind, or restart
    if (
      scenarioKey !== this.lastScenarioKey ||
      tick === 0 ||
      (this.lastTick >= 0 && tick < this.lastTick)
    ) {
      this.reset();
      this.lastScenarioKey = scenarioKey;
    }

    // Pause / duplicate render on same tick: refresh geometry only, never double-count
    if (tick === this.lastTick) {
      this.rebuildGeometry(sim);
      return;
    }

    const tickDelta = this.lastTick >= 0 ? tick - this.lastTick : 1;
    const isSparse = this.lastTick >= 0 && tickDelta > 1;

    this.lastTick = tick;
    this.authoritativeActiveCount = sim.projCount;

    const matchedIds = new Set<number>();
    const pos = sim.projPos;
    const prev = sim.projPrev;
    const vel = sim.projVel;
    const meta = sim.projMeta;
    const flags = sim.projFlags;

    for (let n = 0; n < sim.projCount; n++) {
      const q = n * 3;
      const k = n * 4;
      const x = pos[q];
      const y = pos[q + 1];
      const z = pos[q + 2];
      const px = prev[q];
      const py = prev[q + 1];
      const pz = prev[q + 2];
      const vx = vel[q];
      const vz = vel[q + 2];
      const age = meta[k];
      const maxDuration = meta[k + 1];
      const sourceAgentId = meta[k + 3];
      const side = flags[n] & 1;

      // Find an unmatched active flight matching immutable launch attributes + continuity
      let match: TrackedFlight | null = null;
      let bestDistSq = Infinity;
      for (const fl of this.flights) {
        if (fl.stopCause !== 'active' || matchedIds.has(fl.id)) continue;
        if (
          fl.sourceAgentId !== sourceAgentId ||
          fl.side !== side ||
          Math.abs(fl.maxDuration - maxDuration) > 1e-4 ||
          Math.abs(fl.vx - vx) > 1e-3 ||
          Math.abs(fl.vz - vz) > 1e-3
        ) {
          continue;
        }
        // Continuing flight must strictly advance in age
        if (age <= fl.lastAge + 1e-5) continue;

        const last = fl.samples[fl.samples.length - 1];
        if (!isSparse) {
          // On contiguous 1-tick step, projPrev must equal the previous tick's projPos
          const dx = px - last.x;
          const dz = pz - last.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > 0.04) continue;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            match = fl;
          }
        } else {
          // Sparse update: check kinematic consistency along (vx, vz) over dt = age - lastAge
          const dt = age - fl.lastAge;
          const predX = last.x + vx * dt;
          const predZ = last.z + vz * dt;
          const dx = x - predX;
          const dz = z - predZ;
          const d2 = dx * dx + dz * dz;
          if (d2 > 1.0) continue;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            match = fl;
          }
        }
      }

      if (match) {
        matchedIds.add(match.id);
        match.lastAge = age;
        match.lastSeenTick = tick;
        if (isSparse) this.unsampledGapCount++;
        match.samples.push({ tick, x, y, z, unsampledBefore: isSparse });
        if (match.samples.length > MAX_SAMPLES_PER_FLIGHT) {
          match.samples.shift();
        }
      } else {
        // Brand-new flight (or first observation of an already-airborne flight)
        const launchTick = Math.max(0, Math.round(tick - age * 20));
        const samples: FlightSample[] = [];
        // Include projPrev -> projPos only if projPrev is distinct and valid
        const dPrev = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (dPrev > 1e-4 && dPrev < 400) {
          samples.push({ tick: Math.max(0, tick - 1), x: px, y: py, z: pz, unsampledBefore: false });
        }
        samples.push({ tick, x, y, z, unsampledBefore: false });

        const created: TrackedFlight = {
          id: this.nextFlightId++,
          sourceAgentId,
          groupIndex: resolveGroupIndex(sim, sourceAgentId),
          side,
          vx,
          vz,
          maxDuration,
          launchTick,
          lastAge: age,
          lastSeenTick: tick,
          endedTick: -1,
          stopCause: 'active',
          samples,
        };
        matchedIds.add(created.id);
        this.flights.push(created);
        this.sampledFlightsTotal++;
      }
    }

    // Any previously active flight not matched this tick has ended (cause not emitted by sim)
    for (const fl of this.flights) {
      if (fl.stopCause === 'active' && !matchedIds.has(fl.id)) {
        fl.stopCause = 'unknown_unemitted';
        fl.endedTick = tick;
      }
    }

    // Prune faded flights and enforce strict bounded memory cap
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const fl = this.flights[i];
      if (fl.stopCause !== 'active' && tick - fl.endedTick > FADE_TICKS) {
        this.flights.splice(i, 1);
      }
    }
    if (this.flights.length > MAX_TRACKED_FLIGHTS) {
      // Drop oldest ended flights first, then oldest active
      this.flights.sort((a, b) => {
        if (a.stopCause !== b.stopCause) return a.stopCause === 'active' ? 1 : -1;
        return a.lastSeenTick - b.lastSeenTick;
      });
      this.flights.splice(0, this.flights.length - MAX_TRACKED_FLIGHTS);
    }

    this.rebuildGeometry(sim);
  }

  private allocateGeometry(): void {
    if (this.casingLine && this.coreLine) return;
    this.casingPos = new Float32Array(VERTEX_FLOATS);
    this.casingCol = new Float32Array(VERTEX_FLOATS);
    this.corePos = new Float32Array(VERTEX_FLOATS);
    this.coreCol = new Float32Array(VERTEX_FLOATS);

    const casingGeo = new THREE.BufferGeometry();
    casingGeo.setAttribute('position', new THREE.BufferAttribute(this.casingPos, 3));
    casingGeo.setAttribute('color', new THREE.BufferAttribute(this.casingCol, 3));
    casingGeo.setDrawRange(0, 0);

    const coreGeo = new THREE.BufferGeometry();
    coreGeo.setAttribute('position', new THREE.BufferAttribute(this.corePos, 3));
    coreGeo.setAttribute('color', new THREE.BufferAttribute(this.coreCol, 3));
    coreGeo.setDrawRange(0, 0);

    const casingMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const coreMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });

    this.casingLine = new THREE.LineSegments(casingGeo, casingMat);
    this.casingLine.name = 'FlightViewCasing';
    this.casingLine.frustumCulled = false;
    this.casingLine.renderOrder = 18;

    this.coreLine = new THREE.LineSegments(coreGeo, coreMat);
    this.coreLine.name = 'FlightViewCore';
    this.coreLine.frustumCulled = false;
    this.coreLine.renderOrder = 19;

    this.group.add(this.casingLine, this.coreLine);
  }

  private releaseGeometry(): void {
    if (this.casingLine) {
      this.casingLine.removeFromParent();
      this.casingLine.geometry.dispose();
      (this.casingLine.material as THREE.Material).dispose();
      this.casingLine = null;
    }
    if (this.coreLine) {
      this.coreLine.removeFromParent();
      this.coreLine.geometry.dispose();
      (this.coreLine.material as THREE.Material).dispose();
      this.coreLine = null;
    }
    this.casingPos = null;
    this.casingCol = null;
    this.corePos = null;
    this.coreCol = null;
    this.renderedSegments = 0;
  }

  private clearDrawRange(): void {
    this.casingLine?.geometry.setDrawRange(0, 0);
    this.coreLine?.geometry.setDrawRange(0, 0);
  }

  private rebuildGeometry(sim: BattleSimulation): void {
    if (!this.casingLine || !this.coreLine || !this.casingPos || !this.casingCol || !this.corePos || !this.coreCol) {
      return;
    }

    let seg = 0;
    const tick = this.lastTick;

    for (const fl of this.flights) {
      const samples = fl.samples;
      if (samples.length < 2) continue;

      const isFocused = this.focusGroup === null || fl.groupIndex === this.focusGroup;
      const focusWeight = this.focusGroup === null ? 0.78 : isFocused ? 1.0 : 0.2;
      const fadeWeight =
        fl.stopCause === 'active'
          ? 1.0
          : Math.max(0.1, 1 - (tick - fl.endedTick) / (FADE_TICKS + 1));

      const baseColor = SIDE_CORE_COLORS[fl.side & 1] ?? SIDE_CORE_COLORS[0];

      for (let i = 1; i < samples.length && seg < MAX_SEGMENTS; i++) {
        const a = samples[i - 1];
        const b = samples[i];
        // Never bridge across an unsampled gap
        if (b.unsampledBefore) continue;
        // Never paint a line through a real barrier
        const barrierT = sim.terrain.barrierTime(a.x, a.z, b.x, b.z, 0.12);
        if (barrierT <= 1) continue;

        const tailT = i / (samples.length - 1);
        const w = (0.35 + 0.65 * tailT) * focusWeight * fadeWeight;

        const idx = seg * 6;
        // Dark under-casing slightly below core for contrast on pale streets and dark roofs
        this.casingPos[idx] = a.x;
        this.casingPos[idx + 1] = a.y - 0.08;
        this.casingPos[idx + 2] = a.z;
        this.casingPos[idx + 3] = b.x;
        this.casingPos[idx + 4] = b.y - 0.08;
        this.casingPos[idx + 5] = b.z;

        this.casingCol[idx] = CASING_COLOR.r * w;
        this.casingCol[idx + 1] = CASING_COLOR.g * w;
        this.casingCol[idx + 2] = CASING_COLOR.b * w;
        this.casingCol[idx + 3] = CASING_COLOR.r * w;
        this.casingCol[idx + 4] = CASING_COLOR.g * w;
        this.casingCol[idx + 5] = CASING_COLOR.b * w;

        // Bright team core
        this.corePos[idx] = a.x;
        this.corePos[idx + 1] = a.y + 0.04;
        this.corePos[idx + 2] = a.z;
        this.corePos[idx + 3] = b.x;
        this.corePos[idx + 4] = b.y + 0.04;
        this.corePos[idx + 5] = b.z;

        this.coreCol[idx] = baseColor.r * w * 0.7;
        this.coreCol[idx + 1] = baseColor.g * w * 0.7;
        this.coreCol[idx + 2] = baseColor.b * w * 0.7;
        this.coreCol[idx + 3] = baseColor.r * w;
        this.coreCol[idx + 4] = baseColor.g * w;
        this.coreCol[idx + 5] = baseColor.b * w;

        seg++;
      }
    }

    this.renderedSegments = seg;
    const verts = seg * 2;
    this.casingLine.geometry.setDrawRange(0, verts);
    this.coreLine.geometry.setDrawRange(0, verts);
    (this.casingLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.casingLine.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (this.coreLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.coreLine.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.enabled = false;
    this.group.visible = false;
    this.reset();
    this.releaseGeometry();
    this.group.removeFromParent();
  }
}
