import * as THREE from 'three';

export interface PlaceIdentityStats {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly placementScope: 'unit_district_block';
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number): THREE.Mesh {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82, metalness: 0.08 });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  return mesh;
}

/**
 * Reusable opt-in place landmark group for ochre-station (Issue #50).
 * Never adds false collision solids or independent terrain physics; disposes cleanly.
 */
export class OchreStationLandmark {
  readonly group = new THREE.Group();
  readonly stats: PlaceIdentityStats;

  constructor(originX = 0, originY = 0, originZ = 0) {
    this.group.name = 'OchreStationLandmark';
    this.group.position.set(originX, originY, originZ);
    const meshes: THREE.Mesh[] = [
      box(0.98, 0.56, 0.98, 0, 0.28, 0, 0xc26d3a), // terracotta depot walls strictly inside unit footprint
      box(0.98, 0.16, 0.98, 0, 0.64, 0, 0x9a3412), // sun-shaded station roof
      box(0.28, 0.28, 0.22, 0, 0.84, 0.24, 0xfef3c7), // distinctive roof clock gable
      box(0.16, 0.16, 0.04, 0, 0.84, 0.36, 0x1e293b), // clock face
    ];
    let tris = 0;
    for (const m of meshes) {
      this.group.add(m);
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    }
    this.stats = {
      id: 'ochre-station',
      license: 'MIT',
      externalAssetBytes: 0,
      drawCalls: meshes.length,
      triangles: Math.round(tris),
      placementScope: 'unit_district_block',
    };
  }

  getLocalBounds(): THREE.Box3 {
    this.group.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(this.group);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const c of [...this.group.children]) {
      const m = c as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.group.clear();
  }
}
