import * as THREE from 'three';
import type { BattlefieldTerrain, Block } from '@battlelab/terrain';
import { buildAndeanRunnerLandmarkGeometry } from './AndeanRunnerKit.js';
import { buildHeianFestivalLandmarkGeometry } from './HeianFestivalKit.js';
import { buildLateRomanCourierLandmarkGeometry } from './LateRomanCourierKit.js';
import { GlassworksLandmark } from './GlassworksLandmark.js';
import { HillObservatoryLandmark } from './HillObservatoryLandmark.js';
import { OchreStationLandmark } from './OchreStationLandmark.js';
import { WhiteCliffsLandmark } from './WhiteCliffsLandmark.js';

interface Landmark {
  group: THREE.Group;
  dispose(): void;
}

function painted(name: string, geometry: THREE.BufferGeometry): Landmark {
  const group = new THREE.Group();
  group.name = name;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 });
  group.add(new THREE.Mesh(geometry, material));
  return {
    group,
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
      group.clear();
    },
  };
}

/** District facades replace an existing solid. Scenery has to fit entirely
 * beyond the edge of play, including after a user changes the map size. */
export function sceneLandmark(
  id: string,
  terrain: BattlefieldTerrain,
): { art: Landmark; replaced?: Block } | undefined {
  let art: Landmark;
  let scale = 1;
  let district = false;
  switch (id) {
    case 'neon_c1_glassworks':
      art = new GlassworksLandmark();
      district = true;
      break;
    case 'neon_c4_ochre_station':
      art = new OchreStationLandmark();
      district = true;
      break;
    case 'neon_heian_festival_village':
      art = painted('Festival stall', buildHeianFestivalLandmarkGeometry());
      district = true;
      break;
    case 'neon_c2_white_cliffs':
      art = new WhiteCliffsLandmark();
      break;
    case 'neon_c3_hill_observatory':
      art = new HillObservatoryLandmark();
      break;
    case 'neon_late_roman_couriers_junction':
      art = painted('Relay house', buildLateRomanCourierLandmarkGeometry());
      scale = 12;
      break;
    case 'neon_andean_runners_ridge':
      art = painted('Woven banner', buildAndeanRunnerLandmarkGeometry());
      scale = 6;
      break;
    default:
      return;
  }
  if (district) {
    if (!terrain.blocks.length) {
      art.dispose();
      return;
    }
    const center = (b: Block) => b.x * b.x + b.z * b.z;
    const b = terrain.blocks.reduce((nearest, p) => (center(p) < center(nearest) ? p : nearest));
    const box = new THREE.Box3().setFromObject(art.group);
    art.group.scale.set(b.halfX * 2, b.height / box.max.y, b.halfZ * 2);
    art.group.position.set(b.x, terrain.getHeight(b.x, b.z), b.z);
    return { art, replaced: b };
  }
  art.group.scale.setScalar(scale);
  const box = new THREE.Box3().setFromObject(art.group);
  const x = -terrain.halfW * 0.15;
  art.group.position.set(x, terrain.getHeight(x, -terrain.halfD), -terrain.halfD - box.max.z - 2);
  return { art };
}
