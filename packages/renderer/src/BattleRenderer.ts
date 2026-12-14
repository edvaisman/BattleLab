import * as THREE from 'three';
import {
  UNIT_CATALOG,
  UNIT_TYPE_IDS,
  type ScenarioV1,
  type UnitTypeId,
} from '@battlelab/scenario-schema';
import {
  unpackArmyId,
  unpackUnitNumericId,
  unpackVariant,
  type BattleSimulation,
} from '@battlelab/simulation-core';
import { CameraController, type CameraMode } from './CameraController.js';
import { EffectsAndBanners } from './EffectsAndBanners.js';
import { buildUnitGeometry, createAnimatedSoldierMaterial } from './ProceduralUnitGeometry.js';
import { buildTerrainScene, type TerrainSceneHandle } from './TerrainSceneBuilder.js';

interface UnitBatch {
  unitType: UnitTypeId;
  numericId: number;
  mesh: THREE.InstancedMesh;
  agentIndices: Int32Array;
  animAttr: THREE.InstancedBufferAttribute;
  tintAttr: THREE.InstancedBufferAttribute;
  animData: Float32Array;
  tintData: Float32Array;
}

export interface RenderPickResult {
  kind: 'none' | 'gizmo_move' | 'gizmo_rotate' | 'terrain';
  formationIndex: number;
  worldX: number;
  worldZ: number;
}

export class BattleRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly cameraController: CameraController;
  readonly effects: EffectsAndBanners;

  private readonly sunLight: THREE.DirectionalLight;
  private terrainHandle: TerrainSceneHandle | null = null;
  private readonly unitGeometries = new Map<UnitTypeId, THREE.BufferGeometry>();
  private readonly footMaterial: THREE.MeshStandardMaterial;
  private readonly mountedMaterial: THREE.MeshStandardMaterial;
  private batches: UnitBatch[] = [];
  private readonly armyGroup = new THREE.Group();

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  private readonly selectionRing: THREE.Mesh;
  private shadowsEnabled = true;
  private renderedCount = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#cfd8dc', 0.00115);

    this.camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || 1280) / Math.max(1, container.clientHeight || 720),
      0.4,
      2400,
    );
    this.cameraController = new CameraController(this.camera, this.renderer.domElement);

    // Warm golden-hour directional sunlight + cool sky hemisphere bounce
    const hemi = new THREE.HemisphereLight('#c4daf0', '#6d6245', 0.82);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 2.05);
    this.sunLight.position.set(160, 145, -190);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 650;
    const d = 190;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Pre-build reusable unit archetype geometries & GPU-animated shader materials
    this.footMaterial = createAnimatedSoldierMaterial(false);
    this.mountedMaterial = createAnimatedSoldierMaterial(true);
    for (const ut of UNIT_TYPE_IDS) {
      this.unitGeometries.set(ut, buildUnitGeometry(ut));
    }

    this.effects = new EffectsAndBanners();
    this.scene.add(this.armyGroup, this.effects.group);

    // Individual soldier selection highlight ring
    const ringGeo = new THREE.RingGeometry(0.85, 1.25, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#f5d27b',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.sunLight.castShadow = enabled;
    for (const b of this.batches) {
      b.mesh.castShadow = enabled && b.agentIndices.length <= 4500;
    }
  }

  setCameraMode(mode: CameraMode, sim: BattleSimulation): void {
    this.cameraController.setMode(mode, sim.terrain, sim);
  }

  loadSimulation(sim: BattleSimulation, scenario: ScenarioV1, resetCamera = true): void {
    // 1. Rebuild terrain scene
    if (this.terrainHandle) {
      this.scene.remove(this.terrainHandle.group);
      this.terrainHandle.dispose();
    }
    this.terrainHandle = buildTerrainScene(sim.terrain);
    this.scene.add(this.terrainHandle.group);

    // 2. Rebuild unit-archetype InstancedMesh batches (<= 7 draw calls total even for 10,000 soldiers!)
    for (const b of this.batches) {
      this.armyGroup.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.batches = [];

    const buckets: number[][] = UNIT_TYPE_IDS.map(() => []);
    for (let i = 0; i < sim.agentCount; i++) {
      const unitNum = unpackUnitNumericId(sim.identityPacked[i]);
      if (unitNum >= 0 && unitNum < buckets.length) {
        buckets[unitNum].push(i);
      }
    }

    const armyCols = [
      new THREE.Color(scenario.armies[0].primaryColor),
      new THREE.Color(scenario.armies[1].primaryColor),
    ];

    // Auto-disable dynamic soldier shadow casting above 5,000 agents for crisp 60 FPS
    const allowSoldierShadows = this.shadowsEnabled && sim.agentCount <= 5000;

    for (let uNum = 0; uNum < UNIT_TYPE_IDS.length; uNum++) {
      const indices = buckets[uNum];
      if (indices.length === 0) continue;
      const unitType = UNIT_TYPE_IDS[uNum];
      const def = UNIT_CATALOG[unitType];
      const baseGeo = this.unitGeometries.get(unitType)!;
      const geo = baseGeo.clone();

      const animData = new Float32Array(indices.length * 4);
      const tintData = new Float32Array(indices.length * 4);
      const animAttr = new THREE.InstancedBufferAttribute(animData, 4);
      animAttr.setUsage(THREE.DynamicDrawUsage);
      const tintAttr = new THREE.InstancedBufferAttribute(tintData, 4);

      for (let k = 0; k < indices.length; k++) {
        const agentIdx = indices[k];
        const packed = sim.identityPacked[agentIdx];
        const armyId = unpackArmyId(packed);
        const variant = unpackVariant(packed);
        const col = armyCols[armyId];
        // Subtle per-soldier tunic/armor variation (0.86 .. 1.14) so armies look organic, not cloned
        const shade = 0.86 + ((variant & 15) / 15) * 0.28;
        const k4 = k * 4;
        tintData[k4] = col.r;
        tintData[k4 + 1] = col.g;
        tintData[k4 + 2] = col.b;
        tintData[k4 + 3] = shade;
      }

      geo.setAttribute('aAnim', animAttr);
      geo.setAttribute('aTeamTint', tintAttr);

      const mat = def.visual.isMounted ? this.mountedMaterial : this.footMaterial;
      const mesh = new THREE.InstancedMesh(geo, mat, indices.length);
      mesh.frustumCulled = false;
      mesh.castShadow = allowSoldierShadows;
      mesh.receiveShadow = true;

      this.armyGroup.add(mesh);
      this.batches.push({
        unitType,
        numericId: uNum,
        mesh,
        agentIndices: Int32Array.from(indices),
        animAttr,
        tintAttr,
        animData,
        tintData,
      });
    }

    // 3. Rebuild banners, gizmos & particles
    this.effects.rebuildForScenario(sim, scenario);
    this.selectionRing.visible = false;

    if (resetCamera) {
      this.cameraController.frameScenario(sim.terrain);
    }

    this.syncAgents(sim, 1.0);
  }

  syncAgents(sim: BattleSimulation, alpha: number, inspectedAgentId = -1): void {
    const kinA = sim.kinematicsA;
    const kinB = sim.kinematicsB;
    const prev = sim.prevPose;
    const animLive = sim.animLive;

    let totalRendered = 0;

    for (let bIdx = 0; bIdx < this.batches.length; bIdx++) {
      const batch = this.batches[bIdx];
      const agents = batch.agentIndices;
      const count = agents.length;
      const animData = batch.animData;
      const mesh = batch.mesh;

      for (let k = 0; k < count; k++) {
        const i = agents[k];
        const i4 = i * 4;
        const x = prev[i4] + (kinA[i4] - prev[i4]) * alpha;
        const z = prev[i4 + 1] + (kinA[i4 + 1] - prev[i4 + 1]) * alpha;
        const y = kinB[i4];

        // Shortest-arc yaw interpolation
        const prevYaw = prev[i4 + 2];
        let dyaw = kinB[i4 + 1] - prevYaw;
        if (dyaw > Math.PI) dyaw -= Math.PI * 2;
        else if (dyaw < -Math.PI) dyaw += Math.PI * 2;
        const yaw = prevYaw + dyaw * alpha;

        this.tmpPos.set(x, y, z);
        this.tmpQuat.setFromAxisAngle(this.yAxis, yaw);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        mesh.setMatrixAt(k, this.tmpMat);

        const k4 = k * 4;
        animData[k4] = animLive[i4];
        animData[k4 + 1] = animLive[i4 + 1];
        animData[k4 + 2] = animLive[i4 + 2];
        animData[k4 + 3] = animLive[i4 + 3];
      }

      mesh.instanceMatrix.needsUpdate = true;
      batch.animAttr.needsUpdate = true;
      totalRendered += count;
    }

    this.renderedCount = totalRendered;

    // Highlight inspected individual soldier if selected
    if (inspectedAgentId >= 0 && inspectedAgentId < sim.agentCount) {
      const i4 = inspectedAgentId * 4;
      this.selectionRing.visible = true;
      this.selectionRing.position.set(kinA[i4], kinB[i4] + 0.25, kinA[i4 + 1]);
    } else {
      this.selectionRing.visible = false;
    }
  }

  renderFrame(
    dt: number,
    timeSec: number,
    sim: BattleSimulation,
    alpha: number,
    selectedFormationIndex: number,
    inspectedAgentId: number,
  ): void {
    this.cameraController.update(dt, sim.terrain, sim);
    this.syncAgents(sim, alpha, inspectedAgentId);
    this.terrainHandle?.update(timeSec, sim.terrain);
    this.effects.update(dt, timeSec, sim, alpha, selectedFormationIndex);
    this.renderer.render(this.scene, this.camera);
  }

  pickScene(clientX: number, clientY: number, checkGizmos: boolean): RenderPickResult {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    if (checkGizmos && this.effects.gizmoGroup.visible) {
      const rotHandles = this.effects.gizmos.filter((g) => g.rotHandle.visible).map((g) => g.rotHandle);
      if (rotHandles.length > 0) {
        const hits = this.raycaster.intersectObjects(rotHandles, false);
        if (hits.length > 0) {
          const hit = hits[0];
          return {
            kind: 'gizmo_rotate',
            formationIndex: hit.object.userData.formationIndex as number,
            worldX: hit.point.x,
            worldZ: hit.point.z,
          };
        }
      }

      const footprints = this.effects.gizmos.map((g) => g.footprint);
      const fHits = this.raycaster.intersectObjects(footprints, false);
      if (fHits.length > 0) {
        const hit = fHits[0];
        return {
          kind: 'gizmo_move',
          formationIndex: hit.object.userData.formationIndex as number,
          worldX: hit.point.x,
          worldZ: hit.point.z,
        };
      }
    }

    if (this.terrainHandle) {
      const terrObj = this.terrainHandle.group.getObjectByName('battlefield-terrain');
      if (terrObj) {
        const hits = this.raycaster.intersectObject(terrObj, false);
        if (hits.length > 0) {
          return {
            kind: 'terrain',
            formationIndex: -1,
            worldX: hits[0].point.x,
            worldZ: hits[0].point.z,
          };
        }
      }
    }

    return { kind: 'none', formationIndex: -1, worldX: 0, worldZ: 0 };
  }

  raycastTerrainOnly(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    if (!this.terrainHandle) return null;
    const terrObj = this.terrainHandle.group.getObjectByName('battlefield-terrain');
    if (!terrObj) return null;
    const hits = this.raycaster.intersectObject(terrObj, false);
    if (hits.length === 0) return null;
    return { x: hits[0].point.x, z: hits[0].point.z };
  }

  getRenderStats(): { renderedAgents: number; drawCalls: number; triangles: number } {
    return {
      renderedAgents: this.renderedCount,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  dispose(): void {
    this.cameraController.dispose();
    this.terrainHandle?.dispose();
    this.effects.dispose();
    for (const b of this.batches) b.mesh.geometry.dispose();
    for (const g of this.unitGeometries.values()) g.dispose();
    this.footMaterial.dispose();
    this.mountedMaterial.dispose();
    this.renderer.dispose();
  }
}
