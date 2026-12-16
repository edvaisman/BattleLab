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
 * Reusable opt-in place landmark group for glassworks (Issue #50).
 * Never adds false collision solids or independent terrain physics; disposes cleanly.
 */
export class GlassworksLandmark {
  readonly group = new THREE.Group();
  readonly stats: PlaceIdentityStats;

  constructor(originX = 0, originY = 0, originZ = 0) {
    this.group.name = 'GlassworksLandmark';
    this.group.position.set(originX, originY, originZ);
    const meshes: THREE.Mesh[] = [
      box(0.98, 0.52, 0.98, 0, 0.26, 0, 0x7c2d12), // brick workshop hall strictly inside unit footprint
      box(0.42, 0.22, 0.96, -0.24, 0.63, 0, 0x475569), // sawtooth bay 1
      box(0.42, 0.22, 0.96, 0.24, 0.63, 0, 0x475569), // sawtooth bay 2
      box(0.16, 0.95, 0.16, 0.34, 0.48, -0.34, 0x9a3412), // brick furnace chimney inside footprint
    ];
    let tris = 0;
    for (const m of meshes) {
      this.group.add(m);
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    }
    this.stats = {
      id: 'glassworks',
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
