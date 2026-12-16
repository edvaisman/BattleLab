import type * as THREE from 'three';
import { paintedGeometry, type PaintedPart } from './PaintedParts.js';

export interface ProceduralKitSpec {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

export const heianFestivalCharacterGeometry: readonly PaintedPart[] = [
  [0.42, 0.74, 0.28, 0, 0.94, 0, 0x3b5998], // layered kariginu travel robe
  [0.48, 0.26, 0.3, 0, 1.06, 0, 0x9a3412], // wide sleeve overhang
  [0.24, 0.34, 0.24, 0, 1.56, 0, 0x1e293b], // tall eboshi cap silhouette
];

export function buildHeianFestivalCharacterGeometry(): THREE.BufferGeometry {
  return paintedGeometry(heianFestivalCharacterGeometry);
}

const heianFestivalLandmarkGeometry: readonly PaintedPart[] = [
  [0.98, 0.56, 0.98, 0, 0.28, 0, 0xd6c7b2], // timber stall frame inside unit footprint
  [0.98, 0.2, 0.98, 0, 0.66, 0, 0x991b1b], // dyed cloth canopy roof
  [0.98, 0.14, 0.98, 0, 0.86, 0, 0xf5f0e6], // ridge banner valence
];

export function buildHeianFestivalLandmarkGeometry(): THREE.BufferGeometry {
  return paintedGeometry(heianFestivalLandmarkGeometry);
}

export function inspectHeianFestivalKit(): ProceduralKitSpec {
  const charGeo = buildHeianFestivalCharacterGeometry();
  const lmGeo = buildHeianFestivalLandmarkGeometry();
  const vertexCount = charGeo.attributes.position.count + lmGeo.attributes.position.count;
  const triangleCount = Math.round(vertexCount / 3);
  charGeo.dispose();
  lmGeo.dispose();
  return {
    id: 'heianfestival',
    license: 'MIT',
    externalAssetBytes: 0,
    vertexCount,
    triangleCount,
  };
}
