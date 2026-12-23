import type { BattleSimulation } from '@battlelab/simulation-core';

/** Static objectives and public terrain only. Both maps share the same
 * coordinates and draw units on top so a label never conceals a soldier. */
export function crossingMap(
  ctx: CanvasRenderingContext2D,
  w: BattleSimulation,
  X: (x: number) => number,
  Z: (z: number) => number,
  labels: boolean,
) {
  if (!w.mission?.spec.traffic) return;
  ctx.save();
  const t = w.terrain;
  const scale = X(1) - X(0);
  const line = (x1: number, z1: number, x2: number, z2: number, color: string, dashed = false) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = labels ? 1.8 : 1;
    ctx.setLineDash(dashed ? [6, 4] : []);
    ctx.moveTo(X(x1), Z(z1));
    ctx.lineTo(X(x2), Z(z2));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const tag = (x: number, z: number, title: string, color: string, align: CanvasTextAlign = 'center') => {
    if (!labels) return;
    ctx.font = '600 ' + (scale < 0.58 ? 10 : 12) + 'px system-ui';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(title).width;
    ctx.fillStyle = '#111c21ef';
    ctx.fillRect(
      X(x) - (align === 'center' ? width / 2 : align === 'right' ? width : 0) - 5,
      Z(z) - 9,
      width + 10,
      18,
    );
    ctx.fillStyle = color;
    ctx.fillText(title, X(x), Z(z));
  };
  if (w.convoy) {
    const { corridor: c, evacLineZ: exit } = w.convoy.config;
    const lo = c.x - c.halfWidth,
      hi = c.x + c.halfWidth;
    ctx.fillStyle = '#f7c06222';
    ctx.fillRect(X(lo), Z(c.zMax), X(hi) - X(lo), Z(c.zMax + 62) - Z(c.zMax));
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ffe8a480';
    ctx.strokeRect(X(lo), Z(c.zMax), X(hi) - X(lo), Z(c.zMax + 62) - Z(c.zMax));
    line(-t.halfW, exit, t.halfW, exit, '#8df3c4', true);
    line(lo, c.zMin, hi, c.zMin, '#ffe396');
    tag(Math.max(-t.halfW + 20, (12 - X(0)) / scale), exit, 'Exit ↑', '#adf3d5', 'left');
    const spaceRight = ctx.canvas.clientWidth - X(hi);
    const outside = spaceRight > 88;
    tag(
      hi + (outside ? 9 : -6) / scale,
      c.zMax + Math.min(31, 13 / scale),
      'Rear guard',
      '#ffdf90',
      outside ? 'left' : 'right',
    );
  }
  for (const lane of t.crossings) {
    const name = lane.isBridge ? 'Bridge' : lane.x < 0 ? 'West ford' : 'East ford';
    const height = t.riverHalfWidth + 5;
    const width = lane.width * 0.48;
    for (const sign of [-1, 1]) {
      const x = lane.x + sign * width;
      line(x, lane.z - height, x, lane.z + height, lane.isBridge ? '#f6e2b3' : '#d6effa', !lane.isBridge);
    }
    const z = lane.z - height - 13 / scale;
    tag(lane.x, z, name, lane.isBridge ? '#fff1d1' : '#d6effa');
  }
  ctx.restore();
}
