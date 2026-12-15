import type { TelemetrySample } from '@battlelab/analytics';

export class TelemetryChart {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  render(samples: TelemetrySample[], color0: string, color1: string, maxAgents: number): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const padL = 32;
    const padR = 8;
    const padT = 10;
    const padB = 20;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal grid lines
    ctx.strokeStyle = 'rgba(235, 228, 214, 0.08)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = padT + (g / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
    }

    // Y axis labels
    ctx.fillStyle = '#8b95a3';
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    const yMax = Math.max(10, maxAgents);
    ctx.fillText(String(yMax), padL - 4, padT + 8);
    ctx.fillText(String(Math.round(yMax * 0.5)), padL - 4, padT + plotH * 0.5 + 3);
    ctx.fillText('0', padL - 4, padT + plotH + 3);

    if (samples.length < 2) {
      ctx.fillStyle = '#7e8896';
      ctx.textAlign = 'center';
      ctx.fillText('Start battle to record curves', padL + plotW * 0.5, padT + plotH * 0.52);
      return;
    }

    const maxT = Math.max(10, samples[samples.length - 1].time);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(maxT)}s`, w - padR, h - 5);
    ctx.textAlign = 'left';
    ctx.fillText('0s', padL, h - 5);

    const drawSeries = (
      getter: (s: TelemetrySample) => number,
      maxVal: number,
      stroke: string,
      dashed: boolean,
    ): void => {
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = dashed ? 1.25 : 2.1;
      ctx.globalAlpha = dashed ? 0.6 : 0.95;
      if (dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const x = padL + (s.time / maxT) * plotW;
        const norm = Math.max(0, Math.min(1, getter(s) / Math.max(1e-4, maxVal)));
        const y = padT + (1 - norm) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    // Cohesion curves (dashed)
    drawSeries((s) => s.army0Cohesion, 1, color0, true);
    drawSeries((s) => s.army1Cohesion, 1, color1, true);

    // Alive population curves (solid)
    drawSeries((s) => s.army0Alive - s.army0Withdrawn, yMax, color0, false);
    drawSeries((s) => s.army1Alive - s.army1Withdrawn, yMax, color1, false);
  }
}
