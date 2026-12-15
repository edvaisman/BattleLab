import * as THREE from 'three';

/**
 * Generates a tileable procedural organic terrain micro-grain CanvasTexture (MIT, zero external files).
 */
export function createTerrainDetailTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  let state = 133742;
  const nextRand = (): number => {
    let t = (state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const wave =
        Math.sin((x / size) * Math.PI * 10) * Math.cos((y / size) * Math.PI * 10) * 8 +
        Math.sin(((x + y) / size) * Math.PI * 22) * 5;
      const grain = (nextRand() - 0.5) * 26;
      const v = Math.max(185, Math.min(255, Math.round(234 + wave + grain)));
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = Math.max(180, v - 4);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(90, 90);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp heraldic faction banner texture with antique gold trim.
 */
export function createBannerTexture(
  primaryHex: string,
  secondaryHex: string,
  symbol: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 128;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background cloth
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical cloth weave sheen
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.2)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Gold border trim
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, w - 16, h - 22);

  // Emblem
  ctx.fillStyle = secondaryHex;
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 6;
  const cx = w * 0.5;
  const cy = h * 0.44;

  if (symbol === 'crescent') {
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = primaryHex;
    ctx.beginPath();
    ctx.arc(cx + 10, cy - 4, 21, 0, Math.PI * 2);
    ctx.fill();
  } else if (symbol === 'lambda') {
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy + 28);
    ctx.lineTo(cx, cy - 28);
    ctx.lineTo(cx + 26, cy + 28);
    ctx.stroke();
  } else if (symbol === 'cross') {
    ctx.fillRect(cx - 8, cy - 32, 16, 64);
    ctx.fillRect(cx - 28, cy - 10, 56, 16);
  } else if (symbol === 'lotus') {
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.55;
      ctx.beginPath();
      ctx.ellipse(cx + 17 * Math.sin(a), cy + 10 - 17 * Math.cos(a), 7, 19, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(cx - 23, cy + 16, 46, 6);
  } else if (symbol === 'seal') {
    ctx.strokeRect(cx - 27, cy - 27, 54, 54);
    ctx.fillRect(cx - 3, cy - 27, 6, 54);
    for (const x of [cx - 18, cx + 12]) {
      ctx.fillRect(x, cy - 16, 6, 32);
      ctx.fillRect(x - 4, cy - 4, 14, 6);
    }
  } else if (symbol === 'bolt') {
    ctx.beginPath();
    ctx.moveTo(cx + 4, cy - 34);
    ctx.lineTo(cx - 22, cy + 4);
    ctx.lineTo(cx - 3, cy + 4);
    ctx.lineTo(cx - 11, cy + 34);
    ctx.lineTo(cx + 23, cy - 7);
    ctx.lineTo(cx + 5, cy - 7);
    ctx.lineTo(cx + 18, cy - 34);
    ctx.fill();
  } else if (symbol === 'chevrons') {
    ctx.lineWidth = 10;
    for (const y of [cy - 5, cy + 18]) {
      ctx.beginPath();
      ctx.moveTo(cx - 28, y);
      ctx.lineTo(cx, y - 16);
      ctx.lineTo(cx + 28, y);
      ctx.stroke();
    }
  } else if (symbol === 'sun') {
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22);
      ctx.lineTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
      ctx.stroke();
    }
  } else {
    // Imperial eagle / diamond chevron
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30);
    ctx.lineTo(cx + 28, cy);
    ctx.lineTo(cx, cy + 30);
    ctx.lineTo(cx - 28, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = primaryHex;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
