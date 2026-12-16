import type * as THREE from 'three';
import { paintedGeometry, type PaintedPart } from './PaintedParts.js';

export interface ProceduralKitSpec {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

export const andeanRunnerCharacterGeometry: readonly PaintedPart[] = [
  [0.36, 0.72, 0.24, 0, 0.96, 0, 0xb83a2d], // woven unku tunic
  [0.4, 0.22, 0.28, 0, 1.05, 0, 0xe8c468], // geometric woven belt band
  [0.24, 0.28, 0.24, 0, 1.52, 0, 0x3b2f2a], // head & woven headband
  [0.28, 0.34, 0.16, 0, 1.12, -0.18, 0x4f7a65], // woven courier satchel
];

export function buildAndeanRunnerCharacterGeometry(): THREE.BufferGeometry {
  return paintedGeometry(andeanRunnerCharacterGeometry);
}

const andeanRunnerLandmarkGeometry: readonly PaintedPart[] = [
  [0.08, 2.2, 0.08, 0, 1.1, 0, 0x6e5136], // standard pole
  [0.75, 0.55, 0.04, 0.4, 1.85, 0, 0xd97706], // geometric woven cloth banner (non-ceremonial)
  [0.75, 0.16, 0.05, 0.4, 1.85, 0, 0x1d4ed8], // contrasting stripe
];

export function buildAndeanRunnerLandmarkGeometry(): THREE.BufferGeometry {
  return paintedGeometry(andeanRunnerLandmarkGeometry);
}

export function inspectAndeanRunnerKit(): ProceduralKitSpec {
  const charGeo = buildAndeanRunnerCharacterGeometry();
  const lmGeo = buildAndeanRunnerLandmarkGeometry();
  const vertexCount = charGeo.attributes.position.count + lmGeo.attributes.position.count;
  const triangleCount = Math.round(vertexCount / 3);
  charGeo.dispose();
  lmGeo.dispose();
  return {
    id: 'andeanrunner',
    license: 'MIT',
    externalAssetBytes: 0,
    vertexCount,
    triangleCount,
  };
}
