import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { newScore, resolveDeployment } from '@battlelab/simulation-core';
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';
import type { FootprintGeometry } from './deployment/index.js';

export interface DeploymentOverlay {
  groups: FootprintGeometry[];
  selected: number;
  selectedIndices?: readonly number[];
  pivot?: { x: number; z: number } | null;
  preview?: { x: number; z: number };
  previewGroups?: readonly {
    index: number;
    x: number;
    z: number;
    facing: number;
    corners: Array<{ x: number; z: number }>;
  }[];
}

/** A small relief map of the selected board. Baked once on map / size
 * change. Changing a roster only redraws the deployment layer. */
export class SetupMap {
  private readonly base = document.createElement('canvas');
  private key = '';
  private w = 0;
  private h = 0;
  private sx = 0;
  private sz = 0;
  private terrain!: BattlefieldTerrain;
  constructor(private canvas: HTMLCanvasElement) {}

  draw(s: ScenarioV1, deployment?: DeploymentOverlay) {
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight;
    if (!width || !height) return;
    const m = s.mission!;
    const key = JSON.stringify([s.terrain, m.district, m.expanded, m.streets, m.opening, width, height]);
    if (key !== this.key) {
      this.key = key;
      const t = this.terrain = new BattlefieldTerrain(s.terrain, m.district, m.expanded, m.streets);
      this.w = this.base.width = this.canvas.width = width * 2;
      this.h = this.base.height = this.canvas.height = height * 2;
      this.sx = this.w / t.width;
      this.sz = this.h / t.depth;
      this.paint(t, m.opening);
    }
    const c = this.canvas.getContext('2d')!;
    c.drawImage(this.base, 0, 0);
    // Only missions with a scoring area receive a map outline.
    if (m.kind !== 'withdraw')
      for (const zone of newScore(m).zones) {
        const x = this.w / 2 + zone.x * this.sx,
          z = this.h / 2 + zone.z * this.sz;
        const a = zone.radius * this.sx,
          b = zone.radius * this.sz;
        c.beginPath();
        if (zone.ward) c.rect(x - a, z - b, a * 2, b * 2);
        else c.ellipse(x, z, a, b, 0, 0, Math.PI * 2);
        c.fillStyle = '#f2d99021';
        c.strokeStyle = '#ffe09bc9';
        c.lineWidth = 3;
        c.fill();
        c.stroke();
      }
    if (deployment) {
      const selectedSet = new Set(
        deployment.selectedIndices?.length ? deployment.selectedIndices : [deployment.selected],
      );
      for (const f of deployment.groups) {
        if (!selectedSet.has(f.index)) this.outline(c, f, s.armies[f.armyId].primaryColor, false);
      }
      for (const f of deployment.groups) {
        if (selectedSet.has(f.index)) this.outline(c, f, s.armies[f.armyId].primaryColor, true);
      }
      if (selectedSet.size > 1 && deployment.pivot) {
        this.drawPivot(c, deployment.pivot, false);
      }
      if (deployment.previewGroups?.length) {
        let sumX = 0;
        let sumZ = 0;
        for (const preview of deployment.previewGroups) {
          const base = deployment.groups[preview.index];
          if (!base) continue;
          this.outline(c, base, s.armies[base.armyId].primaryColor, true, preview);
          sumX += preview.x;
          sumZ += preview.z;
        }
        if (deployment.previewGroups.length > 1) {
          this.drawPivot(
            c,
            { x: sumX / deployment.previewGroups.length, z: sumZ / deployment.previewGroups.length },
            true,
          );
        }
        return;
      }
      const f = deployment.groups[deployment.selected];
      if (f && deployment.preview) this.outline(c, f, s.armies[f.armyId].primaryColor, true, deployment.preview);
      return;
    }
    for (const f of resolveDeployment(s, this.terrain).formations) {
      const x = this.w / 2 + f.x * this.sx,
        y = this.h / 2 + f.z * this.sz;
      const w = Math.max(14, Math.min(35, 6 + Math.sqrt(f.count) * 1.3));
      c.save();
      c.translate(x, y);
      c.rotate(-f.facing);
      c.fillStyle = '#0f171bdd';
      c.fillRect(-w - 3, -10, 2 * w + 6, 23);
      c.fillStyle = s.armies[f.armyId].primaryColor;
      c.fillRect(-w, -8, 2 * w, 16);
      c.strokeStyle = '#ffebba';
      c.lineWidth = 2;
      c.strokeRect(-w, -8, 2 * w, 16);
      c.fillStyle = '#ffebba';
      c.fillRect(-4, 7, 8, 5);
      c.restore();
    }
  }

  private drawPivot(c: CanvasRenderingContext2D, pivot: { x: number; z: number }, preview: boolean) {
    const px = this.w / 2 + pivot.x * this.sx;
    const pz = this.h / 2 + pivot.z * this.sz;
    c.save();
    c.translate(px, pz);
    c.strokeStyle = preview ? '#ffe39399' : '#ffe393';
    c.lineWidth = 2.5;
    if (preview) c.setLineDash([5, 4]);
    c.beginPath();
    c.arc(0, 0, 12, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.moveTo(-17, 0);
    c.lineTo(17, 0);
    c.moveTo(0, -17);
    c.lineTo(0, 17);
    c.stroke();
    c.restore();
  }

  private outline(
    c: CanvasRenderingContext2D,
    f: FootprintGeometry,
    color: string,
    selected: boolean,
    preview?: { x: number; z: number; facing?: number; corners?: Array<{ x: number; z: number }> },
  ) {
    const ox = preview?.x ?? f.x;
    const oz = preview?.z ?? f.z;
    const corners = preview?.corners ?? f.corners;
    const facing = preview?.facing ?? f.facing;
    c.save();
    c.translate(this.w / 2 + ox * this.sx, this.h / 2 + oz * this.sz);
    c.beginPath();
    for (const p of corners) c.lineTo((p.x - (preview?.corners ? ox : f.x)) * this.sx, (p.z - (preview?.corners ? oz : f.z)) * this.sz);
    c.closePath();
    c.fillStyle = color;
    c.globalAlpha = preview ? 0.48 : 0.88;
    c.fill();
    c.globalAlpha = 1;
    c.lineWidth = selected ? 3 : 1.5;
    c.strokeStyle = selected ? '#ffe393' : '#f7eed8bc';
    if (preview) c.setLineDash([7, 4]);
    c.stroke();
    // Keep a visible, tappable center even for a ten-person group.
    c.beginPath();
    c.arc(0, 0, selected ? 10 : 6, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    if (selected) {
      c.beginPath();
      c.moveTo(0, 0);
      const len = Math.max(f.depth / 2 + 6, 28 / Math.min(this.sx, this.sz));
      c.lineTo(Math.sin(facing) * this.sx * len, Math.cos(facing) * this.sz * len);
      c.stroke();
    }
    c.restore();
  }

  private paint(t: BattlefieldTerrain, opening: string) {
    const c = this.base.getContext('2d')!;
    const { w, h, sx, sz } = this;
    const X = (x: number) => w / 2 + x * sx,
      Z = (z: number) => h / 2 + z * sz;
    // Hillshade and contour lines from the real height grid. Range of
    // materials is kept small so the team colors stay legible.
    const relief = c.createImageData(w, h);
    const pixels = relief.data;
    let seed = t.config.seed;
    for (let j = 0; j < h; j += 2) {
      const z = (j - h / 2) / sz;
      for (let i = 0; i < w; i += 2) {
        const x = (i - w / 2) / sx;
        const surface = t.getSurfaceAt(x, z);
        const level = t.getHeight(x, z);
        const next = t.getHeight(x + 2, z + 2);
        const contour = Math.floor(level / 2.2) !== Math.floor(next / 2.2);
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        const light =
          (seed >>> 28) -
          8 +
          Math.min(32, level * 1.6) +
          Math.max(-40, Math.min(40, 36 * (next - level))) -
          (contour ? 16 : 0);
        const water = surface === SurfaceType.DEEP_WATER || surface === SurfaceType.SHALLOW_WATER;
        const road = surface === SurfaceType.ROAD || surface === SurfaceType.BRIDGE;
        const soil = surface === SurfaceType.DIRT;
        const r = water ? 38 : road ? 176 : soil ? 117 : 97;
        const g = water ? 94 : road ? 150 : soil ? 117 : 110;
        const b = water ? 109 : road ? 107 : soil ? 89 : 84;
        for (let dz = 0; dz < 2; dz++)
          for (let dx = 0; dx < 2; dx++) {
            const p = 4 * ((j + dz) * w + i + dx);
            pixels[p] = r + light;
            pixels[p + 1] = g + light;
            pixels[p + 2] = b + light;
            pixels[p + 3] = 255;
          }
      }
    }
    c.putImageData(relief, 0, 0);
    for (const tree of t.trees) {
      const x = X(tree.x),
        y = Z(tree.z),
        r = Math.max(3, tree.canopyRadius * sx);
      c.fillStyle = '#263f36a0';
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#526440';
      c.beginPath();
      c.arc(x - r * 0.25, y - r * 0.25, r * 0.7, 0, Math.PI * 2);
      c.fill();
    }
    // The negative space between the authored blocks is the street grid.
    // Paint it in one pass so the roads stay behind the roof silhouettes.
    if (t.blocks.length) {
      const left = Math.min(...t.blocks.map((b) => b.x - b.halfX));
      const right = Math.max(...t.blocks.map((b) => b.x + b.halfX));
      const top = Math.min(...t.blocks.map((b) => b.z - b.halfZ));
      const bottom = Math.max(...t.blocks.map((b) => b.z + b.halfZ));
      c.fillStyle = '#c2a57768';
      c.fillRect(X(left - 7), Z(top - 7), (right - left + 14) * sx, (bottom - top + 14) * sz);
      c.lineWidth = 2;
      c.strokeStyle = '#f8e1ba70';
      for (const b of t.blocks)
        c.strokeRect(X(b.x - b.halfX) - 2, Z(b.z - b.halfZ) - 2, 2 * b.halfX * sx + 4, 2 * b.halfZ * sz + 4);
    }
    for (const tile of t.blocks) {
      const x = X(tile.x - tile.halfX),
        y = Z(tile.z - tile.halfZ);
      const width = tile.halfX * sx * 2,
        height = tile.halfZ * sz * 2;
      c.fillStyle = '#1d2a2ecc';
      c.fillRect(x + 3, y + 6, width, height);
      c.fillStyle = '#817561';
      c.fillRect(x, y, width, height);
      const cols = Math.max(1, Math.round(width / 30)),
        rows = Math.max(1, Math.round(height / 32));
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const a = width / cols,
            b = height / rows;
          c.fillStyle = (i + j) % 2 ? '#b69b76' : '#af855d';
          c.fillRect(x + i * a + 2, y + j * b + 2, a - 4, b - 4);
          c.fillStyle = '#6d513f';
          c.fillRect(x + i * a + 2, y + j * b + b / 2, a - 4, b / 2 - 2);
          c.fillStyle = '#d6ba89';
          c.fillRect(x + i * a + 2, y + j * b + 2, a - 4, 2);
        }
    }
    for (const wall of t.fortifications) {
      if (wall.breached || (wall.isGate && opening === 'open')) continue;
      c.beginPath();
      c.moveTo(X(wall.x0), Z(wall.z0));
      c.lineTo(X(wall.x1), Z(wall.z1));
      c.lineWidth = 12;
      c.strokeStyle = '#212723';
      c.stroke();
      c.lineWidth = 7;
      c.strokeStyle = '#cec094';
      c.stroke();
      c.fillStyle = '#ded3b7';
      c.fillRect(X(wall.x0) - 6, Z(wall.z0) - 6, 12, 12);
    }
    c.lineWidth = 1;
    c.strokeStyle = '#f0dc9d29';
    for (let i = -3; i <= 3; i++) {
      c.beginPath();
      c.moveTo(w / 2 + (i * w) / 8, 0);
      c.lineTo(w / 2 + (i * w) / 8, h);
      c.stroke();
      c.beginPath();
      c.moveTo(0, h / 2 + (i * h) / 8);
      c.lineTo(w, h / 2 + (i * h) / 8);
      c.stroke();
    }
    const fade = c.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.5);
    fade.addColorStop(0, '#1a211b05');
    fade.addColorStop(0.6, '#101a1b36');
    fade.addColorStop(1, '#091112bc');
    c.fillStyle = fade;
    c.fillRect(0, 0, w, h);
  }
}
