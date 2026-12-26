import type { CanvasProjection } from './canvas.js';
import type { FogSnapshot, TacticalHeatmapGrid } from './types.js';
import { renderHeatmapOverlay } from './heatmap.js';

// The static relief is sampled from the same battlefield as the formations.
// Bake the contours once. Neither the camera nor the texture reads hidden forces.
const relief = new WeakMap<Float32Array, HTMLCanvasElement>();
function terrainPlate(samples: Float32Array) {
  const cached = relief.get(samples);
  if (cached) return cached;
  const plate = document.createElement('canvas');
  const side = 960;
  plate.width = plate.height = side;
  const c = plate.getContext('2d')!;
  const pixels = c.createImageData(side, side);
  const min = Math.min(...samples), span = Math.max(0.5, Math.max(...samples) - min);
  let grain = 3;
  const last = new Float32Array(side);
  for (let y = 0; y < side; y++) {
    const z = y / 5, row = Math.floor(z) * 193, dy = z % 1;
    let prev = 0;
    for (let x = 0; x < side; x++) {
      const i = row + Math.floor(x / 5);
      const dx = (x % 5) / 5;
      const h0 = samples[i] + (samples[i+1] - samples[i]) * dx;
      const h1 = samples[i+193] + (samples[i+194] - samples[i+193]) * dx;
      const h = (h0 + dy * (h1 - h0) - min) / span;
      const slope = x && y ? (h - prev + h - last[x]) * 860 : 0;
      const level = Math.floor(h * 25);
      const contour = x && y && (level !== Math.floor(prev * 25) || level !== Math.floor(last[x] * 25));
      grain = (1664525 * grain + 1013904223) >>> 0;
      const tint = (grain / 4294967296 - .5) * 10 + Math.max(-14, Math.min(16, slope)) +
        (contour ? (level % 5 ? 13 : 27) : 0);
      const index = (y * side + x) * 4;
      pixels.data[index] = 19 + h * 40 + tint;
      pixels.data[index + 1] = 45 + h * 37 + tint;
      pixels.data[index + 2] = 44 + h * 19 + tint * .72;
      pixels.data[index + 3] = 255;
      prev = h;
      last[x] = h;
    }
  }
  c.putImageData(pixels, 0, 0);
  relief.set(samples, plate);
  return plate;
}

export function drawField(c: CanvasRenderingContext2D, s: FogSnapshot, p: CanvasProjection,
  samples?: Float32Array, heat?: TacticalHeatmapGrid | null, replay?: string | null) {
  const { width: w, height: h, worldToCanvas: point, scale } = p;
  const field = s.field!;
  c.save();
  c.fillStyle = '#102623';
  c.fillRect(0, 0, w, h);
  if (samples) {
    const corner = point(-s.worldHalfW, -s.worldHalfD);
    c.drawImage(terrainPlate(samples), corner.x, corner.y, s.worldHalfW * 2 * scale, s.worldHalfD * 2 * scale);
  }
  const line = (x: number, y: number, u: number, v: number) => {
    c.beginPath(); c.moveTo(x, y); c.lineTo(u, v); c.stroke();
  };
  const circle = (x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); };
  c.lineWidth = 1;
  c.strokeStyle = 'rgba(186,216,189,.13)';
  for (let i = -350; i <= 350; i += 50) {
    const pt = point(i, i);
    line(pt.x, 0, pt.x, h);
    line(0, pt.y, w, pt.y);
  }
  if (field.crossings) {
    const dr = scale * (field.riverHalfWidth ?? 13);
    c.fillStyle = '#284b61';
    c.fillRect(0, h/2 - dr, w, 2 * dr);
    c.strokeStyle = '#6c919e';
    line(0, h/2 - dr, w, h/2 - dr);
    line(0, h/2 + dr, w, h/2 + dr);
    for (const x of field.crossings) {
      const pt = point(x.x, x.z);
      const bw = x.width * scale, bh = x.length * scale;
      c.fillStyle = x.isBridge ? '#b59c6a' : '#648686';
      c.fillRect(pt.x - bw/2, pt.y - bh/2, bw, bh);
      c.strokeStyle = '#1f3635';
      for (let y = -bh/2; y < bh/2; y += 4) line(pt.x - bw/2, pt.y + y, pt.x + bw/2, pt.y + y);
    }
  }
  if (!s.spectator) {
    c.fillStyle = 'rgba(3,14,18,.32)';
    c.fillRect(0, 0, w, h);
    const friendly = s.units.filter(u => u.side === s.activeSide && u.alive > 0);
    for (const u of friendly) {
      const pt = point(u.x, u.z);
      const r = u.sightRadius * scale;
      if (r <= 0) continue;
      const halo = c.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
      halo.addColorStop(0, '#67c2a530');
      halo.addColorStop(1, '#67c2a50a');
      c.fillStyle = halo;
      c.strokeStyle = '#9edbc222';
      circle(pt.x, pt.y, r); c.fill(); c.stroke();
    }
  }
  if (heat && heat.layer !== 'off') renderHeatmapOverlay(c, p, heat);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  for (const o of s.objectives) {
    const at = point(o.x, o.z);
    const r = scale * o.radius;
    c.fillStyle = '#ddb76a20';
    c.strokeStyle = '#f1ca7d';
    c.lineWidth = 1.4;
    circle(at.x, at.y, r); c.fill(); c.setLineDash([6, 4]); c.stroke(); c.setLineDash([]);
    c.font = 'bold 10px system-ui';
    // On narrow maps the depot name can obscure three formation markers.
    const label = (r < 31 ? o.label.replace(/ depot$/, '') : o.label).toUpperCase();
    const width = c.measureText(label).width + 10;
    c.fillStyle = '#18281fdf';
    c.fillRect(at.x - width/2, at.y - 9, width, 18);
    c.fillStyle = '#f8d68e';
    c.fillText(label, at.x, at.y);
  }

  for (const u of [...s.units].sort((a, b) => Number(a.selected) - Number(b.selected))) {
    if (u.alive <= 0) continue;
    const at = point(u.x, u.z);
    c.save();
    c.translate(at.x, at.y);
    const own = u.side === s.activeSide;
    const color = own ? '#83ebc4' : '#ff907a';
    const wide = Math.max(17, Math.min(36, u.width * scale * .92));
    const tall = Math.max(12, Math.min(19, u.depth * scale));
    if (u.selected) {
      c.strokeStyle = '#fff7cd';
      c.lineWidth = 2;
      circle(0, 0, wide * .64 + 6); c.stroke();
    }
    if (u.isGhost) { c.globalAlpha = .55; c.setLineDash([3, 2]); }
    c.rotate(-u.facing);
    c.lineWidth = 2;
    c.fillStyle = u.isGhost || u.inReserve ? '#162f2a' : color;
    c.strokeStyle = u.isGhost || u.inReserve ? color : '#0c211f';
    c.fillRect(-wide/2, -tall/2, wide, tall); c.strokeRect(-wide/2, -tall/2, wide, tall);
    c.strokeStyle = u.inReserve ? color : '#142b27';
    c.lineWidth = 1.5;
    if (u.unitType.includes('archer')) {
      circle(0, 0, 2.8); c.stroke();
    } else {
      line(-wide/2 + 2, -tall/2 + 2, wide/2 - 2, tall/2 - 2);
      if (u.unitType !== 'cavalry') line(wide/2 - 2, -tall/2 + 2, -wide/2 + 2, tall/2 - 2);
    }
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0, tall/2 + 6); c.lineTo(-4, tall/2 + 2); c.lineTo(4, tall/2 + 2); c.fill();
    c.restore();
    if (own) {
      const x = at.x, y = at.y - tall/2 - 8;
      c.fillStyle = '#102622';
      c.fillRect(x - 9, y - 6, 18, 12);
      c.fillStyle = u.routing > u.alive / 2 ? '#ff9975' : '#d3f8e3';
      c.font = 'bold 10px monospace';
      c.fillText(String(u.index % 10 + 1).padStart(2, '0'), x, y);
    }
  }
  c.fillStyle = '#dcdfcf'; c.font = 'bold 11px system-ui';
  c.textAlign = 'left';
  c.fillText(replay ?? (s.spectator ? 'BOTH SIDES' : 'YOUR VIEW'), 15, 19);
  c.textAlign = 'center'; c.fillText('N', w - 24, 17);
  c.strokeStyle = '#ebecd9'; c.lineWidth = 1.5;
  line(w - 24, 26, w - 24, 41); line(w - 28, 32, w - 24, 25); line(w - 20, 32, w - 24, 25);
  const end = 16 + 50 * scale;
  line(16, h - 17, end, h - 17);
  line(16, h - 21, 16, h - 15); line(end, h - 21, end, h - 15);
  c.fillStyle = '#e2e7db'; c.font = '11px monospace'; c.textAlign = 'left';
  c.fillText('50 m', end + 6, h - 17);
  c.restore();
}
