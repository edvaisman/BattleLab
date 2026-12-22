// Small, read-only renderer. Never interpolates invented movements or
// supplies observations to the game. Sizes are chosen in CSS pixels.
export async function readData(key) {
  const res = await fetch('./orders-v1/' + key + '.bin');
  if (!res.ok) throw Error('No recording');
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Some hosts decompress a gzip response already.
  const content =
    bytes[0] === 31 && bytes[1] === 139
      ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')))
      : new Response(bytes);
  return content.json();
}

export function decode(data, map) {
  const bytes = atob(data.positions);
  delete data.positions;
  const count = map.groups.reduce((n, g) => n + g.n, 0);
  const last = new Int16Array(2 * count);
  let offset = 0;
  const next = () => bytes.charCodeAt(offset++);
  const coord = (code, i) => {
    if (code === 254) last[i] = next() | (next() << 8);
    else last[i] += code - 127;
    return last[i];
  };
  for (const f of data.frames) {
    const p = (f.people = new Int16Array(2 * count));
    for (let i = 0; i < count; i++) {
      const x = next();
      if (x === 255) p[2 * i] = 32767;
      else {
        p[2 * i] = coord(x, i * 2);
        p[2 * i + 1] = coord(next(), i * 2 + 1);
      }
    }
  }
  if (offset !== bytes.length) throw Error('Damaged track');
  return data;
}

export function relief(map) {
  const img = document.createElement('canvas'),
    ctx = img.getContext('2d');
  const n = map.samples;
  img.width = img.height = n * 4;
  const pixels = ctx.createImageData(img.width, img.height);
  const lerp = (a, b, t) => a + (b - a) * t;
  function at(array, x, z) {
    x = Math.min(n - 1.001, Math.max(0, x));
    z = Math.min(n - 1.001, Math.max(0, z));
    const i = Math.floor(x),
      j = Math.floor(z),
      k = j * n + i;
    return lerp(lerp(array[k], array[k + 1], x - i), lerp(array[k + n], array[k + n + 1], x - i), z - j);
  }
  for (let z = 0; z < img.height; z++)
    for (let x = 0; x < img.width; x++) {
      const u = (x + 0.5) / 4 - 0.5,
        v = (z + 0.5) / 4 - 0.5;
      const h = at(map.heights, u, v);
      const slope = at(map.heights, u + 0.55, v + 0.55) - at(map.heights, u - 0.55, v - 0.55);
      const contour = Math.abs(h / 40 - Math.round(h / 40)) < 0.025;
      const forest = at(map.cover, u, v) * 0.01;
      const light =
        Math.max(-14, Math.min(16, slope * 0.94)) + Math.max(-6, Math.min(15, h * 0.07)) + (contour ? 9 : 0);
      const p = 4 * (z * img.width + x);
      pixels.data.set(
        [33 + light - forest * 14, 51 + light - forest * 7, 51 + light * 0.87 - forest * 11, 255],
        p,
      );
    }
  ctx.putImageData(pixels, 0, 0);
  return img;
}

export function camera(map, frames, group, follow, aspect, small, view) {
  const zone = map.zones[0];
  const xs = [zone.x],
    zs = [zone.z];
  // The two replays always share one scale and center.
  for (const frame of frames) {
    if (follow) {
      const g = frame.groups[group];
      if (g[2]) {
        xs.push(g[0], g[6]);
        zs.push(g[1], g[7]);
      }
    } else {
      for (let i = 0; i < frame.people.length; i += 2)
        if (frame.people[i] !== 32767) {
          xs.push(frame.people[i] / 2);
          zs.push(frame.people[i + 1] / 2);
        }
    }
  }
  const lowX = Math.min(...xs),
    highX = Math.max(...xs),
    lowZ = Math.min(...zs),
    highZ = Math.max(...zs);
  let width = highX - lowX,
    depth = highZ - lowZ;
  let x = (highX + lowX) / 2,
    z = (highZ + lowZ) / 2;
  if (follow) {
    width = Math.max(width + 35, small ? 50 : 74);
    depth = Math.max(depth + 42, small ? 50 : 74);
  } else {
    x = zone.x;
    z = zone.z;
    width = 2 * Math.max(highX - x, x - lowX, zone.radius + 10) + 18;
    depth = 2 * Math.max(highZ - z, z - lowZ, zone.radius + 10) + 18;
  }
  const h = Math.max(depth, width / aspect);
  if (!follow && view) {
    // Keep the camera steady as forces move.
    if (!view.h) view.h = h;
    return { x, z, h: view.h };
  }
  return { x, z, h };
}

const colors = ['#fac671', '#7ac5f4'];
export function color(side) {
  return colors[side];
}
export function paint(canvas, field, frame, cam, sel) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = Math.round(dpr * w),
    H = Math.round(dpr * h);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(W / w, 0, 0, H / h, 0, 0);
  const { map, terrain } = field;
  const s = h / cam.h,
    x = (v) => w / 2 + (v - cam.x) * s,
    y = (v) => h / 2 + (v - cam.z) * s;
  ctx.fillStyle = '#1b2a2a';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(terrain, x(-map.width / 2), y(-map.depth / 2), map.width * s, map.depth * s);
  for (const b of map.blocks) {
    ctx.fillStyle = '#111c20';
    ctx.strokeStyle = '#536669';
    ctx.lineWidth = 0.8;
    const box = [x(b.x - b.halfX), y(b.z - b.halfZ), 2 * s * b.halfX, 2 * s * b.halfZ];
    ctx.fillRect(...box);
    ctx.strokeRect(...box);
  }
  for (const zone of map.zones) {
    ctx.beginPath();
    ctx.arc(x(zone.x), y(zone.z), zone.radius * s, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(244,225,170,.073)';
    ctx.fill();
    ctx.strokeStyle = '#dedbcaab';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([6, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const g = frame.groups[sel],
    px = x(g[0]),
    py = y(g[1]),
    tx = x(g[6]),
    ty = y(g[7]);
  const size = Math.min(4.1, Math.max(w < 280 ? 1.08 : 1.55, s * (field.small ? 1.4 : 1.1)));
  function dots(j, selected) {
    const group = map.groups[j],
      c = colors[group.side];
    ctx.fillStyle = selected ? '#fff7df' : c;
    ctx.globalAlpha = selected ? 1 : 0.89;
    const r = size * (selected ? 1.34 : 1);
    for (let i = group.start; i < group.start + group.n; i++) {
      const a = frame.people[i * 2],
        b = frame.people[i * 2 + 1];
      if (a !== 32767) ctx.fillRect(x(a / 2) - r * 0.5, y(b / 2) - r * 0.5, r, r);
    }
  }
  for (let i = 0; i < map.groups.length; i++) if (i !== sel) dots(i, false);
  dots(sel, true);
  if (g[2]) {
    ctx.lineCap = 'round';
    const ring = field.small ? 6 : w < 260 ? 7 : 10;
    for (const under of [true, false]) {
      ctx.lineWidth = under ? 3.6 : 1.55;
      ctx.strokeStyle = under ? '#091413cc' : '#ffefc5';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(tx, ty);
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(px, py, ring, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = under ? 4.2 : 2;
      ctx.beginPath();
      ctx.moveTo(tx - 6, ty);
      ctx.lineTo(tx + 6, ty);
      ctx.moveTo(tx, ty - 6);
      ctx.lineTo(tx, ty + 6);
      ctx.stroke();
    }
  }
  // A real scale bar, even when following one formation.
  const len = [100, 50, 25, 10, 5, 2, 1].find((n) => n * s < Math.min(w * 0.24, 88)) || 1;
  ctx.strokeStyle = '#daebe7';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(10, h - 12);
  ctx.lineTo(10, h - 8);
  ctx.lineTo(10 + len * s, h - 8);
  ctx.lineTo(10 + len * s, h - 12);
  ctx.stroke();
  ctx.font = '11px system-ui';
  ctx.fillStyle = '#e2edea';
  ctx.fillText(len + ' m', 10, h - 16);
}
