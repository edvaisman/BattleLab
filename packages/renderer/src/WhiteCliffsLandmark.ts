import * as THREE from 'three';

export interface PlaceIdentityStats {
  readonly id: string;
  readonly license: 'MIT';
  readonly externalAssetBytes: 0;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly placementScope: 'outside_playable_boundary';
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number): THREE.Mesh {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82, metalness: 0.08 });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  return mesh;
}

/**
 * Reusable opt-in place landmark group for white-cliffs (Issue #50).
 * Never adds false collision solids or independent terrain physics; disposes cleanly.
 */
export class WhiteCliffsLandmark {
  readonly group = new THREE.Group();
  readonly stats: PlaceIdentityStats;

  constructor(originX = 0, originY = 0, originZ = 0) {
    this.group.name = 'WhiteCliffsLandmark';
    this.group.position.set(originX, originY, originZ);
    const meshes: THREE.Mesh[] = [
      box(90, 26, 28, 0, 13, 0, 0xe2e8f0), // chalk coastal headland beyond playable edge
      box(48, 18, 22, -52, 9, 4, 0xf1f5f9), // western chalk bluff
      box(6, 16, 6, 0, 34, 0, 0xdc2626), // striped daymark base (red)
      box(5.5, 6, 5.5, 0, 36, 0, 0xffffff), // striped daymark mid band (white)
    ];
    let tris = 0;
    for (const m of meshes) {
      this.group.add(m);
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    }
    this.stats = {
      id: 'white-cliffs',
      license: 'MIT',
      externalAssetBytes: 0,
      drawCalls: meshes.length,
      triangles: Math.round(tris),
      placementScope: 'outside_playable_boundary',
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
