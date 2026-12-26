import { drawField } from './chart.js';
import type { FogSnapshot, ObjectiveKind, ResponsiveLayoutMetrics, TacticalHeatmapGrid } from './types.js';
import { renderHeatmapOverlay } from './heatmap.js';

export interface CanvasProjection {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  worldToCanvas(wx: number, wz: number): { x: number; y: number };
  canvasToWorld(cx: number, cy: number): { wx: number; wz: number };
}

export function computeResponsiveLayout(width: number, height: number): ResponsiveLayoutMetrics {
  const safeW = Math.max(320, Math.round(width));
  const safeH = Math.max(480, Math.round(height));
  if (safeW < 768) {
    const pad = 12;
    const canvasWidth = Math.max(296, safeW - pad * 2);
    const canvasHeight = Math.max(220, Math.min(340, Math.round(canvasWidth * 0.78)));
    return {
      mode: 'mobile',
      width: safeW,
      height: safeH,
      columns: 1,
      canvasWidth,
      canvasHeight,
      minTouchTargetPx: 44,
      horizontalPaddingPx: pad,
      allowSidePanels: false,
    };
  }
  if (safeW < 1120) {
    const pad = 16;
    const canvasWidth = Math.max(420, Math.round((safeW - pad * 3) * 0.62));
    const canvasHeight = Math.max(300, Math.min(440, Math.round(canvasWidth * 0.7)));
    return {
      mode: 'tablet',
      width: safeW,
      height: safeH,
      columns: 2,
      canvasWidth,
      canvasHeight,
      minTouchTargetPx: 44,
      horizontalPaddingPx: pad,
      allowSidePanels: true,
    };
  }
  const pad = 20;
  const canvasWidth = Math.max(520, Math.min(840, Math.round((safeW - pad * 4) * 0.52)));
  const canvasHeight = Math.max(380, Math.min(540, Math.round(canvasWidth * 0.72)));
  return {
    mode: 'desktop',
    width: safeW,
    height: safeH,
    columns: 3,
    canvasWidth,
    canvasHeight,
    minTouchTargetPx: 38,
    horizontalPaddingPx: pad,
    allowSidePanels: true,
  };
}

export function createCanvasProjection(snapshot: FogSnapshot, width: number, height: number): CanvasProjection {
  const pad = 22;
  const spanX = Math.max(10, snapshot.worldHalfW * 2);
  const spanZ = Math.max(10, snapshot.worldHalfD * 2);
  // Fit the opening lines on both phone and desktop. Only already visible
  // formations may widen the view. South is positive Z in the mirrored arenas.
  const boardW = snapshot.field ? 2 * Math.max(204, ...snapshot.units.map(u => Math.abs(u.x))) : spanX;
  const boardH = snapshot.field ? 2 * Math.max(220, ...snapshot.units.map(u => Math.abs(u.z))) : spanZ;
  const scale = Math.min((width - pad * 2) / boardW, (height - pad * 2) / boardH);
  const direction = snapshot.field ? 1 : -1;
  const offsetX = width / 2;
  const offsetY = height / 2;

  return {
    width,
    height,
    scale,
    offsetX,
    offsetY,
    worldToCanvas(wx: number, wz: number) {
      return {
        x: offsetX + wx * scale,
        y: offsetY + direction * wz * scale,
      };
    },
    canvasToWorld(cx: number, cy: number) {
      return {
        wx: (cx - offsetX) / scale,
        wz: direction * (cy - offsetY) / scale,
      };
    },
  };
}

function objectiveStroke(kind: ObjectiveKind): string {
  switch (kind) {
    case 'bridge':
      return '#e07a5f';
    case 'ford':
    case 'escort':
    case 'depot_west':
      return '#7dd3a8';
    case 'depot_south':
    case 'crossing':
      return '#f2cb80';
    case 'depot_center':
      return '#8bb9d9';
    case 'sector':
      return '#c8d6cf';
    default:
      return '#adc1b7';
  }
}

export function renderTacticalCanvas(
  ctx: CanvasRenderingContext2D,
  snapshot: FogSnapshot,
  width: number,
  height: number,
  heatmap?: TacticalHeatmapGrid | null,
  replayLabel?: string | null,
  elevation?: Float32Array,
): CanvasProjection {
  const proj = createCanvasProjection(snapshot, width, height);
  if (snapshot.field) {
    drawField(ctx, snapshot, proj, elevation, heatmap, replayLabel);
    return proj;
  }

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Background terrain field
  ctx.fillStyle = '#0c1716';
  ctx.fillRect(0, 0, width, height);

  // Subtle tactical grid
  ctx.strokeStyle = 'rgba(173, 193, 183, 0.10)';
  ctx.lineWidth = 1;
  const step = 20;
  for (let gx = -Math.ceil(snapshot.worldHalfW / step) * step; gx <= snapshot.worldHalfW; gx += step) {
    const a = proj.worldToCanvas(gx, -snapshot.worldHalfD);
    const b = proj.worldToCanvas(gx, snapshot.worldHalfD);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  for (let gz = -Math.ceil(snapshot.worldHalfD / step) * step; gz <= snapshot.worldHalfD; gz += step) {
    const a = proj.worldToCanvas(-snapshot.worldHalfW, gz);
    const b = proj.worldToCanvas(snapshot.worldHalfW, gz);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Crossing center river band (stronger in Bridge Rescue mode)
  const west = proj.worldToCanvas(-snapshot.worldHalfW, 0);
  const east = proj.worldToCanvas(snapshot.worldHalfW, 0);
  ctx.strokeStyle = snapshot.mode === 'rescue' ? 'rgba(66, 138, 168, 0.50)' : 'rgba(92, 152, 168, 0.35)';
  ctx.lineWidth = snapshot.mode === 'rescue' ? 14 : 10;
  ctx.beginPath();
  ctx.moveTo(west.x, west.y);
  ctx.lineTo(east.x, east.y);
  ctx.stroke();

  // Rescue mode bridge integrity indicator across main span
  if (snapshot.mode === 'rescue' && snapshot.bridgeState) {
    const bA = proj.worldToCanvas(-12, -8);
    const bB = proj.worldToCanvas(-12, 8);
    ctx.strokeStyle =
      snapshot.bridgeState === 'destroyed'
        ? '#df6e57'
        : snapshot.bridgeState === 'damaged'
          ? '#f2a65a'
          : '#f2cb80';
    ctx.lineWidth = 5;
    if (snapshot.bridgeState === 'destroyed') {
      ctx.setLineDash([4, 4]);
    }
    ctx.beginPath();
    ctx.moveTo(bA.x, bA.y);
    ctx.lineTo(bB.x, bB.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Campaign mode supply route connectors between visible sector objectives
  if (snapshot.mode === 'campaign' && snapshot.objectives.length >= 2) {
    ctx.strokeStyle = 'rgba(242, 203, 128, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    snapshot.objectives.forEach((obj, i) => {
      const p = proj.worldToCanvas(obj.x, obj.z);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Fog-of-war sight halos (active only when Spectator is OFF)
  if (snapshot.fogActive) {
    ctx.fillStyle = 'rgba(6, 12, 12, 0.52)';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    for (const u of snapshot.units) {
      if (u.side !== snapshot.activeSide || u.alive <= 0 || u.sightRadius <= 0) continue;
      const p = proj.worldToCanvas(u.x, u.z);
      const r = u.sightRadius * proj.scale;
      const grad = ctx.createRadialGradient(p.x, p.y, r * 0.25, p.x, p.y, r);
      grad.addColorStop(0, 'rgba(34, 62, 54, 0.48)');
      grad.addColorStop(1, 'rgba(34, 62, 54, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Optional toggleable tactical heatmap overlay (computed strictly from FogSnapshot)
  if (heatmap && heatmap.layer !== 'off') {
    renderHeatmapOverlay(ctx, proj, heatmap);
  }

  // Objectives
  for (const obj of snapshot.objectives) {
    const p = proj.worldToCanvas(obj.x, obj.z);
    const r = Math.max(8, obj.radius * proj.scale);
    ctx.strokeStyle = objectiveStroke(obj.kind);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff6da';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(obj.label, p.x, p.y - r - 4);
  }

  // Drawable waypoint route
  if (snapshot.waypoints.length > 0) {
    ctx.strokeStyle = '#f2cb80';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    snapshot.waypoints.forEach((wp, i) => {
      const p = proj.worldToCanvas(wp.x, wp.z);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();

    snapshot.waypoints.forEach((wp, i) => {
      const p = proj.worldToCanvas(wp.x, wp.z);
      ctx.fillStyle = '#f2cb80';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0e1a19';
      ctx.font = 'bold 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x, p.y);
    });
  }

  // Units (friendly, visible enemy, and last-known ghost contacts)
  for (const u of snapshot.units) {
    if (u.alive <= 0) continue;
    const p = proj.worldToCanvas(u.x, u.z);
    const w = Math.max(10, Math.min(28, u.width * proj.scale));
    const d = Math.max(6, Math.min(18, u.depth * proj.scale));
    const isFriendly = u.side === snapshot.activeSide;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-u.facing);
    if (u.isGhost) {
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#e07a5f';
      ctx.setLineDash([3, 2]);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-w / 2, -d / 2, w, d);
    } else {
      ctx.fillStyle = isFriendly ? '#6fc29e' : '#df6e57';
      ctx.strokeStyle = u.selected ? '#fff6da' : isFriendly ? '#1c3b32' : '#4a1d17';
      ctx.lineWidth = u.selected ? 2.6 : 1.3;
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.strokeRect(-w / 2, -d / 2, w, d);
    }
    // Facing tick
    ctx.strokeStyle = '#fff6da';
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -d * 0.72);
    ctx.stroke();
    ctx.restore();
  }

  // Corner badge for fog state and mode
  ctx.fillStyle = snapshot.spectator ? 'rgba(242, 203, 128, 0.92)' : 'rgba(173, 193, 183, 0.85)';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const modeTag = snapshot.mode.toUpperCase();
  const baseBadge = snapshot.spectator ? `${modeTag} · SPECTATOR FULL VIEW` : `${modeTag} · FOG-SAFE VIEW`;
  const heatBadge = heatmap && heatmap.layer !== 'off' ? ` · HEAT:${heatmap.layer.toUpperCase()}` : '';
  const repBadge = replayLabel ? ` · ${replayLabel}` : '';
  ctx.fillText(`${baseBadge}${heatBadge}${repBadge}`, 10, 8);

  ctx.restore();
  return proj;
}
