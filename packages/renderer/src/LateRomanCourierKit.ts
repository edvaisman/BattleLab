import type * as THREE from 'three';
import { paintedGeometry, type PaintedPart } from './PaintedParts.js';

export interface ProceduralKitSpec {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

export const lateRomanCourierCharacterGeometry: readonly PaintedPart[] = [
  [0.55, 0.72, 1.45, 0, 1.02, 0, 0x7c5434], // cursus publicus mount torso
  [0.24, 0.48, 0.36, 0, 1.48, 0.62, 0x6e472b], // mount neck & head
  [0.46, 0.68, 0.34, 0, 1.64, -0.05, 0xc8b89a], // late-antique belted tunic
  [0.52, 0.42, 0.42, 0, 1.72, -0.18, 0x8b2e2e], // riding chlamys cloak
  [0.26, 0.24, 0.26, 0, 2.12, -0.05, 0x9a8c76], // Pannonian pillbox cap
];

export function buildLateRomanCourierCharacterGeometry(): THREE.BufferGeometry {
  return paintedGeometry(lateRomanCourierCharacterGeometry);
}

const lateRomanCourierLandmarkGeometry: readonly PaintedPart[] = [
  [0.98, 0.62, 0.98, 0, 0.31, 0, 0xd4c3a3], // mansio relay-house plaster base
  [1.0, 0.26, 1.0, 0, 0.75, 0, 0xa84c32], // low Roman pantile roof
  [0.22, 0.24, 0.22, 0, 0.96, 0, 0xe2d5be], // dispatch lantern
];

export function buildLateRomanCourierLandmarkGeometry(): THREE.BufferGeometry {
  return paintedGeometry(lateRomanCourierLandmarkGeometry);
}

export function inspectLateRomanCourierKit(): ProceduralKitSpec {
  const charGeo = buildLateRomanCourierCharacterGeometry();
  const lmGeo = buildLateRomanCourierLandmarkGeometry();
  const vertexCount = charGeo.attributes.position.count + lmGeo.attributes.position.count;
  const triangleCount = Math.round(vertexCount / 3);
  charGeo.dispose();
  lmGeo.dispose();
  return {
    id: 'lateromancourier',
    license: 'MIT',
    externalAssetBytes: 0,
    vertexCount,
    triangleCount,
  };
}
