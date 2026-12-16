import * as THREE from 'three';
import type { Model } from './HistoricalModels.js';
import { bakeFootParts, type PartSpec } from './MarinePlatoonKit.js';
import { bakeRiderParts, type MountedPart } from './MongolRidersKit.js';
import type { PaintedPart } from './PaintedParts.js';
import { andeanRunnerCharacterGeometry } from './AndeanRunnerKit.js';
import { heianFestivalCharacterGeometry } from './HeianFestivalKit.js';
import { lateRomanCourierCharacterGeometry } from './LateRomanCourierKit.js';
import { purpleGateGuardLod0, purpleGateGuardLod2Fallback } from './PurpleGateGuardKit.js';
import { sahelCaravanLod0, sahelCaravanLod2Fallback } from './SahelCaravanKit.js';
import { roadPortersLod0, roadPortersLod2Fallback } from './RoadPortersKit.js';
import { brassIndigoLod0, brassIndigoLod2Fallback } from './BrassIndigoKit.js';

type Outfit = {
  label: string;
  game: string;
  riding: boolean;
  parts: readonly PaintedPart[];
  far?: readonly PaintedPart[];
  skin: number;
};

// Art belongs to the presentation layer. Never infer a role, stats or mount
// from a costume. A dismounted member goes back to the ordinary foot rig.
export const outfits = {
  wear_andean: {
    label: 'Andean runners',
    game: 'neon_andean_runners_ridge',
    riding: false,
    parts: andeanRunnerCharacterGeometry,
    skin: 0xb57851,
  },
  wear_heian: {
    label: 'Heian festival',
    game: 'neon_heian_festival_village',
    riding: false,
    parts: heianFestivalCharacterGeometry,
    skin: 0xdb9f73,
  },
  wear_roman: {
    label: 'Late Roman couriers',
    game: 'neon_late_roman_couriers_junction',
    riding: true,
    parts: lateRomanCourierCharacterGeometry,
    skin: 0xc78960,
  },
  wear_purple: {
    label: 'Purple Gate guards',
    game: 'neon_b1_purple_gate',
    riding: false,
    parts: purpleGateGuardLod0,
    far: purpleGateGuardLod2Fallback,
    skin: 0xc88961,
  },
  wear_sahel: {
    label: 'Sahel caravan',
    game: 'neon_b2_sahel_caravan',
    riding: true,
    parts: sahelCaravanLod0,
    far: sahelCaravanLod2Fallback,
    skin: 0x894f36,
  },
  wear_porter: {
    label: 'Road porters',
    game: 'neon_b3_road_porters',
    riding: false,
    parts: roadPortersLod0,
    far: roadPortersLod2Fallback,
    skin: 0xd4986e,
  },
  wear_indigo: {
    label: 'Brass and indigo',
    game: 'neon_b4_brass_indigo',
    riding: false,
    parts: brassIndigoLod0,
    far: brassIndigoLod2Fallback,
    skin: 0x985637,
  },
} satisfies Record<string, Outfit>;

export type TravellingKit = keyof typeof outfits;
export function isTravellingKit(key: string): key is TravellingKit {
  return Object.hasOwn(outfits, key);
}
export const outfitKeys = Object.keys(outfits) as TravellingKit[];

// One texel per dye, plus a white, zero-alpha swatch for the crowd shader's
// team tint. All LODs share the atlas and the original 32/64-row pose layout.
const team = -1;
const boots = 0x32252b;
function swatches() {
  const pixels = new Uint8Array(16 * 4);
  const atlas = new THREE.DataTexture(pixels, 16, 1);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.needsUpdate = true;
  const colors: number[] = [];
  function make<B extends string>(bone: B, [w, h, d, x, y, z, hex]: PaintedPart, pitch = 0) {
    let i = colors.indexOf(hex);
    if (i === -1) {
      i = colors.length;
      if (i >= 16) throw new Error('Outfit exceeds its 16-color palette');
      colors.push(hex);
      pixels.set([hex >> 16, hex >> 8, hex, hex === team ? 0 : 255], i * 4);
    }
    const geo = new THREE.BoxGeometry(w, h, d).rotateX(pitch).translate(x, y, z);
    const u = (i + 0.5) / 16;
    const uvRect: PartSpec['uvRect'] = [u, 0.5, u, 0.5];
    return { geo, bone, uvRect };
  }
  return { atlas, make };
}

type Palette = ReturnType<typeof swatches>;
function walker(spec: Outfit, lod: number, { make, atlas }: Palette) {
  const far = lod === 2 && spec.far;
  const pieces = far || spec.parts;
  const parts: PartSpec[] = [];
  const coat = pieces[0];
  for (const [w, h, d, x, y, z, hex] of pieces) {
    // Split the inspection silhouette at the neck so the wearer has a face.
    if (y >= 1.4) {
      parts.push(make('head', [w, h, d, x, y + 0.115, z, hex]));
    } else if (!far && lod === 2 && y !== coat[4]) {
      continue;
    } else {
      const height = far ? 0.76 : h;
      parts.push(make(z < -0.1 ? 'pack' : 'torso', [w, height, d, x, far ? 1.02 : y + 0.085, z, hex]));
    }
  }
  parts.push(make('head', [0.235, 0.28, 0.235, 0, 1.475, 0.025, spec.skin]));
  parts.push(make('torso', [coat[0] + 0.05, 0.135, coat[2] + 0.06, 0, 1.27, 0, team]));
  for (const sign of [-1, 1]) {
    const leg = sign < 0 ? 'leftLeg' : 'rightLeg';
    const arm = sign < 0 ? 'leftArm' : 'rightArm';
    const x = (coat[0] / 2 + 0.052) * sign;
    parts.push(make(leg, [0.145, 0.8, 0.17, sign * 0.1, 0.405, 0, boots]));
    parts.push(make(arm, [0.14, 0.46, 0.18, x, 1.135, 0, team]));
    if (lod < 2) {
      parts.push(make(arm, [0.125, 0.17, 0.135, x, 0.84, 0.018, spec.skin]));
      if (lod === 0) {
        parts.push(make(leg, [0.155, 0.15, 0.245, sign * 0.1, 0.08, 0.028, 0x4c3528]));
        parts.push(make(arm, [0.15, 0.19, 0.19, x, 1.1, 0, coat[6]]));
      }
    }
  }
  return bakeFootParts(parts, atlas);
}

function rider(spec: Outfit, lod: number, { make, atlas }: Palette) {
  const far = lod === 2 && spec.far;
  const pieces = far || spec.parts;
  const parts: MountedPart[] = [];
  const coat = spec.parts[1][2] > 1 ? spec.parts[2][6] : spec.parts[0][6];
  for (const [w, h, d, x, y, z, hex] of pieces) {
    if (d > 1) parts.push(make('horseBody', [w, h, d, x, y + 0.08, z, hex]));
    else if (z > 0.4) parts.push(make('horseHead', [w, h + 0.1, d, x, y + 0.045, z + 0.075, hex], 0.34));
    else if (y > 2) parts.push(make('riderHead', [w, h, d, x, y + 0.185, z, hex]));
    else parts.push(make('riderTorso', [w, far ? 0.68 : h, d, x, far ? 1.72 : y + 0.08, z, hex]));
  }
  if (far) parts.push(make('horseHead', [0.26, 0.61, 0.36, 0, 1.54, 0.7, coat], 0.34));
  parts.push(make('horseHead', [0.255, 0.285, 0.52, 0, 1.72, 1, coat], 0.28));
  parts.push(make('horseBody', [0.69, 0.28, 0.79, 0, 1.3, -0.06, team]));
  parts.push(make('riderHead', [0.24, 0.26, 0.235, 0, 2.135, -0.02, spec.skin]));
  for (const sign of [-1, 1]) {
    parts.push(make(sign < 0 ? 'flLeg' : 'frLeg', [0.15, 1, 0.18, sign * 0.19, 0.5, 0.52, coat]));
    parts.push(make(sign < 0 ? 'blLeg' : 'brLeg', [0.16, 1, 0.19, sign * 0.19, 0.5, -0.52, coat]));
    parts.push(make('riderArm', [0.14, 0.48, 0.15, sign * 0.285, 1.79, 0.11, team], -0.64));
    if (lod < 2) {
      parts.push(make('riderTorso', [0.14, 0.55, 0.18, sign * 0.337, 1.282, 0.1, boots], -0.22));
      if (lod === 0) parts.push(make('horseHead', [0.07, 0.17, 0.07, sign * 0.092, 1.91, 0.85, coat]));
    }
  }
  if (lod !== 2) parts.push(make('mane', [0.125, 0.67, 0.135, 0, 0.91, -0.8, boots], 0.26));
  // All swatches use positive UVs, so the mounted shader can reuse its atlas
  // as the second sampler (the original riders have a separate hair cutout).
  return bakeRiderParts(parts, atlas, atlas);
}

export function buildTravellingKit(key: TravellingKit): Model[] {
  const spec = outfits[key];
  const palette = swatches();
  return [0, 1, 2].map((lod) => (spec.riding ? rider : walker)(spec, lod, palette));
}
