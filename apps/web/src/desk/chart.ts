import type { State } from './engine.js';
import type { Replay } from './comparison.js';
import { Atlas, camera, X, Y, type Camera, type Point, type Extent } from './terrain.js';

type Ctx = CanvasRenderingContext2D;
type Piece = Point & {
  unit: number;
  side: number;
  kind: string;
  people: number;
  reserve: boolean;
  target?: Point;
  trail: Point[];
};
type Sticker = { x: number; y: number; piece: Piece; corner: number };
const colors = ['#af3926', '#354e94'];
const dark = ['#592210', '#192c53'];
const TAU = Math.PI * 2;
const dot = (g: Ctx, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
};
function line(g: Ctx, ...xy: number[]) {
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.stroke();
}

function zone(g: Ctx, c: Camera, area: Point & { radius: number }) {
  const x = X(c, area.x),
    y = Y(c, area.z),
    r = area.radius * c.zoom;
  g.save();
  dot(g, x, y, r);
  g.fillStyle = '#ffdf7934';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = '#513e21bb';
  g.stroke();
  g.lineWidth = 1.8;
  g.setLineDash([7, 5]);
  g.strokeStyle = '#ffe8a1';
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 1;
  g.strokeStyle = '#6a50199c';
  dot(g, x, y, r - 4);
  g.stroke();
  for (let i = 0; i < 8; i++) {
    const dx = Math.cos((TAU * i) / 8),
      dy = Math.sin((TAU * i) / 8);
    line(g, x + dx * (r - 9), y + dy * (r - 9), x + dx * (r + 5), y + dy * (r + 5));
  }
  g.translate(x, y);
  g.lineWidth = 2;
  g.fillStyle = '#f2be4f';
  g.strokeStyle = '#51401c';
  dot(g, 0, 0, 8);
  g.fill();
  g.stroke();
  g.fillStyle = '#4a371f';
  g.beginPath();
  g.moveTo(0, -5);
  g.lineTo(4, 0);
  g.lineTo(0, 5);
  g.lineTo(-4, 0);
  g.fill();
  g.restore();
}
function ornament(g: Ctx, c: Camera) {
  const width = c.width,
    height = c.height;
  g.save();
  g.translate(width - 30, 34);
  g.fillStyle = '#26312a';
  g.textAlign = 'center';
  g.font = 'bold 11px Georgia,serif';
  g.fillText('N', 0, -13);
  g.lineWidth = 1;
  g.strokeStyle = '#2b3224';
  dot(g, 0, 2, 10);
  g.stroke();
  line(g, -14, 2, 14, 2);
  line(g, 0, -9, 0, 17);
  g.beginPath();
  g.moveTo(0, -10);
  g.lineTo(-5, 11);
  g.lineTo(0, 6);
  g.lineTo(5, 11);
  g.closePath();
  g.fill();
  g.fillStyle = '#fff3c4';
  g.beginPath();
  g.moveTo(0, -8);
  g.lineTo(0, 5);
  g.lineTo(4, 9);
  g.closePath();
  g.fill();
  g.restore();
  g.save();
  const meters = [5, 10, 20, 25, 50, 100, 200].filter((x) => x * c.zoom <= 86).at(-1) ?? 5;
  const len = meters * c.zoom;
  g.translate(15, height - 15);
  g.font = 'bold 11px system-ui';
  g.textAlign = 'left';
  g.lineWidth = 2.6;
  g.strokeStyle = '#e6deb6';
  g.strokeText(meters + ' m', 0, -7);
  g.fillStyle = '#252d24';
  g.fillText(meters + ' m', 0, -7);
  g.fillRect(0, 0, len, 4);
  g.fillStyle = '#f6e3ae';
  g.fillRect(len / 2, 1, len / 2 - 1, 2);
  g.restore();
}
function tracks(g: Ctx, c: Camera, f: Piece, selected: boolean) {
  if (!f.trail.length) return;
  g.save();
  g.beginPath();
  for (const p of [...f.trail, f]) g.lineTo(X(c, p.x), Y(c, p.z));
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = '#fdf6cd';
  g.lineWidth = selected ? 5 : 2.8;
  g.globalAlpha = selected ? 0.98 : 0.7;
  g.stroke();
  g.strokeStyle = colors[f.side];
  g.lineWidth = selected ? 3 : 1.6;
  g.stroke();
  g.restore();
}
function arrow(g: Ctx, c: Camera, f: Piece, active: boolean) {
  if (!f.target) return;
  const x = X(c, f.x),
    y = Y(c, f.z),
    end = X(c, f.target.x),
    top = Y(c, f.target.z),
    length = Math.hypot(end - x, top - y);
  g.save();
  g.globalAlpha = active ? 1 : 0.88;
  g.translate(x, y);
  g.rotate(Math.atan2(top - y, end - x));
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#fff4bd';
  g.lineWidth = active ? 6 : 4.7;
  if (length > 7) {
    line(g, 0, 0, length - 2, 0);
    const a = Math.min(8, length / 2);
    line(g, length - a, -4, length, 0, length - a, 4);
    g.strokeStyle = dark[f.side];
    g.lineWidth = active ? 3.2 : 2.3;
    g.setLineDash([7, 4]);
    line(g, 0, 0, length - 3, 0);
    g.setLineDash([]);
    line(g, length - a, -4, length, 0, length - a, 4);
  } else {
    dot(g, length, 0, 4);
    g.stroke();
    g.strokeStyle = colors[f.side];
    g.lineWidth = 2;
    g.stroke();
  }
  g.restore();
}
function symbol(g: Ctx, kind: string) {
  if (kind === 'block' || kind === 'spear_phalanx') {
    line(g, -6, -5, 6, 5);
    line(g, 6, -5, -6, 5);
    line(g, -6, -5, -6, 5);
    line(g, 6, -5, 6, 5);
  } else if (kind === 'outrider' || kind === 'warden') {
    line(g, -6, 1, 0, -5, 6, 1);
    if (kind === 'warden') line(g, -6, 6, 0, 0, 6, 6);
    else {
      dot(g, 0, 4, 2.1);
      g.fill();
    }
  } else {
    g.beginPath();
    g.arc(0, 2, 6, Math.PI, TAU);
    g.stroke();
    line(g, -6, 2, 6, 2);
    line(g, 0, 6, 0, -6);
  }
}
function place(pieces: Piece[], c: Camera, reported?: Point | null) {
  const result: Sticker[] = [];
  const compact = c.width < 488 || pieces.length > 12;
  const w = compact ? 34 : 42,
    h = compact ? 22 : 27;
  for (const piece of pieces) {
    const tx = X(c, piece.x),
      ty = Y(c, piece.z);
    if (tx < -1 || ty < -1 || tx > c.width + 1 || ty > c.height + 1) continue;
    let min = Infinity,
      xy = [0, 0];
    for (let i = 0; i <= 220; i++) {
      const angle = i * 2.4,
        radius = 6.9 * Math.sqrt(i);
      const x = Math.max(w / 2 + 4, Math.min(c.width - w / 2 - 4, tx + radius * 1.15 * Math.cos(angle)));
      const y = Math.max(h / 2 + 4, Math.min(c.height - h / 2 - 4, ty + radius * Math.sin(angle)));
      const offset = Math.hypot(x - tx, y - ty);
      const overlay =
        (x < 110 && y < 48) ||
        (x > c.width - 55 && y < 61) ||
        (x < 111 && y > c.height - 39) ||
        (x > c.width - 116 && y > c.height - 55);
      let penalty = offset + (overlay ? 600 : 0);
      if (
        reported &&
        Math.abs(X(c, reported.x) - x) < w / 2 + 14 &&
        Math.abs(Y(c, reported.z) - y) < h / 2 + 14
      )
        penalty += 700;
      for (const p of result) {
        const mx = w + 3 - Math.abs(p.x - x),
          my = h + 4 - Math.abs(p.y - y);
        if (mx > 0 && my > 0) penalty += Math.min(mx, my) * 94;
      }
      if (penalty < min) {
        min = penalty;
        xy = [x, y];
        if (!min) break;
      }
      if (radius > min * 1.24 + 10) break;
    }
    result.push({ x: xy[0], y: xy[1], piece, corner: w / 2 });
  }
  return result;
}
function counter(g: Ctx, k: Sticker, selected: boolean, active: boolean) {
  const f = k.piece,
    w = k.corner,
    h = w === 17 ? 11 : 13.5;
  g.save();
  g.translate(Math.round(k.x) + 0.5, Math.round(k.y) + 0.5);
  g.fillStyle = f.reserve ? '#595444' : colors[f.side];
  g.shadowBlur = 5;
  g.shadowOffsetY = 2;
  g.shadowColor = '#261608ad';
  g.beginPath();
  g.roundRect(-w, -h, w * 2, 2 * h, 3);
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = selected ? 3 : 1.3;
  g.strokeStyle = selected ? '#fff' : f.target ? '#ffe480' : '#f4e7c9';
  g.stroke();
  if (selected || active) {
    g.lineWidth = selected ? 2.3 : 1.4;
    g.strokeStyle = selected ? '#132b2a' : '#ffe270';
    g.beginPath();
    g.roundRect(-w - 2.4, -h - 2.4, w * 2 + 4.8, 2 * h + 4.8, 5);
    g.stroke();
  }
  if (f.reserve) {
    g.strokeStyle = '#f2c969';
    g.setLineDash([3, 3]);
    g.lineWidth = 1.5;
    line(g, -w + 3, h - 3, w - 3, h - 3);
    g.setLineDash([]);
  }
  g.strokeStyle = g.fillStyle = '#fff5dc';
  g.lineWidth = 1.7;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold ' + (w === 17 ? '11' : '12') + 'px system-ui';
  g.fillText(String(1 + (f.unit % 10)), w * 0.4, 0.7);
  g.translate(-w * 0.43, 0);
  if (w === 17) g.scale(0.8, 0.8);
  symbol(g, f.kind);
  g.restore();
}
function contact(g: Ctx, c: Camera, q: Point, side: number) {
  const x = X(c, q.x),
    y = Y(c, q.z);
  g.save();
  g.translate(x, y);
  g.rotate(Math.PI / 4);
  g.fillStyle = colors[side];
  g.strokeStyle = '#fff4d1';
  g.lineWidth = 2;
  g.fillRect(-10, -10, 20, 20);
  g.strokeRect(-10, -10, 20, 20);
  g.rotate(-Math.PI / 4);
  g.font = 'bold 15px system-ui';
  g.textAlign = 'center';
  g.fillStyle = '#fff4d1';
  g.fillText('?', 0, 5);
  g.restore();
}

export type Frame = {
  state: State;
  selected: number;
  active: number;
  extent: Extent;
  movie?: Replay;
  index: number;
};
function populate(f: Frame) {
  const v = f.state.live?.view;
  if (v) {
    const d = f.state.live!.plan;
    const tasks = d.commanders.flatMap((c) => c.options[c.index].orders);
    return v.units
      .filter((u) => u.people)
      .map(
        (u): Piece => ({
          ...u,
          side: v.side,
          kind: u.role,
          reserve: u.held,
          target: tasks.find((a) => a.unit === u.unit),
          trail: (f.state.last?.paths ?? []).flat().filter((a) => a.unit === u.unit),
        }),
      );
  }
  const m = f.movie!,
    row = m.frames[f.index];
  const tasks = m.orders.flatMap(
    (side) => side.find((t) => t.tick <= row.tick && row.tick - t.tick < 100)?.units ?? [],
  );
  return m.groups
    .map(
      (u): Piece => ({
        ...u,
        reserve: false,
        x: row.bodies[3 * u.unit],
        z: row.bodies[3 * u.unit + 1],
        people: row.bodies[3 * u.unit + 2],
        target: tasks.find((t) => t.unit === u.unit),
        trail: m.frames
          .slice(Math.max(0, f.index - 12), f.index)
          .map((v) => ({ x: v.bodies[3 * u.unit], z: v.bodies[3 * u.unit + 1] })),
      }),
    )
    .filter((u) => u.people);
}

export class Chart {
  private atlas = new Atlas();
  private stickers: Sticker[] = [];
  private last?: Replay;
  private bounds: Point[] = [];
  constructor(
    private canvas: HTMLCanvasElement,
    select: (id: number) => void,
  ) {
    canvas.addEventListener('click', (e) => {
      const box = canvas.getBoundingClientRect(),
        x = e.clientX - box.left,
        y = e.clientY - box.top;
      const key = this.stickers
        .filter((k) => Math.abs(x - k.x) <= k.corner + 6 && Math.abs(y - k.y) <= 20)
        .sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y))[0];
      if (key) select(key.piece.unit);
    });
  }
  paint(f: Frame) {
    const g = this.canvas.getContext('2d')!,
      v = f.state.live?.view;
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio || 1);
    if (width < 120 || height < 120) return;
    const w = Math.round(width * dpr),
      h = Math.round(height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    g.setTransform(w / width, 0, 0, h / height, 0, 0);
    const pieces = populate(f);
    const area = v?.zone ?? f.state.last!.area;
    const selected = f.state.live?.plan.commanders[f.active]?.members ?? [];
    if (f.movie && this.last !== f.movie) {
      this.last = f.movie;
      const p = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
      // Freeze framing at the common decision, so changing a replay
      // neither shifts the terrain nor follows a retreat to the map edge.
      for (const frame of f.movie.frames.slice(0, 1))
        for (let n = 0; n < frame.bodies.length; n += 3) {
          const [x, z] = [frame.bodies[n], frame.bodies[n + 1]];
          if (frame.bodies[n + 2]) {
            p.minX = Math.min(p.minX, x);
            p.maxX = Math.max(p.maxX, x);
            p.minZ = Math.min(p.minZ, z);
            p.maxZ = Math.max(p.maxZ, z);
          }
        }
      this.bounds = [
        { x: p.minX, z: p.minZ },
        { x: p.maxX, z: p.maxZ },
      ];
    }
    if (v) {
      this.last = undefined;
      this.bounds = [];
    }
    const points = v
      ? [
          ...pieces,
          ...(v.contact ? [v.contact] : []),
          ...f.state.live!.plan.commanders.flatMap((c) => c.options.flatMap((o) => o.orders)),
        ]
      : this.bounds;
    const c = camera(points, area, f.extent, width, height);
    this.atlas.paint(g, f.state.setup.field, c, dpr);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    zone(g, c, area);
    for (const u of pieces) tracks(g, c, u, u.unit === f.selected);
    for (const u of pieces) arrow(g, c, u, u.unit === f.selected);
    ornament(g, c);
    this.stickers = place(pieces, c, v?.contact);
    const clipped = pieces.length - this.stickers.length;
    if (clipped > 0) {
      g.save();
      g.fillStyle = '#12241fda';
      g.font = 'bold 11px system-ui';
      g.textAlign = 'center';
      g.fillRect(width / 2 - 47, height - 26, 94, 21);
      g.fillStyle = '#ffedb5';
      g.fillText(clipped + ' off map', width / 2, height - 12);
      g.restore();
    }
    for (const k of this.stickers) {
      const x = X(c, k.piece.x),
        y = Y(c, k.piece.z);
      if (Math.abs(k.x - x) < k.corner && Math.abs(k.y - y) < 10) continue;
      g.lineWidth = 1.4;
      g.strokeStyle = dark[k.piece.side];
      line(g, k.x, k.y, x, y);
      dot(g, x, y, 3);
      g.fillStyle = colors[k.piece.side];
      g.fill();
      g.strokeStyle = '#fff5d1';
      g.stroke();
    }
    for (const k of this.stickers)
      counter(g, k, k.piece.unit === f.selected, selected.includes(k.piece.unit));
    if (v?.contact) contact(g, c, v.contact, 1 - v.side);
  }
}
