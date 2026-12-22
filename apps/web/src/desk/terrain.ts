/** Relief and cover come from the same public terrain as the game.
 * The stipple and contour lines are drawn locally. No fogged information. */
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';
import { profileGame } from '@battlelab/scenario-schema';
import { check, type Setup } from './rules.js';

export type Point = { x: number; z: number };
export type Camera = { x: number; z: number; zoom: number; width: number; height: number };
export const X = (c: Camera, v: number) => (v - c.x) * c.zoom + c.width / 2;
export const Y = (c: Camera, v: number) => (v - c.z) * c.zoom + c.height / 2;
export type Extent = 'front' | 'circle' | 'field';

export function camera(
  points: Point[],
  zone: Point & { radius: number },
  extent: Extent,
  width: number,
  height: number,
): Camera {
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z);
  const pad = zone.radius + (extent === 'field' ? 0 : 9);
  const bound = extent === 'front';
  const lowX = Math.min(zone.x - pad, ...(bound ? xs : [])),
    hiX = Math.max(zone.x + pad, ...(bound ? xs : [])),
    lowZ = Math.min(zone.z - pad, ...(bound ? zs : [])),
    hiZ = Math.max(zone.z + pad, ...(bound ? zs : []));
  const margin = width < 470 ? 26 : 34;
  const zoom =
    extent === 'field'
      ? Math.min(width, height) / 796
      : Math.min((width - 2 * margin) / (hiX - lowX), (height - 2 * margin) / (hiZ - lowZ));
  return { width, height, x: (lowX + hiX) / 2, z: (lowZ + hiZ) / 2, zoom };
}
function landscape(t: BattlefieldTerrain, c: Camera, dpr: number) {
  const out = document.createElement('canvas');
  const precision = Math.min(dpr, 1250 / c.width, 1000 / c.height);
  out.width = Math.ceil(c.width * precision);
  out.height = Math.ceil(c.height * precision);
  const gc = out.getContext('2d')!;
  const w = out.width,
    h = out.height;
  const img = gc.createImageData(w, h),
    data = img.data;
  const heights = new Float32Array(w * h);
  let seed = 88076;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const spanX = c.width / c.zoom,
    spanY = c.height / c.zoom;
  const dx = spanX / w,
    dz = spanY / h;
  for (let y = 0; y < h; y++) {
    const z = c.z + (y - h / 2) * dz;
    for (let x = 0; x < w; x++) {
      const p = y * w + x,
        i = 4 * p,
        u = c.x + (x - w / 2) * dx;
      if (Math.abs(u) > t.halfW || Math.abs(z) > t.halfD) {
        const line = (x + y) % 16 < 2 ? 8 : 0;
        data.set([50 + line, 65 + line, 61 + line, 255], i);
        continue;
      }
      const a = t.getHeight(u, z),
        s = t.getSurfaceAt(u, z);
      heights[p] = a;
      const north = y ? heights[p - w] : a,
        west = x ? heights[p - 1] : a;
      const shade = Math.max(-38, Math.min(35, ((a - west) / dx + (a - north) / dz) * 145));
      const elevation = Math.max(-22, Math.min(21, a * 3.3));
      const contour = Math.floor(a / 1.5);
      const rule =
        Math.floor(west / 1.5) !== contour || Math.floor(north / 1.5) !== contour
          ? contour % 4 === 0
            ? 43
            : 25
          : 0;
      const grain = (rand() + rand() - 1) * 15;
      const light = grain + shade + elevation - rule;
      let r = 191 + light,
        g = 187 + light,
        b = 141 + light;
      switch (s) {
        case SurfaceType.FOREST_FLOOR:
          r -= 33;
          g -= 15;
          b -= 18;
          break;
        case SurfaceType.DIRT:
          r += 6;
          g -= 2;
          b -= 5;
          break;
        case SurfaceType.ROCK:
          r -= 4;
          g -= 10;
          b += 4;
          break;
        case SurfaceType.ROAD:
          r += 36;
          g += 13;
          b += 11;
          break;
        case SurfaceType.DEEP_WATER:
        case SurfaceType.SHALLOW_WATER: {
          const current =
            (s === SurfaceType.DEEP_WATER ? 0 : 30) + Math.sin(z * 3 + Math.sin(u * 0.6)) * 4 + grain;
          r = 86 + current;
          g = 137 + current;
          b = 143 + current;
          break;
        }
        case SurfaceType.BRIDGE:
          r = 142 + grain;
          g = 101 + grain;
          b = 60 + grain;
          break;
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  gc.putImageData(img, 0, 0);
  gc.scale(w / c.width, h / c.height);
  gc.lineCap = 'round';
  for (const tree of t.trees) {
    const tx = X(c, tree.x),
      ty = Y(c, tree.z);
    if (tx < -10 || tx > c.width + 10 || ty < -10 || ty > c.height + 10) continue;
    const size = Math.max(0.65, c.zoom * tree.canopyRadius);
    gc.fillStyle = '#27392465';
    gc.beginPath();
    gc.ellipse(tx + size * 0.6, ty + size * 0.55, size * 1.15, size * 0.82, 0.61, 0, 2 * Math.PI);
    gc.fill();
    gc.fillStyle = ['#667747', '#576d4e', '#6d804e'][tree.variant];
    gc.beginPath();
    gc.arc(tx, ty, size, 0, Math.PI * 2);
    gc.fill();
    if (size >= 2) {
      gc.strokeStyle = '#d4d6939e';
      gc.lineWidth = 0.8;
      gc.beginPath();
      gc.arc(tx, ty, size * 0.8, Math.PI, 1.42 * Math.PI);
      gc.stroke();
    }
  }
  for (const a of t.rocks) {
    gc.beginPath();
    gc.ellipse(X(c, a.x), Y(c, a.z), c.zoom * a.scaleX, c.zoom * a.scaleZ, a.rotY, 0, 2 * Math.PI);
    gc.fillStyle = '#524c3882';
    gc.fill();
    gc.strokeStyle = '#e6dcb167';
    gc.lineWidth = 0.8;
    gc.stroke();
  }
  for (const crossing of t.crossings)
    if (crossing.isBridge) {
      const x = X(c, crossing.x),
        z = Y(c, crossing.z),
        rw = crossing.width * c.zoom,
        rh = crossing.length * c.zoom;
      gc.fillStyle = '#ba945e';
      gc.strokeStyle = '#5d442a';
      gc.lineWidth = 1.4;
      gc.fillRect(x - rw / 2, z - rh / 2, rw, rh);
      gc.strokeRect(x - rw / 2, z - rh / 2, rw, rh);
      gc.lineWidth = 0.6;
      for (let y = z - rh / 2 + 3; y < z + rh / 2; y += 3) {
        gc.beginPath();
        gc.moveTo(x - rw / 2, y);
        gc.lineTo(x + rw / 2, y);
        gc.stroke();
      }
    }
  const scale = c.zoom > 2.2 ? 25 : c.zoom > 0.8 ? 50 : 100;
  gc.lineWidth = 0.8;
  gc.strokeStyle = '#352f2436';
  gc.beginPath();
  for (let i = -Math.floor(380 / scale) * scale; i <= 380; i += scale) {
    gc.moveTo(X(c, i), Y(c, -380));
    gc.lineTo(X(c, i), Y(c, 380));
    gc.moveTo(X(c, -380), Y(c, i));
    gc.lineTo(X(c, 380), Y(c, i));
  }
  gc.stroke();
  const shade = gc.createRadialGradient(
    c.width * 0.5,
    c.height * 0.46,
    20,
    c.width * 0.5,
    c.height * 0.5,
    Math.hypot(c.width, c.height) * 0.55,
  );
  shade.addColorStop(0, '#ffeba212');
  shade.addColorStop(0.76, '#8d682209');
  shade.addColorStop(1, '#22180951');
  gc.fillStyle = shade;
  gc.fillRect(0, 0, c.width, c.height);
  return out;
}
export class Atlas {
  private terrain?: BattlefieldTerrain;
  private key?: string;
  private source?: string;
  private painting?: HTMLCanvasElement;
  paint(g: CanvasRenderingContext2D, id: Setup['field'], c: Camera, dpr: number) {
    if (!this.terrain || id !== this.source) {
      const game = profileGame(id);
      check(game);
      this.terrain = new BattlefieldTerrain(game.terrain);
      this.source = id;
    }
    const key = JSON.stringify({ id, c, dpr });
    if (!this.painting || key !== this.key) {
      this.painting = landscape(this.terrain, c, dpr);
      this.key = key;
    }
    g.drawImage(this.painting, 0, 0, c.width, c.height);
  }
}
