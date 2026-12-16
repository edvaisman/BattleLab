import type * as THREE from 'three';
import { paintedGeometry, type PaintedPart } from './PaintedParts.js';

export interface WearableKitMetrics {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly lod0Triangles: number;
  readonly lod2Triangles: number;
  readonly optIn: true;
}

export const purpleGateGuardLod0: readonly PaintedPart[] = [
  [0.42, 0.78, 0.28, 0, 0.9, 0, 0x581c87], // layered purple court tunic
  [0.44, 0.14, 0.3, 0, 0.56, 0, 0xfbbf24], // patterned gold hem band
  [0.5, 0.62, 0.14, 0, 1.02, -0.18, 0x7e22ce], // court cloak clear of stride
  [0.28, 0.28, 0.28, 0, 1.54, 0, 0x3b0764], // distinctive court cap
];

export function buildPurpleGateGuardLod0(): THREE.BufferGeometry {
  return paintedGeometry(purpleGateGuardLod0);
}

export const purpleGateGuardLod2Fallback: readonly PaintedPart[] = [
  [0.44, 1.25, 0.32, 0, 0.9, 0, 0x581c87],
  [0.28, 0.28, 0.28, 0, 1.62, 0, 0xfbbf24],
];

export function buildPurpleGateGuardLod2Fallback(): THREE.BufferGeometry {
  return paintedGeometry(purpleGateGuardLod2Fallback);
}

export function inspectPurpleGateGuardKit(): WearableKitMetrics {
  const g0 = buildPurpleGateGuardLod0();
  const g2 = buildPurpleGateGuardLod2Fallback();
  const lod0Triangles = Math.round(g0.attributes.position.count / 3);
  const lod2Triangles = Math.round(g2.attributes.position.count / 3);
  g0.dispose();
  g2.dispose();
  return {
    id: 'purple-gate',
    license: 'MIT',
    externalAssetBytes: 0,
    lod0Triangles,
    lod2Triangles,
    optIn: true,
  };
}
