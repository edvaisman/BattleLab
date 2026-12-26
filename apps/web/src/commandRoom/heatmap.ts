import { fnv1aHex } from './challenge.js';
import type { CanvasProjection } from './canvas.js';
import type { FogSnapshot, HeatmapCell, HeatmapLayer, TacticalHeatmapGrid } from './types.js';

export const HEATMAP_LAYERS: readonly HeatmapLayer[] = ['off', 'combined', 'casualty', 'control', 'pressure'] as const;
export const DEFAULT_HEATMAP_COLS = 16;
export const DEFAULT_HEATMAP_ROWS = 12;

export interface HeatmapOptions {
  layer?: HeatmapLayer;
  cols?: number;
  rows?: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Computes a deterministic 2D tactical heatmap STRICTLY from a FogSnapshot.
 * Hidden enemy units (omitted from `snapshot.units`) and post-disappearance live stats
 * of ghost contacts NEVER enter this calculation unless Spectator mode explicitly
 * produced an unfiltered snapshot.
 */
export function computeTacticalHeatmap(
  snapshot: FogSnapshot,
  options: HeatmapOptions = {},
): TacticalHeatmapGrid {
  const layer: HeatmapLayer = options.layer ?? 'off';
  const cols = Math.max(4, Math.min(32, Math.floor(options.cols ?? DEFAULT_HEATMAP_COLS)));
  const rows = Math.max(4, Math.min(24, Math.floor(options.rows ?? DEFAULT_HEATMAP_ROWS)));
  const halfW = Math.max(10, snapshot.worldHalfW);
  const halfD = Math.max(10, snapshot.worldHalfD);
  const cellW = (halfW * 2) / cols;
  const cellD = (halfD * 2) / rows;
  const sigma = Math.max(16, Math.hypot(cellW, cellD) * 1.35);
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);

  const cells: HeatmapCell[] = [];
  let maxCasualty = 0;
  let maxPressure = 0;
  let friendlyControlledCells = 0;
  let enemyControlledCells = 0;
  let contestedCells = 0;

  for (let row = 0; row < rows; row++) {
    const wz = halfD - (row + 0.5) * cellD;
    for (let col = 0; col < cols; col++) {
      const wx = -halfW + (col + 0.5) * cellW;
      let casualtyRaw = 0;
      let friendlyInfluence = 0;
      let enemyInfluence = 0;
      let engagedHeat = 0;

      for (const u of snapshot.units) {
        const dx = wx - u.x;
        const dz = wz - u.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > sigma * sigma * 9) continue;
        const falloff = Math.exp(-d2 * invTwoSigmaSq);
        const weight = u.isGhost ? 0.55 : 1.0;

        const losses = Math.max(0, u.initial - u.alive);
        casualtyRaw += (losses / 40) * falloff * weight;

        const aliveFactor = Math.max(0, u.alive) / 35;
        if (u.side === snapshot.activeSide) {
          friendlyInfluence += aliveFactor * falloff;
        } else {
          enemyInfluence += aliveFactor * falloff * weight;
        }

        if (u.engaged > 0) {
          engagedHeat += (u.engaged / 25) * falloff * weight;
        }
      }

      let objectiveBoost = 0;
      for (const obj of snapshot.objectives) {
        const dx = wx - obj.x;
        const dz = wz - obj.z;
        const r = Math.max(10, obj.radius * 1.4);
        const d2 = dx * dx + dz * dz;
        if (d2 <= r * r) {
          objectiveBoost = Math.max(objectiveBoost, 1 - Math.sqrt(d2) / r);
        }
      }

      const casualty = round3(clamp01(casualtyRaw));
      const totalInfluence = friendlyInfluence + enemyInfluence;
      const controlRaw = totalInfluence > 0.02 ? (friendlyInfluence - enemyInfluence) / (totalInfluence + 0.25) : 0;
      const control = round3(Math.max(-1, Math.min(1, controlRaw)));
      const contestedProximity = Math.min(friendlyInfluence, enemyInfluence) * 2;
      const pressure = round3(clamp01(engagedHeat * 0.65 + contestedProximity * 0.55 + objectiveBoost * 0.25));
      const combined = round3(clamp01(Math.max(casualty * 0.9, pressure * 0.95, Math.abs(control) * 0.45)));

      if (casualty > maxCasualty) maxCasualty = casualty;
      if (pressure > maxPressure) maxPressure = pressure;

      if (friendlyInfluence > 0.12 && enemyInfluence > 0.12 && Math.abs(control) < 0.35) {
        contestedCells += 1;
      } else if (control >= 0.2) {
        friendlyControlledCells += 1;
      } else if (control <= -0.2) {
        enemyControlledCells += 1;
      }

      cells.push({ col, row, wx: Math.round(wx * 10) / 10, wz: Math.round(wz * 10) / 10, casualty, control, pressure, combined });
    }
  }

  const hash = fnv1aHex(
    JSON.stringify({
      tick: snapshot.tick,
      cols,
      rows,
      fogSafe: !snapshot.spectator,
      cells: cells.map((c) => [c.casualty, c.control, c.pressure]),
    }),
  );

  return {
    layer,
    cols,
    rows,
    worldHalfW: halfW,
    worldHalfD: halfD,
    cells,
    maxCasualty: round3(maxCasualty),
    maxPressure: round3(maxPressure),
    friendlyControlledCells,
    enemyControlledCells,
    contestedCells,
    fogSafe: !snapshot.spectator,
    hash,
  };
}

export function renderHeatmapOverlay(
  ctx: CanvasRenderingContext2D,
  proj: CanvasProjection,
  heatmap: TacticalHeatmapGrid,
): void {
  if (heatmap.layer === 'off' || heatmap.cells.length === 0) return;

  const cellW = (heatmap.worldHalfW * 2) / heatmap.cols;
  const cellD = (heatmap.worldHalfD * 2) / heatmap.rows;

  ctx.save();
  for (const cell of heatmap.cells) {
    let fill = '';
    if (heatmap.layer === 'casualty') {
      if (cell.casualty < 0.04) continue;
      fill = `rgba(224, 90, 71, ${Math.min(0.62, cell.casualty * 0.65).toFixed(3)})`;
    } else if (heatmap.layer === 'control') {
      if (Math.abs(cell.control) < 0.08) continue;
      if (cell.control > 0) {
        fill = `rgba(111, 194, 158, ${Math.min(0.45, cell.control * 0.48).toFixed(3)})`;
      } else {
        fill = `rgba(223, 110, 87, ${Math.min(0.45, -cell.control * 0.48).toFixed(3)})`;
      }
    } else if (heatmap.layer === 'pressure') {
      if (cell.pressure < 0.06) continue;
      fill = `rgba(242, 184, 90, ${Math.min(0.58, cell.pressure * 0.6).toFixed(3)})`;
    } else {
      // combined
      if (cell.combined < 0.06) continue;
      if (cell.casualty >= cell.pressure && cell.casualty >= 0.18) {
        fill = `rgba(224, 90, 71, ${Math.min(0.54, cell.casualty * 0.56).toFixed(3)})`;
      } else if (cell.pressure >= 0.22) {
        fill = `rgba(242, 184, 90, ${Math.min(0.48, cell.pressure * 0.5).toFixed(3)})`;
      } else if (cell.control > 0.12) {
        fill = `rgba(111, 194, 158, ${Math.min(0.32, cell.control * 0.34).toFixed(3)})`;
      } else if (cell.control < -0.12) {
        fill = `rgba(223, 110, 87, ${Math.min(0.32, -cell.control * 0.34).toFixed(3)})`;
      } else {
        continue;
      }
    }

    const topLeft = proj.worldToCanvas(cell.wx - cellW / 2, cell.wz + cellD / 2);
    const botRight = proj.worldToCanvas(cell.wx + cellW / 2, cell.wz - cellD / 2);
    ctx.fillStyle = fill;
    ctx.fillRect(topLeft.x, topLeft.y, botRight.x - topLeft.x, botRight.y - topLeft.y);
  }
  ctx.restore();
}
