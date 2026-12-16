import * as THREE from 'three';
import { packLoader } from './PackLoader.js';
import type { BattlefieldTerrain } from '@battlelab/terrain';
import { assembleFortress, type FortressTier } from '../../../tools/asset-import/fortress-v3/assemble.js';
import { GatehouseArt } from './GatehouseArt.js';

/** Load only for a V3 enclosure. Until every required node is usable the
 * original batched perimeter remains visible and responds to snapshot seeks. */
export class FortressView {
  readonly group = new THREE.Group();
  readonly addons = new GatehouseArt();
  private kit?: THREE.Group;
  private batches: THREE.InstancedMesh[] = [];
  private disposed = false;
  private state = '';
  private tier: FortressTier = 'LOD1';
  private latest: BattlefieldTerrain;
  private height = 75;
  constructor(
    terrain: BattlefieldTerrain,
    private accent: string,
    private fallback: THREE.Object3D[],
  ) {
    this.latest = terrain;
    this.group.name = 'Fortress modules';
    this.group.add(this.addons.group);
    this.addons.update(terrain, this.accent);
    const source = new URL('packs/fortress-v3/fortress_kit.glb', document.baseURI);
    void packLoader()
      .loadAsync(source.href)
      .then(({ scene }) => {
        this.kit = scene;
        if (this.disposed) {
          this.release();
          return;
        }
        const tint = new THREE.Color(this.accent);
        scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const mat = o.material as THREE.MeshStandardMaterial;
          mat.customProgramCacheKey = () => 'fortress-accent-v1';
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.tint = { value: tint };
            shader.fragmentShader =
              'uniform vec3 tint;\n' +
              shader.fragmentShader.replace(
                '#include <map_fragment>',
                'vec4 tile=texture2D(map,vMapUv); diffuseColor.rgb*=tile.rgb*mix(tint,vec3(1.),tile.a);',
              );
          };
        });
        this.update(this.latest, this.height);
      })
      .catch((e) => {
        if (!this.disposed) console.warn('Keeping procedural perimeter', e);
      });
  }
  get ready() {
    return this.batches.length > 0;
  }
  update(t: BattlefieldTerrain, height: number) {
    this.latest = t;
    this.height = height;
    if (this.disposed) return;
    this.addons.update(t, this.accent);
    const kit = this.kit;
    if (!kit) return;
    const tier =
      height < (this.tier === 'LOD0' ? 60 : 48)
        ? 'LOD0'
        : height > (this.tier === 'LOD2' ? 142 : 174)
          ? 'LOD2'
          : 'LOD1';
    const key =
      tier + t.fortifications.map((b) => (b.breached ? 'b' : b.hp < b.maxHp * 0.72 ? 'd' : 'i')).join('');
    if (this.state === key) return;
    this.state = key;
    this.tier = tier;
    const plan = assembleFortress(t.fortifications, tier);
    const batches = new Map<string, THREE.InstancedMesh>();
    const matrix = new THREE.Object3D();
    for (const cell of plan.instances) {
      let batch = batches.get(cell.moduleId);
      if (!batch) {
        const mesh = kit.getObjectByName(cell.nodeName) as THREE.Mesh;
        if (!mesh?.geometry || !mesh.material) {
          for (const b of batches.values()) b.dispose();
          this.clear();
          this.fallback.forEach((node) => (node.visible = true));
          console.warn('Missing fortress node', cell.nodeName);
          return;
        }
        batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, plan.countsByModule[cell.moduleId]);
        batch.count = 0;
        batch.name = cell.moduleId;
        batch.castShadow = batch.receiveShadow = true;
        batches.set(cell.moduleId, batch);
      }
      matrix.position.fromArray(cell.position);
      matrix.rotation.y = cell.rotationY;
      matrix.scale.fromArray(cell.scale);
      matrix.updateMatrix();
      batch.setMatrixAt(batch.count++, matrix.matrix);
    }
    this.clear();
    for (const batch of batches.values()) {
      batch.computeBoundingSphere();
      this.group.add(batch);
      this.batches.push(batch);
    }
    for (const obj of this.fallback) obj.visible = !this.ready;
  }
  private clear() {
    for (const o of this.batches) {
      o.removeFromParent();
      o.dispose();
    }
    this.batches = [];
  }
  releaseDeviceResources() {
    const resources = new Set<{ dispose(): void }>();
    this.kit?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        resources.add(o.geometry);
        resources.add(o.material);
        if (o.material.map) resources.add(o.material.map);
      }
    });
    for (const r of resources) r.dispose();
  }
  private release() {
    this.clear();
    this.addons.dispose();
    this.releaseDeviceResources();
    this.kit = undefined;
  }
  dispose() {
    this.disposed = true;
    this.release();
  }
}
