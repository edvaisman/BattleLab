import type { ScenarioV1 } from '@battlelab/scenario-schema';
import {
  LifecycleState,
  unpackArmyId,
  unpackLifecycle,
  type BattleSimulation,
} from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { LiveMapController, type LiveMapHooks } from './livemap/index.js';

export class MinimapCanvas {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly bgCtx: CanvasRenderingContext2D;
  private readonly size = 184;
  private terrainKey = '';
  readonly liveMap: LiveMapController;
  private lastSim: BattleSimulation | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    onNavigate: (worldX: number, worldZ: number) => void,
    liveHooks: LiveMapHooks = {},
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = this.size;
    this.bgCanvas.height = this.size;
    this.bgCtx = this.bgCanvas.getContext('2d')!;
    this.liveMap = new LiveMapController({
      ...liveHooks,
      onJumpCamera: (wx, wz) => {
        if (liveHooks.onJumpCamera) {
          liveHooks.onJumpCamera(wx, wz);
        } else if (this.lastSim) {
          onNavigate(wx / Math.max(1, this.lastSim.terrain.halfW), wz / Math.max(1, this.lastSim.terrain.halfD));
        }
      },
    });

    let dragging = false;
    const handlePointer = (e: MouseEvent): void => {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const nz = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      onNavigate(nx * 2 - 1, nz * 2 - 1);
    };

    this.canvas.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (this.lastSim) {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const hit = this.liveMap.tapAtScreen(
            this.lastSim,
            { width: rect.width, height: rect.height, dpr: window.devicePixelRatio || 1, cameraYawRad: 0 },
            e.clientX - rect.left,
            e.clientY - rect.top,
          );
          if (hit.hit) return;
        }
      }
      dragging = true;
      handlePointer(e);
    });
    window.addEventListener('mousemove', (e) => {
      if (dragging) handlePointer(e);
    });
    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  bakeTerrain(sim: BattleSimulation): void {
    const t = sim.terrain;
    const key = JSON.stringify(t.config);
    if (this.terrainKey === key) return;
    const s = this.size;
    const img = this.bgCtx.createImageData(s, s);
    const data = img.data;

    for (let py = 0; py < s; py++) {
      const wz = (py / (s - 1) - 0.5) * t.depth;
      for (let px = 0; px < s; px++) {
        const wx = (px / (s - 1) - 0.5) * t.width;
        const h = t.getHeight(wx, wz);
        const surf = t.getSurfaceAt(wx, wz);
        const cover = t.getForestCover(wx, wz);
        const idx = (py * s + px) * 4;

        let r = 64;
        let g = 80;
        let b = 50;

        if (surf === SurfaceType.DEEP_WATER) {
          r = 35;
          g = 88;
          b = 115;
        } else if (surf === SurfaceType.SHALLOW_WATER) {
          r = 76;
          g = 112;
          b = 118;
        } else if (surf === SurfaceType.BRIDGE || surf === SurfaceType.ROAD) {
          r = 128;
          g = 114;
          b = 88;
        } else {
          const elev = Math.max(-10, Math.min(35, h * 2.2));
          r = 68 + elev - cover * 26;
          g = 86 + elev * 0.85 - cover * 16;
          b = 52 + elev * 0.6 - cover * 20;
        }

        data[idx] = Math.max(15, Math.min(240, r));
        data[idx + 1] = Math.max(15, Math.min(240, g));
        data[idx + 2] = Math.max(15, Math.min(240, b));
        data[idx + 3] = 255;
      }
    }
    this.bgCtx.putImageData(img, 0, 0);
    this.terrainKey = key;
  }

  render(
    sim: BattleSimulation,
    scenario: ScenarioV1,
    camX: number,
    camZ: number,
    camYaw: number,
    selectedFormationIndex = -1,
  ): void {
    this.lastSim = sim;
    const ctx = this.ctx;
    const s = this.size;
    const t = sim.terrain;

    ctx.drawImage(this.bgCanvas, 0, 0);

    if (sim.mission) {
      ctx.fillStyle = '#7c776f';
      for (const b of t.blocks)
        ctx.fillRect(
          ((b.x - b.halfX + t.halfW) * s) / t.width,
          ((b.z - b.halfZ + t.halfD) * s) / t.depth,
          (b.halfX * 2 * s) / t.width,
          (b.halfZ * 2 * s) / t.depth,
        );
      for (const m of sim.mission.current.score.zones) {
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#ffdc75';
        ctx.beginPath();
        if (m.ward) {
          ctx.strokeStyle =
            m.leader === -1
              ? m.ward.groups.every(Boolean)
                ? '#ffdc75'
                : '#879293'
              : sim.scenario.armies[m.leader].primaryColor;
          ctx.rect(
            ((m.x - m.radius + t.halfW) * s) / t.width,
            ((m.z - m.radius + t.halfD) * s) / t.depth,
            (2 * m.radius * s) / t.width,
            (2 * m.radius * s) / t.depth,
          );
        } else
          ctx.arc(
            ((m.x + t.halfW) * s) / t.width,
            ((m.z + t.halfD) * s) / t.depth,
            (m.radius * s) / t.width,
            0,
            Math.PI * 2,
          );
        ctx.stroke();
      }
    }

    // Fortifications overlay
    if (t.fortifications.length > 0) {
      ctx.lineWidth = 3;
      for (const seg of t.fortifications) {
        const x0 = ((seg.x0 + t.halfW) / t.width) * s;
        const x1 = ((seg.x1 + t.halfW) / t.width) * s;
        const z0 = ((seg.z0 + t.halfD) / t.depth) * s;
        const z1 = ((seg.z1 + t.halfD) / t.depth) * s;
        ctx.strokeStyle = seg.breached ? 'rgba(190,150,90,0.45)' : seg.isGate ? '#ffd174' : '#d6cfc0';
        ctx.beginPath();
        ctx.moveTo(x0, z0);
        ctx.lineTo(x1, z1);
        ctx.stroke();
      }
    }

    // Subsampled live agents for crisp O(1) minimap speed even at 10,000 soldiers
    const step = sim.agentCount > 4000 ? 3 : 1;
    const col0 = scenario.armies[0].primaryColor;
    const col1 = scenario.armies[1].primaryColor;

    for (let i = 0; i < sim.agentCount; i += step) {
      const id = sim.identityPacked[i];
      const life = unpackLifecycle(id);
      if (life > LifecycleState.ROUTING || sim.mission?.carried[i]) continue;
      const wx = sim.kinematicsA[i * 4];
      const wz = sim.kinematicsA[i * 4 + 1];
      const px = ((wx + t.halfW) / t.width) * s;
      const py = ((wz + t.halfD) / t.depth) * s;
      ctx.fillStyle = life === LifecycleState.ROUTING ? '#f0c869' : unpackArmyId(id) === 0 ? col0 : col1;
      ctx.fillRect(px - 1, py - 1, 2, 2);
    }

    // Highlight just the selected group's next waypoint. A line past
    // the next bend would imply it can move through solid terrain.
    const form = sim.formations[selectedFormationIndex];
    if (form?.aliveCount && sim.tick > 0) {
      const m = form.movement;
      const px = ((form.centroidX + t.halfW) / t.width) * s;
      const py = ((form.centroidZ + t.halfD) / t.depth) * s;
      const tx = ((m.nextX + t.halfW) / t.width) * s;
      const ty = ((m.nextZ + t.halfD) / t.depth) * s;
      ctx.save();
      ctx.strokeStyle = form.isRouting ? '#ffd680' : '#f4f3e8';
      ctx.shadowColor = '#0a0e12';
      ctx.shadowBlur = 2.5;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.stroke();
      if (m.speed > 0 && Math.hypot(tx - px, ty - py) > 8) {
        const angle = Math.atan2(ty - py, tx - px);
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(angle) * 4, py + Math.sin(angle) * 4);
        ctx.lineTo(tx, ty);
        ctx.setLineDash([3, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(tx - Math.cos(angle - 0.55) * 5, ty - Math.sin(angle - 0.55) * 5);
        ctx.lineTo(tx, ty);
        ctx.lineTo(tx - Math.cos(angle + 0.55) * 5, ty - Math.sin(angle + 0.55) * 5);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Camera position + viewing cone
    const cx = ((camX + t.halfW) / t.width) * s;
    const cy = ((camZ + t.halfD) / t.depth) * s;
    const coneLen = 18;
    const a1 = camYaw - 0.45;
    const a2 = camYaw + 0.45;
    ctx.strokeStyle = 'rgba(245, 222, 165, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(a1) * coneLen, cy + Math.cos(a1) * coneLen);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(a2) * coneLen, cy + Math.cos(a2) * coneLen);
    ctx.stroke();

    ctx.fillStyle = '#f5d27b';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}
