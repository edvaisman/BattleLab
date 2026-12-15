import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SingleTierAnalysisContext } from './analyzer.js';
import { sampleVertexPose, TWO_PI } from './sampler.js';
import { RUNTIME_CLIP_ID, type TierMeasurement } from './types.js';

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Renders a compact, deterministic SVG containing:
 *  - Side view (Z vs Y) and Front view (X vs Y) of foot landmarks at 4 march phases
 *  - Two-cycle foot height Y(cm) and planted contact window telemetry with seam at cycle=1.0
 *  - World-space Z drift under baseline 1.65 m vs per-kit fitted stride
 *
 * Includes required CC BY-SA 3.0 attribution footer for review plots derived from the 0 A.D. pack.
 */
export function renderTierDiagnosticSvg(
  ctx: SingleTierAnalysisContext,
  measurement: TierMeasurement,
): string {
  const width = 960;
  const height = 640;
  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">`,
  );
  parts.push(`<rect width="${width}" height="${height}" fill="#0f172a"/>`);

  // Header
  const title = `${measurement.kit} / ${measurement.tier} — Gait Calibration Diagnostic`;
  const sub = `sha256:${measurement.sourceSha256.slice(0, 12)} | baseline:${measurement.baselineStrideMetres}m | fit:${measurement.fittedStrideMetres ?? 'n/a'}m | slip RMS:${measurement.combinedBaselineSlipRmsCm}cm -> ${measurement.combinedPerKitFitSlipRmsCm}cm | L=${measurement.footMapping.left.soleVertexCount}v R=${measurement.footMapping.right.soleVertexCount}v exclCloth=${measurement.footMapping.excludedClothingLowVertices}`;
  parts.push(`<text x="20" y="28" fill="#f8fafc" font-size="16" font-weight="bold">${esc(title)}</text>`);
  parts.push(`<text x="20" y="48" fill="#94a3b8" font-size="11">${esc(sub)}</text>`);

  // Legend
  parts.push(`<circle cx="720" cy="24" r="5" fill="#38bdf8"/><text x="730" y="28" fill="#e2e8f0" font-size="11">Left foot (+X)</text>`);
  parts.push(`<circle cx="835" cy="24" r="5" fill="#fb923c"/><text x="845" y="28" fill="#e2e8f0" font-size="11">Right foot (-X)</text>`);

  // Row 1: 4 phase snapshots — Side (Z vs Y) & Front (X vs Y)
  const phases = [0.0, 0.25, 0.5, 0.75];
  const leftSet = new Set(measurement.footMapping.left.soleVertexIndices);
  const rightSet = new Set(measurement.footMapping.right.soleVertexIndices);

  const panelW = 220;
  const panelH = 185;
  for (let pIdx = 0; pIdx < phases.length; pIdx++) {
    const phase = phases[pIdx];
    const px = 20 + pIdx * (panelW + 13);
    const py = 65;

    const lSample =
      ctx.leftPointsPrimary[Math.round(phase * measurement.cadenceConvergence.primarySamplesPerCycle)];
    const rSample =
      ctx.rightPointsPrimary[Math.round(phase * measurement.cadenceConvergence.primarySamplesPerCycle)];
    const lTag = lSample?.inContact ? 'L:PLANTED' : 'L:SWING';
    const rTag = rSample?.inContact ? 'R:PLANTED' : 'R:SWING';

    parts.push(`<rect x="${px}" y="${py}" width="${panelW}" height="${panelH}" rx="6" fill="#1e293b" stroke="#334155"/>`);
    parts.push(
      `<text x="${px + 8}" y="${py + 16}" fill="#f1f5f9" font-size="11" font-weight="bold">phase=${phase.toFixed(2)} | ${lTag} ${rTag}</text>`,
    );

    // Side view (left half of panel): Z in [-0.65, 0.65], Y in [-0.02, 0.35]
    const sideX0 = px + 8;
    const sideW = 122;
    const plotY0 = py + 26;
    const plotH = 138;
    const groundY = plotY0 + plotH - 12;
    const mapZ = (z: number) => sideX0 + ((z + 0.65) / 1.3) * sideW;
    const mapY = (y: number) => groundY - (y / 0.35) * (plotH - 20);

    // Front view (right half of panel): X in [-0.30, 0.40]
    const frontX0 = px + 140;
    const frontW = 72;
    const mapX = (x: number) => frontX0 + ((x + 0.3) / 0.7) * frontW;

    parts.push(`<line x1="${sideX0}" y1="${groundY}" x2="${sideX0 + sideW}" y2="${groundY}" stroke="#475569" stroke-dasharray="3,2"/>`);
    parts.push(`<line x1="${frontX0}" y1="${groundY}" x2="${frontX0 + frontW}" y2="${groundY}" stroke="#475569" stroke-dasharray="3,2"/>`);
    parts.push(`<text x="${sideX0}" y="${py + panelH - 5}" fill="#64748b" font-size="9">Side (Z vs Y)</text>`);
    parts.push(`<text x="${frontX0}" y="${py + panelH - 5}" fill="#64748b" font-size="9">Front (X)</text>`);

    const phaseRad = phase * TWO_PI;
    for (let v = 0; v < ctx.tier.vertexCount; v++) {
      const pos = sampleVertexPose(ctx.tier, v, RUNTIME_CLIP_ID.MARCH, phaseRad, 0, true);
      if (pos.y > 0.34) continue;
      const isL = leftSet.has(v);
      const isR = rightSet.has(v);
      const color = isL ? '#38bdf8' : isR ? '#fb923c' : '#475569';
      const r = isL || isR ? 2.1 : 1.1;
      const opacity = isL || isR ? '0.95' : '0.45';
      const sx = mapZ(pos.z).toFixed(1);
      const sy = mapY(pos.y).toFixed(1);
      const fx = mapX(pos.x).toFixed(1);
      parts.push(`<circle cx="${sx}" cy="${sy}" r="${r}" fill="${color}" fill-opacity="${opacity}"/>`);
      parts.push(`<circle cx="${fx}" cy="${sy}" r="${r}" fill="${color}" fill-opacity="${opacity}"/>`);
    }
  }

  // Row 2: Two-cycle foot height Y(cm) plot with contact windows shaded and seam at 1.0
  const gx = 55;
  const gy = 270;
  const gw = 880;
  const gh = 145;
  parts.push(`<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" rx="4" fill="#1e293b" stroke="#334155"/>`);
  parts.push(`<text x="${gx + 8}" y="${gy + 16}" fill="#f1f5f9" font-size="11" font-weight="bold">Foot Sole Min-Y (cm) over 2 Full Cycles — Contact Windows Shaded, Loop Seam at 1.0</text>`);

  const maxH = Math.max(12, measurement.left.maxHeightCm, measurement.right.maxHeightCm);
  const mapCycleX = (c: number) => gx + 10 + (c / 2) * (gw - 20);
  const mapHeightY = (hCm: number) => gy + gh - 16 - (hCm / maxH) * (gh - 40);

  // Shaded contact windows
  for (const iv of measurement.left.contactIntervalsTwoCycles) {
    const x1 = mapCycleX(iv.startCycle);
    const x2 = mapCycleX(iv.endCycle);
    parts.push(`<rect x="${x1.toFixed(1)}" y="${gy + 22}" width="${Math.max(1, x2 - x1).toFixed(1)}" height="${gh - 38}" fill="#38bdf8" fill-opacity="0.14"/>`);
  }
  for (const iv of measurement.right.contactIntervalsTwoCycles) {
    const x1 = mapCycleX(iv.startCycle);
    const x2 = mapCycleX(iv.endCycle);
    parts.push(`<rect x="${x1.toFixed(1)}" y="${gy + 22}" width="${Math.max(1, x2 - x1).toFixed(1)}" height="${gh - 38}" fill="#fb923c" fill-opacity="0.14"/>`);
  }

  // Seam line at cycle = 1.0
  const seamX = mapCycleX(1.0);
  parts.push(`<line x1="${seamX.toFixed(1)}" y1="${gy + 22}" x2="${seamX.toFixed(1)}" y2="${gy + gh - 16}" stroke="#f43f5e" stroke-dasharray="4,3"/>`);
  parts.push(`<text x="${(seamX + 4).toFixed(1)}" y="${gy + 34}" fill="#fda4af" font-size="9">seam (1.0)</text>`);

  // Contact threshold 2.5 cm line
  const threshY = mapHeightY(2.5);
  parts.push(`<line x1="${gx + 10}" y1="${threshY.toFixed(1)}" x2="${gx + gw - 10}" y2="${threshY.toFixed(1)}" stroke="#64748b" stroke-dasharray="2,2"/>`);

  const leftPathY = ctx.leftPointsPrimary
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${mapCycleX(p.cyclePhase).toFixed(1)},${mapHeightY(p.minY * 100).toFixed(1)}`)
    .join(' ');
  const rightPathY = ctx.rightPointsPrimary
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${mapCycleX(p.cyclePhase).toFixed(1)},${mapHeightY(p.minY * 100).toFixed(1)}`)
    .join(' ');
  parts.push(`<path d="${leftPathY}" fill="none" stroke="#38bdf8" stroke-width="1.8"/>`);
  parts.push(`<path d="${rightPathY}" fill="none" stroke="#fb923c" stroke-width="1.8"/>`);
  parts.push(`<text x="${gx - 38}" y="${mapHeightY(0).toFixed(1)}" fill="#94a3b8" font-size="9">0cm</text>`);
  parts.push(`<text x="${gx - 42}" y="${mapHeightY(maxH).toFixed(1)}" fill="#94a3b8" font-size="9">${maxH.toFixed(0)}cm</text>`);

  // Row 3: Planted World-Z Residual Drift (cm) within Contact Windows
  const dy = 435;
  const dh = 155;
  parts.push(`<rect x="${gx}" y="${dy}" width="${gw}" height="${dh}" rx="4" fill="#1e293b" stroke="#334155"/>`);
  parts.push(
    `<text x="${gx + 8}" y="${dy + 16}" fill="#f1f5f9" font-size="11" font-weight="bold">Planted World-Z Drift (cm, mean-centered per contact) — Solid: Baseline ${measurement.baselineStrideMetres}m | Dashed: Fit ${measurement.fittedStrideMetres ?? 'n/a'}m</text>`,
  );

  const midY = dy + dh / 2 + 8;
  const scaleDrift = (cm: number) => midY - (cm / 12) * ((dh - 44) / 2);
  parts.push(`<line x1="${gx + 10}" y1="${midY.toFixed(1)}" x2="${gx + gw - 10}" y2="${midY.toFixed(1)}" stroke="#475569"/>`);
  parts.push(`<line x1="${seamX.toFixed(1)}" y1="${dy + 22}" x2="${seamX.toFixed(1)}" y2="${dy + dh - 14}" stroke="#f43f5e" stroke-dasharray="4,3"/>`);
  parts.push(`<text x="${gx - 42}" y="${scaleDrift(10).toFixed(1)}" fill="#94a3b8" font-size="9">+10cm</text>`);
  parts.push(`<text x="${gx - 34}" y="${midY.toFixed(1)}" fill="#94a3b8" font-size="9">0cm</text>`);
  parts.push(`<text x="${gx - 42}" y="${scaleDrift(-10).toFixed(1)}" fill="#94a3b8" font-size="9">-10cm</text>`);

  const drawWindowDrift = (
    windows: typeof ctx.leftWindowsPrimary,
    stride: number,
    color: string,
    dashed: boolean,
  ) => {
    for (const w of windows) {
      const wz = w.samples.map((s) => s.meanZ + stride * s.cyclePhase);
      const meanW = wz.reduce((a, b) => a + b, 0) / wz.length;
      const dStr = w.samples
        .map((s, i) => {
          const errCm = (wz[i] - meanW) * 100;
          return `${i === 0 ? 'M' : 'L'}${mapCycleX(s.cyclePhase).toFixed(1)},${scaleDrift(errCm).toFixed(1)}`;
        })
        .join(' ');
      parts.push(
        `<path d="${dStr}" fill="none" stroke="${color}" stroke-width="${dashed ? '1.3' : '2.0'}"${dashed ? ' stroke-dasharray="4,3"' : ''}/>`,
      );
    }
  };

  const fitStride = measurement.fittedStrideMetres ?? measurement.baselineStrideMetres;
  drawWindowDrift(ctx.leftWindowsPrimary, measurement.baselineStrideMetres, '#38bdf8', false);
  drawWindowDrift(ctx.leftWindowsPrimary, fitStride, '#bae6fd', true);
  drawWindowDrift(ctx.rightWindowsPrimary, measurement.baselineStrideMetres, '#fb923c', false);
  drawWindowDrift(ctx.rightWindowsPrimary, fitStride, '#fed7aa', true);

  // Attribution footer
  const attribution =
    'Diagnostic derived from BattleLab 0 A.D. infantry pack (CC BY-SA 3.0: Wildfire Games; Millennium A.D. / Aristeia / BattleLab Contributors).';
  parts.push(`<text x="20" y="${height - 14}" fill="#64748b" font-size="10">${esc(attribution)}</text>`);
  parts.push('</svg>');
  return parts.join('\n');
}

export function writeDiagnosticsBundle(
  outDir: string,
  contexts: readonly SingleTierAnalysisContext[],
  entries: readonly TierMeasurement[],
  tiersToRender: readonly string[] = ['LOD0', 'LOD2'],
): string[] {
  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  for (let i = 0; i < contexts.length; i++) {
    const ctx = contexts[i];
    const entry = entries[i];
    if (!tiersToRender.includes(entry.tier)) continue;
    const svg = renderTierDiagnosticSvg(ctx, entry);
    const filePath = join(outDir, `${entry.kit}-${entry.tier}.svg`);
    writeFileSync(filePath, svg, 'utf-8');
    written.push(filePath);
  }
  return written;
}
