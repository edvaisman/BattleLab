import * as THREE from 'three';

export type StandardCut = 'swallowtail' | 'shield_point';
export type HeraldicPatternId =
  | 'side0_chevron'
  | 'side0_cross_pattee'
  | 'side0_bars_lozenge'
  | 'side1_saltire'
  | 'side1_pale_annulet'
  | 'side1_bend_lozenges';

export interface StandardIdentitySpec {
  armyId: number;
  variantIndex: 0 | 1 | 2;
  cut: StandardCut;
  pattern: HeraldicPatternId;
}

const SIDE0_PATTERNS: readonly [HeraldicPatternId, HeraldicPatternId, HeraldicPatternId] = [
  'side0_chevron',
  'side0_cross_pattee',
  'side0_bars_lozenge',
];

const SIDE1_PATTERNS: readonly [HeraldicPatternId, HeraldicPatternId, HeraldicPatternId] = [
  'side1_saltire',
  'side1_pale_annulet',
  'side1_bend_lozenges',
];

/** Deterministically maps already-available formation identity (armyId + formationId/index)
 *  to one of three readily distinguishable heraldic designs and side-specific cloth cut.
 *  Never reads hidden simulation or AI state. */
export function resolveStandardSpec(
  armyId: number,
  formationId: string,
  formationIndex: number,
): StandardIdentitySpec {
  const side = armyId === 0 ? 0 : 1;
  // Deterministic hash of public formation id combined with index fallback so adjacent formations vary cleanly
  let hash = formationIndex * 2654435761;
  for (let i = 0; i < formationId.length; i++) {
    hash = Math.imul(hash ^ formationId.charCodeAt(i), 16777619) >>> 0;
  }
  const variantIndex = (Math.abs(formationIndex + (hash % 3)) % 3) as 0 | 1 | 2;
  return {
    armyId: side,
    variantIndex,
    cut: side === 0 ? 'swallowtail' : 'shield_point',
    pattern: side === 0 ? SIDE0_PATTERNS[variantIndex] : SIDE1_PATTERNS[variantIndex],
  };
}

/** Builds original, distinct cloth edge geometries for each side:
 *  - 'swallowtail' (Side 0): twin-pointed swallowtail gonfalon with notched lower hem.
 *  - 'shield_point' (Side 1): tapered heraldic shield-point banner with stepped shoulders.
 *  Both preserve the existing 2.1 x 3.1 banner bounds and 4x4 subdivision for wind sway. */
export function createStandardClothGeometry(cut: StandardCut): THREE.BufferGeometry {
  const width = 2.1;
  const height = 3.1;
  const segX = 8;
  const segY = 8;
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // u in [-1, 1] across width, v in [0, 1] from bottom (0) to top (1)
    const u = x / (width * 0.5);
    const v = (y + height * 0.5) / height;

    let nx = x;
    let ny = y;

    if (cut === 'swallowtail') {
      // Twin-pointed swallowtail notch at the bottom edge (v near 0)
      if (v < 0.34) {
        const notchFactor = (0.34 - v) / 0.34;
        // Deep V-cut in the center (u=0), crisp points at u=±0.85
        const centerCut = Math.max(0, 1 - Math.abs(u) * 1.15);
        ny += centerCut * notchFactor * 0.72;
        // Slight outward flare at the two swallowtail tips
        nx *= 1 + notchFactor * 0.06 * Math.abs(u);
      }
    } else {
      // Shield-point / pavise standard: crisp tapering point at the bottom center (u=0, v=0)
      if (v < 0.42) {
        const taperFactor = (0.42 - v) / 0.42;
        // Lift the outer corners upward into a bold central heraldic point
        ny += Math.pow(Math.abs(u), 1.35) * taperFactor * 0.78;
        nx *= 1 - taperFactor * 0.14;
      }
    }

    pos.setXY(i, nx, ny);
    uv.setXY(i, (nx / width) + 0.5, (ny / height) + 0.5);
  }

  geo.computeVertexNormals();
  return geo;
}

function parseHexColor(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

/** Generates a deterministic 128x192 RGBA DataTexture (MIT, works in both browser and Node)
 *  with bold heraldic geometry and quiet woven linen near detail. */
export function createStandardTexture(
  primaryHex: string,
  secondaryHex: string,
  pattern: HeraldicPatternId,
  width = 128,
  height = 192,
): THREE.DataTexture {
  const [pr, pg, pb] = parseHexColor(primaryHex);
  const [sr, sg, sb] = parseHexColor(secondaryHex);
  // Subtle dark trim/ink shade derived from primary for crisp high-contrast separation
  const dr = Math.round(pr * 0.45);
  const dg = Math.round(pg * 0.45);
  const db = Math.round(pb * 0.45);

  const data = new Uint8Array(width * height * 4);

  for (let py = 0; py < height; py++) {
    // v = 0 at bottom, 1 at top (matching PlaneGeometry UV)
    const v = py / (height - 1);
    const cy = v - 0.56; // Emblem centered slightly above swallowtail/point cut

    for (let px = 0; px < width; px++) {
      const u = px / (width - 1);
      const cx = u - 0.5;
      const aspectX = cx * (width / height); // isotropic coordinates

      // Quiet woven cloth warp/weft grain + subtle vertical drape shading
      const weave =
        (((px & 1) === 0 ? 3 : -3) + ((py & 1) === 0 ? 2 : -2)) * 0.7 +
        Math.sin(u * Math.PI * 3) * 6;

      // Crisp stitched outer border
      const nearBorder = u < 0.085 || u > 0.915 || v > 0.935 || v < 0.06;
      const innerStitch =
        !nearBorder && (u < 0.115 || u > 0.885 || v > 0.91 || v < 0.085);

      let isCharge = false;
      let isDarkAccent = false;

      switch (pattern) {
        case 'side0_chevron': {
          // Bold chief bar across top + broad upward chevron
          const inChief = v > 0.78 && v < 0.87 && u > 0.12 && u < 0.88;
          const chevDist = Math.abs(cy + 0.06 - (0.14 - Math.abs(cx) * 0.62));
          const inChevron = chevDist < 0.085 && Math.abs(cx) < 0.36;
          isCharge = inChief || inChevron;
          isDarkAccent = !isCharge && chevDist < 0.105 && Math.abs(cx) < 0.37;
          break;
        }
        case 'side0_cross_pattee': {
          // Bold flared cross pattée with center roundel
          const armV = Math.abs(cx) < 0.085 + Math.abs(cy) * 0.32 && Math.abs(cy) < 0.24;
          const armH = Math.abs(cy) < 0.065 + Math.abs(cx) * 0.22 && Math.abs(cx) < 0.32;
          const boss = Math.hypot(aspectX, cy) < 0.055;
          isCharge = (armV || armH) && !boss;
          isDarkAccent = boss;
          break;
        }
        case 'side0_bars_lozenge': {
          // Twin horizontal fess bars + bold central diamond lozenge
          const barTop = Math.abs(v - 0.78) < 0.042 && u > 0.12 && u < 0.88;
          const barBot = Math.abs(v - 0.32) < 0.042 && u > 0.12 && u < 0.88;
          const lozenge = Math.abs(aspectX) / 0.19 + Math.abs(cy) / 0.17 < 1.0;
          const innerHole = Math.abs(aspectX) / 0.07 + Math.abs(cy) / 0.065 < 1.0;
          isCharge = (barTop || barBot || lozenge) && !innerHole;
          isDarkAccent = innerHole;
          break;
        }
        case 'side1_saltire': {
          // Full-field diagonal X-cross (saltire) with dark outline fillet
          const d1 = Math.abs(aspectX - cy * 0.92);
          const d2 = Math.abs(aspectX + cy * 0.92);
          const inBounds = Math.abs(cx) < 0.38 && Math.abs(cy) < 0.28;
          isCharge = inBounds && (d1 < 0.062 || d2 < 0.062);
          isDarkAccent = inBounds && !isCharge && (d1 < 0.082 || d2 < 0.082);
          break;
        }
        case 'side1_pale_annulet': {
          // Central vertical pale stripe + bold hollow ring (annulet)
          const r = Math.hypot(aspectX, cy);
          const inRing = r > 0.105 && r < 0.185;
          const inPale = Math.abs(cx) < 0.09 && v > 0.24 && v < 0.88 && r > 0.185;
          isCharge = inRing || inPale;
          isDarkAccent = r <= 0.105 && r > 0.075;
          break;
        }
        case 'side1_bend_lozenges': {
          // Bold diagonal bend sash + twin flanking heraldic lozenges
          const bendDist = Math.abs(aspectX + cy * 0.82);
          const inBend = bendDist < 0.068 && Math.abs(cx) < 0.39 && Math.abs(cy) < 0.29;
          const lozA = Math.abs(aspectX - 0.14) / 0.085 + Math.abs(cy - 0.15) / 0.08 < 1.0;
          const lozB = Math.abs(aspectX + 0.14) / 0.085 + Math.abs(cy + 0.15) / 0.08 < 1.0;
          isCharge = inBend || lozA || lozB;
          isDarkAccent = !isCharge && bendDist < 0.086 && Math.abs(cx) < 0.39 && Math.abs(cy) < 0.29;
          break;
        }
      }

      let r = pr;
      let g = pg;
      let b = pb;
      if (nearBorder) {
        r = sr;
        g = sg;
        b = sb;
      } else if (innerStitch || isDarkAccent) {
        r = dr;
        g = dg;
        b = db;
      } else if (isCharge) {
        r = sr;
        g = sg;
        b = sb;
      }

      const idx = (py * width + px) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r + weave)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g + weave)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b + weave)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Objective flag color/state descriptor for MissionView, visibly distinct from group standards. */
export interface ObjectiveFlagPalette {
  clothColor: number | THREE.Color;
  trimColor: number;
  streamerColor: number | THREE.Color;
}

export function resolveObjectiveFlagPalette(
  leader: number,
  armyColors: readonly THREE.Color[],
): ObjectiveFlagPalette {
  if (leader === 0 || leader === 1) {
    return {
      clothColor: armyColors[leader],
      trimColor: 0xf7e1a0,
      streamerColor: 0xfff3cf,
    };
  }
  // Unclaimed neutral state: warm antique gold cloth with dark bronze trim & pale pennant tail
  return {
    clothColor: 0xffcf68,
    trimColor: 0x4b3f2b,
    streamerColor: 0xfff0c2,
  };
}
