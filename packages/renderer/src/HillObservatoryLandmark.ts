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
 * Reusable opt-in place landmark group for hill-observatory (Issue #50).
 * Never adds false collision solids or independent terrain physics; disposes cleanly.
 */
export class HillObservatoryLandmark {
  readonly group = new THREE.Group();
  readonly stats: PlaceIdentityStats;

  constructor(originX = 0, originY = 0, originZ = 0) {
    this.group.name = 'HillObservatoryLandmark';
    this.group.position.set(originX, originY, originZ);
    const meshes: THREE.Mesh[] = [
      box(14, 10, 14, 0, 5, 0, 0xd6d3d1), // distant observatory stone drum
      box(11, 7, 11, 0, 13.5, 0, 0x94a3b8), // faceted dome crown
      box(0.8, 6, 0.8, 10, 3, 4, 0x475569), // wind vane mast
      box(3.5, 0.7, 0.5, 10, 5.5, 4, 0xf59e0b), // wind vane arrow
      box(2.4, 3.2, 2.4, -14, 1.6, 8, 0x78716c), // survey stone 1
    ];
    let tris = 0;
    for (const m of meshes) {
      this.group.add(m);
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    }
    this.stats = {
      id: 'hill-observatory',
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
