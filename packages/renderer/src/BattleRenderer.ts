import * as THREE from 'three';
import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { LifecycleState, unpackLifecycle, type BattleSimulation } from '@battlelab/simulation-core';
import { Crowd, type AppearanceCast, type Quality } from './Crowd.js';
import type { DisplayMotion } from './DisplayMotion.js';
import { CameraController, type CameraMode } from './CameraController.js';
import { EffectsAndBanners } from './EffectsAndBanners.js';
import { MissionView } from './MissionView.js';
import { FlightView, type FlightViewStats } from './FlightView.js';
import { CoverTruthView } from './CoverTruthView.js';
import { SquadFollowView } from './SquadFollowView.js';
import { releaseDeviceResources } from './DeviceResources.js';
import { buildTerrainScene, type TerrainSceneHandle } from './TerrainSceneBuilder.js';

export function overviewContrast(mode: CameraMode, height: number) {
  return mode === 'topdown' ? THREE.MathUtils.smoothstep(height, 110, 330) : 0;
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
  readonly flightView: FlightView;
  readonly coverTruthView = new CoverTruthView();
  readonly squadFollowView = new SquadFollowView();

  private readonly fog = new THREE.FogExp2('#cfd8dc', 0.00115);
  private readonly sunLight: THREE.DirectionalLight;
  private terrainHandle: TerrainSceneHandle | null = null;
  private readonly crowd = new Crowd();
  private mission?: MissionView;
  private quality: Quality = 'balanced';
  private contextLost = false;
  private terrainKey = '';
  private lastCamera = new THREE.Matrix4();
  private lastRender = -Infinity;
  private lastTick = -1;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly selectionRing: THREE.Mesh;
  private shadowsEnabled = true;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.info.autoReset = false;
    this.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.contextLost = true;
      container.dataset.graphics = 'lost';
      releaseDeviceResources(this.scene);
      this.terrainHandle?.releaseDeviceResources();
      this.crowd.releaseDeviceResources();
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.crowd.restore();
      this.lastRender = -Infinity;
      this.sunLight.shadow.needsUpdate = true;
      container.dataset.graphics = 'restored';
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = this.fog;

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

    this.effects = new EffectsAndBanners();
    this.flightView = new FlightView();
    this.scene.add(this.crowd.group, this.crowd.squadMarkers.group, this.effects.group, this.flightView.group);
    this.scene.add(this.coverTruthView.group, this.squadFollowView.group);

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
    this.lastRender = -Infinity;
  }

  setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.lastRender = -Infinity;
    this.sunLight.castShadow = enabled;
    this.renderer.shadowMap.enabled = enabled;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    const limit = { mobile: 0.85, balanced: 1.25, cinematic: 2 }[quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, limit));
    this.setShadowsEnabled(quality === 'cinematic');
  }

  setCameraMode(mode: CameraMode, sim: BattleSimulation): void {
    this.cameraController.setMode(mode, sim.terrain, sim);
    this.lastRender = -Infinity;
  }

  loadSimulation(sim: BattleSimulation, scenario: ScenarioV1, resetCamera = true): void {
    // The terrain's geometry and materials are immutable for the same configuration.
    const accent = sim.mission && sim.terrain.enclosure ? scenario.armies[1].primaryColor : undefined;
    const useMissionArt = Boolean(sim.mission);
    const key = JSON.stringify([scenario.terrain, accent, sim.terrain.blocks.length, useMissionArt]);
    if (!this.terrainHandle || this.terrainKey !== key) {
      if (this.terrainHandle) {
        this.scene.remove(this.terrainHandle.group);
        this.terrainHandle.dispose();
      }
      this.terrainKey = key;
      this.terrainHandle = buildTerrainScene(sim.terrain, accent, useMissionArt);
      this.scene.add(this.terrainHandle.group);
    }
    this.lastRender = -Infinity;

    this.mission?.dispose();
    this.mission = sim.mission ? new MissionView(sim) : undefined;
    if (this.mission) this.scene.add(this.mission.group);
    const caps = this.renderer.capabilities;
    this.crowd.load(sim, caps.maxVertexTextures > 0 && caps.maxTextureSize >= 2048);

    // Rebuild banners, gizmos and particles
    this.effects.rebuildForScenario(sim, scenario);
    this.flightView.reset();
    if (this.coverTruthView.isEnabled()) this.coverTruthView.rebuild(sim);
    this.squadFollowView.reset();
    this.selectionRing.visible = false;

    if (resetCamera) {
      this.cameraController.frameScenario(sim.terrain);
    }

    this.syncAgents(sim, 1.0);
  }

  syncAgents(
    sim: BattleSimulation,
    alpha: number,
    inspectedAgentId = -1,
    motion?: DisplayMotion,
    overview = 0,
  ): void {
    const kinA = sim.kinematicsA;
    const kinB = sim.kinematicsB;
    this.crowd.sync(sim, this.camera, alpha, this.quality, this.shadowsEnabled, motion, overview);
    this.flightView.sample(sim);

    // Highlight inspected individual soldier if selected
    if (
      inspectedAgentId >= 0 &&
      inspectedAgentId < sim.agentCount &&
      unpackLifecycle(sim.identityPacked[inspectedAgentId]) !== LifecycleState.WITHDRAWN
    ) {
      const i4 = inspectedAgentId * 4;
      this.selectionRing.visible = true;
      const prev = sim.prevPose;
      const y = motion?.previousHeight[inspectedAgentId] ?? kinB[i4];
      this.selectionRing.position.set(
        prev[i4] + (kinA[i4] - prev[i4]) * alpha,
        y + (kinB[i4] - y) * alpha + 0.25,
        prev[i4 + 1] + (kinA[i4 + 1] - prev[i4 + 1]) * alpha,
      );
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
    motion?: DisplayMotion,
    playing = true,
    mapOnly = false,
  ): boolean {
    if (this.contextLost) return false;
    this.squadFollowView.sample(sim, alpha);
    this.cameraController.update(dt, sim.terrain, sim, motion, playing);
    this.camera.updateMatrixWorld();
    // The map needs the live camera footprint for pan, selection and follow.
    // Its opaque dialog obscures the whole 3D view. A return must redraw
    // even while paused, after a camera jump or immediately after a seek.
    if (mapOnly) {
      this.lastRender = -Infinity;
      return false;
    }
    // Keep the camera responsive while limiting idle wind and water redraws.
    const now = performance.now();
    if (
      this.lastTick === sim.tick &&
      alpha === 1 &&
      this.lastCamera.equals(this.camera.matrixWorld) &&
      now - this.lastRender < 66
    )
      return false;
    this.lastCamera.copy(this.camera.matrixWorld);
    this.lastTick = sim.tick;
    this.lastRender = now;
    this.renderer.info.reset();
    const height =
      this.camera.position.y - sim.terrain.getHeight(this.camera.position.x, this.camera.position.z);
    const overview = overviewContrast(this.cameraController.mode, height);
    this.fog.density = 0.00115 - 0.0008 * overview;
    this.syncAgents(sim, alpha, inspectedAgentId, motion, overview);
    this.crowd.prepare(this.renderer);
    const sceneTime = motion ? motion.fromTime + (sim.time - motion.fromTime) * alpha : timeSec;
    this.terrainHandle?.update(sceneTime, sim.terrain, height);
    this.mission?.update(sim, alpha, height, motion);
    this.effects.update(playing ? dt : 0, sceneTime, sim, alpha, selectedFormationIndex, motion, overview);
    this.renderer.render(this.scene, this.camera);
    return true;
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

  setFlightView(enabled: boolean, focusGroup: number | null = null): void {
    this.flightView.setFocusGroup(focusGroup);
    this.flightView.setEnabled(enabled);
    this.lastRender = -Infinity;
  }

  getFlightViewStats(): FlightViewStats {
    return this.flightView.getStats();
  }

  setCoverTruthView(enabled: boolean, sim?: BattleSimulation) {
    this.coverTruthView.setEnabled(enabled, sim);
    this.lastRender = -Infinity;
  }

  getCoverTruthStats() {
    return this.coverTruthView.getStats();
  }

  inspectGroupCover(sim: BattleSimulation, groupIndex: number) {
    return this.coverTruthView.inspectGroup(sim, groupIndex);
  }

  getSquadChips(sim: BattleSimulation, armyId?: number) {
    return this.squadFollowView.getSquadChips(sim, armyId);
  }

  selectSquadInspector(groupIndex: number | null, followCamera = false) {
    this.squadFollowView.selectGroup(groupIndex, followCamera);
    this.lastRender = -Infinity;
  }

  exitSquadFollowOnManualPan() {
    this.squadFollowView.exitFollowOnManualPan();
  }

  getSquadFollowStats() {
    return this.squadFollowView.getStats();
  }

  getRenderStats() {
    return {
      renderedAgents: this.crowd.submitted,
      ...(this.mission
        ? {
            platformInstances: this.mission.platforms,
            animatedRiders: this.crowd.riders,
            guardPanels: this.mission.guards.count,
            fortressModules: this.terrainHandle?.fortress?.ready ?? false,
          }
        : {}),
      imported: this.crowd.imported,
      frozen: this.crowd.frozen,
      hidden: this.crowd.hidden,
      lod: this.crowd.lodCounts,
      upload: this.crowd.upload,
      memory: this.renderer.info.memory,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  setAppearanceCast(cast: AppearanceCast, sim?: BattleSimulation, side = -1): void {
    this.crowd.setAppearanceCast(cast, sim, side);
    this.lastRender = -Infinity;
  }
  setBannersVisible(visible: boolean): void {
    this.effects.setBannersVisible(visible);
    this.crowd.setBadgesVisible(visible);
    this.lastRender = -Infinity;
  }
  getAppearanceCast(): AppearanceCast {
    return this.crowd.getAppearanceCast();
  }
  dispose(): void {
    this.mission?.dispose();
    this.cameraController.dispose();
    this.terrainHandle?.dispose();
    this.flightView.dispose();
    this.coverTruthView.dispose();
    this.squadFollowView.dispose();
    this.effects.dispose();
    this.crowd.dispose();
    this.selectionRing.geometry.dispose();
    (this.selectionRing.material as THREE.Material).dispose();
    this.sunLight.shadow.dispose();
    this.renderer.dispose();
  }
}
