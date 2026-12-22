/** The briefing gets just public terrain, own formations and at most
 * one delivered sighting. Displace crowded symbols, never their anchors.
 */
import { color } from './field.mjs';

function icon(ctx, role, x, y, k) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.lineWidth = 1.55;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const path =
    role === 'block'
      ? 'M-6 -5 L6 -5 L5 2 Q3 6 0 7 Q-3 6 -5 2Z M0 -5V6'
      : role === 'relay'
        ? 'M-5 -6 Q5 -5 5 5 L-5 -6 M-3 4 L5 -4 M2 -4 H5 V-1'
        : role === 'outrider'
          ? 'M-6 4 L0 -3 L6 4 M-4 -4 L0 -8 L4 -4 M0 -3V5'
          : 'M-6 4 L0 -3 L6 4 M-6 -1 L0 -8 L6 -1';
  ctx.stroke(new Path2D(path));
  ctx.restore();
}
function dot(ctx, x, y, r, stroke, fill, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}
export function chart(canvas, info, spec) {
  const { brief: b, terrain: map, ground } = info;
  const ctx = canvas.getContext('2d'),
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const dpi = Math.min(3, devicePixelRatio || 1);
  canvas.width = Math.round(w * dpi);
  canvas.height = Math.round(h * dpi);
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  const [zone] = b.zones,
    ours = color(b.side),
    enemy = color(1 - b.side);
  const people = b.friendly.filter((g) => g.people > 0);
  const plots = b.report ? [...people, b.report] : people;
  const z0 = Math.min(zone.z - zone.radius, ...plots.map((g) => g.z));
  const z1 = Math.max(zone.z + zone.radius, ...plots.map((g) => g.z));
  const x0 = Math.min(zone.x - zone.radius, ...plots.map((g) => g.x));
  const x1 = Math.max(zone.x + zone.radius, ...plots.map((g) => g.x));
  const small = w < 390 || h < 300;
  const pad = small ? 29 : 47;
  const s = Math.min(
    (w - 2 * pad) / (x1 - x0),
    (h - 2 * pad) / (z1 - z0),
    Math.min(h, w) / (zone.radius * 2.5),
  );
  const x = (p) => w / 2 + (p - (x0 + x1) / 2) * s,
    y = (p) => h / 2 + (p - (z0 + z1) / 2) * s;
  ctx.fillStyle = '#223431';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(ground, x(-map.width / 2), y(-map.depth / 2), map.width * s, map.depth * s);
  ctx.fillStyle = 'rgba(11,30,32,.21)';
  ctx.fillRect(0, 0, w, h);
  ctx.beginPath();
  for (let u = -400; u <= 400; u += 50) {
    ctx.moveTo(x(u), 0);
    ctx.lineTo(x(u), h);
    ctx.moveTo(0, y(u));
    ctx.lineTo(w, y(u));
  }
  ctx.strokeStyle = 'rgba(211,245,229,.063)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const center = [x(zone.x), y(zone.z)];
  ctx.setLineDash([5, 5]);
  dot(ctx, ...center, zone.radius * s, '#e2e5cfb5', '#dce2bf12', 1.6);
  ctx.setLineDash([]);
  // Small cross marks the fixed center.
  ctx.strokeStyle = '#dde7ce90';
  ctx.beginPath();
  ctx.moveTo(center[0] - 6, center[1]);
  ctx.lineTo(center[0] + 6, center[1]);
  ctx.moveTo(center[0], center[1] - 6);
  ctx.lineTo(center[0], center[1] + 6);
  ctx.stroke();
  const circles = [];
  const radius = small ? 10 : 13;
  if (b.report) circles.push({ x: x(b.report.x), y: y(b.report.z), radius: radius + 2 });
  // Find the closest clear point. All locations are measured in CSS pixels.
  function place(a, c, r) {
    let best = Infinity,
      pt;
    for (let k = 0; k < 16; k++) {
      const distance = 5 * k;
      for (let j = 0; j < (k ? 28 : 1); j++) {
        const dx = Math.sin((2 * Math.PI * j) / 28) * distance,
          dy = Math.cos((2 * Math.PI * j) / 28) * distance;
        const x = a + dx,
          y = c + dy;
        if (x < r + 4 || y < r + 5 || x > w - r - 4 || y > h - r - 5) continue;
        if ((x > w - 55 && y < 40) || (x < 69 && y > h - 35)) continue;
        const overlap = circles.reduce(
          (sum, g) => sum + Math.max(0, r + g.radius + 3 - Math.hypot(x - g.x, y - g.y)),
          0,
        );
        const penalty = distance + 100 * overlap;
        if (penalty < best) {
          best = penalty;
          pt = { x, y, radius: r };
        }
      }
      if (best <= distance) break;
    }
    pt ??= { x: a, y: c, radius: r };
    circles.push(pt);
    return pt;
  }
  const marks = people.map((g) => {
    const a = x(g.x),
      c = y(g.z);
    const strong = spec.local ? b.command.includes(g.index) : spec.options.some((o) => o[3] === g.sector);
    const r = strong ? radius : radius * 0.77;
    return { g, a, c, strong, ...place(a, c, r) };
  });
  for (const m of marks) {
    if (Math.hypot(m.a - m.x, m.c - m.y) < m.radius) continue;
    ctx.beginPath();
    ctx.moveTo(m.a, m.c);
    ctx.lineTo(m.x, m.y);
    ctx.strokeStyle = '#cde1dcaa';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    dot(ctx, m.a, m.c, 2, null, ours);
  }
  for (const m of marks) {
    dot(ctx, m.x, m.y, m.radius + 1, '#101e1f', m.strong ? ours : '#172628', 2);
    dot(ctx, m.x, m.y, m.radius, m.strong ? '#f9f5dbaa' : ours, null, 1.3);
    ctx.strokeStyle = m.strong ? '#162022' : ours;
    icon(ctx, m.g.role, m.x, m.y, m.radius / 13);
    if (info.highlight === m.g.index) {
      dot(ctx, m.x, m.y, m.radius + 3, '#fff8d0', null, 2.2);
    }
  }
  if (b.report) {
    const px = x(b.report.x),
      py = y(b.report.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#1d292b';
    ctx.strokeStyle = enemy;
    ctx.lineWidth = 2;
    ctx.fillRect(-7, -7, 14, 14);
    ctx.strokeRect(-7, -7, 14, 14);
    ctx.restore();
    dot(ctx, px, py, 2.6, null, enemy);
    ctx.setLineDash([2, 4]);
    dot(ctx, px, py, 16, enemy, null, 1);
    ctx.setLineDash([]);
    ctx.font = '600 11px system-ui';
    const label = 'Contact',
      width = ctx.measureText(label).width + 16;
    for (const sign of [1, -1]) {
      const sx = px + sign * (22 + width / 2),
        sy = py;
      if (
        sx < width / 2 + 5 ||
        sx > w - width / 2 - 5 ||
        marks.some((m) => Math.abs(m.x - sx) < width / 2 + m.radius && Math.abs(m.y - sy) < 12 + m.radius)
      )
        continue;
      ctx.fillStyle = '#12201fd9';
      ctx.fillRect(sx - width / 2, sy - 11, width, 22);
      ctx.fillStyle = enemy;
      ctx.textAlign = 'center';
      ctx.fillText(label, sx, sy + 4);
      break;
    }
  }
  ctx.strokeStyle = '#d4e0d9';
  ctx.lineWidth = 1;
  const length = 50 * s < 92 ? 50 : 25;
  ctx.beginPath();
  ctx.moveTo(11, h - 13);
  ctx.lineTo(11, h - 9);
  ctx.lineTo(11 + length * s, h - 9);
  ctx.lineTo(11 + length * s, h - 13);
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#d6e6df';
  ctx.font = '11px system-ui';
  ctx.fillText(length + ' m', 11, h - 16);
  return marks;
}
