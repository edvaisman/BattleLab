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

export const brassIndigoLod0: readonly PaintedPart[] = [
  [0.4, 0.72, 0.26, 0, 0.94, 0, 0x1e3a8a], // indigo two-tone parade coat
  [0.42, 0.16, 0.28, 0, 1.06, 0, 0xeab308], // brass braided chest trim
  [0.24, 0.42, 0.24, 0, 1.66, 0, 0x0f172a], // high ceremonial shako silhouette
  [0.08, 0.18, 0.08, 0, 1.94, 0.08, 0xfef08a], // shako pompon
];

export function buildBrassIndigoLod0(): THREE.BufferGeometry {
  return paintedGeometry(brassIndigoLod0);
}

export const brassIndigoLod2Fallback: readonly PaintedPart[] = [
  [0.42, 1.15, 0.28, 0, 0.92, 0, 0x1e3a8a],
  [0.24, 0.42, 0.24, 0, 1.66, 0, 0x0f172a],
];

export function buildBrassIndigoLod2Fallback(): THREE.BufferGeometry {
  return paintedGeometry(brassIndigoLod2Fallback);
}

export function inspectBrassIndigoKit(): WearableKitMetrics {
  const g0 = buildBrassIndigoLod0();
  const g2 = buildBrassIndigoLod2Fallback();
  const lod0Triangles = Math.round(g0.attributes.position.count / 3);
  const lod2Triangles = Math.round(g2.attributes.position.count / 3);
  g0.dispose();
  g2.dispose();
  return {
    id: 'brass-indigo',
    license: 'MIT',
    externalAssetBytes: 0,
    lod0Triangles,
    lod2Triangles,
    optIn: true,
  };
}
