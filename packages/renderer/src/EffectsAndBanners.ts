import * as THREE from 'three';
import { FACTION_CATALOG, UNIT_CATALOG, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  ProjectileKind,
  type BattleEvent,
  type BattleSimulation,
  type FormationRuntimeState,
} from '@battlelab/simulation-core';
import type { DisplayMotion } from './DisplayMotion.js';
import { createBannerTexture } from './ProceduralTextures.js';
import {
  createStandardClothGeometry,
  createStandardTexture,
  resolveStandardSpec,
} from './FieldStandardsKit.js';

const MAX_DUST_PARTICLES = 3200;
const MAX_ARROW_INSTANCES = 4096;
const MAX_BOULDER_INSTANCES = 256;

export function isArenaPulse(sim: BattleSimulation, index: number): boolean {
  if (sim.mission) return true;
  const source = sim.formations[(sim.projFlags[index] >>> 16) & 0xfff];
  return !!source && UNIT_CATALOG[source.unitType].visual.weapon === 'pulse';
}

interface BannerNode {
  group: THREE.Group;
  cloth: THREE.Mesh;
  moraleBar: THREE.Mesh;
  moraleMat: THREE.MeshBasicMaterial;
  formationIndex: number;
}

export interface FormationGizmoItem {
  formationIndex: number;
  group: THREE.Group;
  footprint: THREE.Mesh;
  borderMat: THREE.LineBasicMaterial;
  fillMat: THREE.MeshBasicMaterial;
  rotHandle: THREE.Mesh;
}

export class EffectsAndBanners {
  readonly group = new THREE.Group();
  readonly gizmoGroup = new THREE.Group();
  readonly banners: BannerNode[] = [];
  readonly gizmos: FormationGizmoItem[] = [];

  private bannersVisible = true;
  setBannersVisible(visible: boolean) {
    this.bannersVisible = visible;
  }
  private lastDustTick = -1;
  private readonly scenarioResources: Array<{ dispose(): void }> = [];
  private readonly disposables: Array<{ dispose(): void }> = [];

  // Instanced ballistic projectiles
  private pulseMesh?: THREE.InstancedMesh;
  private readonly pulseColors = [new THREE.Color(), new THREE.Color()];
  private readonly arrowMesh: THREE.InstancedMesh;
  private readonly boulderMesh: THREE.InstancedMesh;

  // Point-sprite dust & masonry debris particle ring buffer
  private readonly dustPos = new Float32Array(MAX_DUST_PARTICLES * 3);
  private readonly dustVel = new Float32Array(MAX_DUST_PARTICLES * 3);
  private readonly dustLife = new Float32Array(MAX_DUST_PARTICLES);
  private readonly dustMaxLife = new Float32Array(MAX_DUST_PARTICLES);
  private readonly dustSize = new Float32Array(MAX_DUST_PARTICLES);
  private readonly dustColor = new Float32Array(MAX_DUST_PARTICLES * 3);
  private readonly dustGeo: THREE.BufferGeometry;
  private dustCursor = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly forwardVec = new THREE.Vector3(0, 0, 1);

  constructor() {
    // Arrows (long slim dark shaft + bright fletching tip)
    const arrowGeo = new THREE.ConeGeometry(0.055, 1.35, 4);
    arrowGeo.rotateX(Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#e6d8b5' });
    this.arrowMesh = new THREE.InstancedMesh(arrowGeo, arrowMat, MAX_ARROW_INSTANCES);
    this.arrowMesh.count = 0;
    this.arrowMesh.frustumCulled = false;

    // Siege boulders
    const boulderGeo = new THREE.DodecahedronGeometry(0.68, 0);
    const boulderMat = new THREE.MeshStandardMaterial({
      color: '#8f887d',
      roughness: 0.92,
      flatShading: true,
    });
    this.boulderMesh = new THREE.InstancedMesh(boulderGeo, boulderMat, MAX_BOULDER_INSTANCES);
    this.boulderMesh.count = 0;
    this.boulderMesh.frustumCulled = false;
    this.boulderMesh.castShadow = true;

    this.group.add(this.arrowMesh, this.boulderMesh);
    this.disposables.push(this.arrowMesh, this.boulderMesh, arrowGeo, arrowMat, boulderGeo, boulderMat);

    // Dust & impact particle shader
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dustGeo.setAttribute('aLife', new THREE.BufferAttribute(this.dustLife, 1));
    this.dustGeo.setAttribute('aMaxLife', new THREE.BufferAttribute(this.dustMaxLife, 1));
    this.dustGeo.setAttribute('aSize', new THREE.BufferAttribute(this.dustSize, 1));
    this.dustGeo.setAttribute('aColor', new THREE.BufferAttribute(this.dustColor, 3));

    const dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
      },
      vertexShader: `
        attribute float aLife;
        attribute float aMaxLife;
        attribute float aSize;
        attribute vec3 aColor;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float alive = step(0.001, aLife);
          float t = clamp(aLife / max(0.001, aMaxLife), 0.0, 1.0);
          vAlpha = alive * sin(t * 3.14159) * 0.42;
          vColor = aColor;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = alive * aSize * uPixelRatio * (260.0 / max(4.0, -mvPos.z));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          if (vAlpha < 0.005) discard;
          vec2 c = gl_PointCoord - 0.5;
          float r2 = dot(c, c);
          if (r2 > 0.25) discard;
          float soft = smoothstep(0.25, 0.02, r2);
          gl_FragColor = vec4(vColor, vAlpha * soft);
        }
      `,
    });
    const dustPoints = new THREE.Points(this.dustGeo, dustMat);
    dustPoints.frustumCulled = false;
    this.group.add(dustPoints);
    this.disposables.push(this.dustGeo, dustMat);

    this.group.add(this.gizmoGroup);
  }

  rebuildForScenario(sim: BattleSimulation, scenario: ScenarioV1): void {
    this.clearScenario();

    if (sim.mission || sim.formations.some((f) => UNIT_CATALOG[f.unitType].visual.weapon === 'pulse')) {
      const shape = new THREE.OctahedronGeometry(0.35);
      const light = new THREE.MeshBasicMaterial({ fog: false, toneMapped: false });
      this.pulseMesh = new THREE.InstancedMesh(shape, light, MAX_ARROW_INSTANCES);
      this.pulseMesh.name = 'Arena pulses';
      this.pulseMesh.count = 0;
      this.pulseMesh.frustumCulled = false;
      this.pulseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(this.pulseMesh);
      this.scenarioResources.push(shape, light, this.pulseMesh);
      for (const a of scenario.armies)
        this.pulseColors[a.id].set(a.secondaryColor).lerp(new THREE.Color(0xffffff), 0.18);
    }

    // Shared banner geometries
    const useStandardsKit = Boolean(sim.mission);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 7.6, 6);
    poleGeo.translate(0, 3.8, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#6b4d2e', roughness: 0.85 });
    const finialGeo = new THREE.OctahedronGeometry(0.26, 0);
    const finialMat = new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: 0.65, roughness: 0.35 });
    const barGeo = new THREE.BoxGeometry(2.2, 0.24, 0.12);
    this.scenarioResources.push(poleGeo, poleMat, finialGeo, finialMat, barGeo);

    let fallbackClothGeo: THREE.BufferGeometry | undefined;
    let fallbackMats: THREE.MeshStandardMaterial[] | undefined;
    let v3ClothGeos: [THREE.BufferGeometry, THREE.BufferGeometry] | undefined;
    let v3Mats: [THREE.MeshStandardMaterial[], THREE.MeshStandardMaterial[]] | undefined;

    if (useStandardsKit) {
      const side0Geo = createStandardClothGeometry('swallowtail');
      const side1Geo = createStandardClothGeometry('shield_point');
      v3ClothGeos = [side0Geo, side1Geo];
      this.scenarioResources.push(side0Geo, side1Geo);

      const patternsBySide = [
        ['side0_chevron', 'side0_cross_pattee', 'side0_bars_lozenge'] as const,
        ['side1_saltire', 'side1_pale_annulet', 'side1_bend_lozenges'] as const,
      ];
      v3Mats = [0, 1].map((armyId) => {
        const a = scenario.armies[armyId];
        return patternsBySide[armyId].map((pattern) => {
          const tex = createStandardTexture(a.primaryColor, a.secondaryColor, pattern);
          const mat = new THREE.MeshStandardMaterial({
            map: tex,
            color: '#ffffff',
            side: THREE.DoubleSide,
            roughness: 0.76,
          });
          this.scenarioResources.push(tex, mat);
          return mat;
        });
      }) as [THREE.MeshStandardMaterial[], THREE.MeshStandardMaterial[]];
    } else {
      fallbackClothGeo = new THREE.PlaneGeometry(2.1, 3.1, 4, 4);
      this.scenarioResources.push(fallbackClothGeo);
      fallbackMats = [0, 1].map((armyId) => {
        const a = scenario.armies[armyId];
        const faction = FACTION_CATALOG[a.factionId];
        const tex = createBannerTexture(a.primaryColor, a.secondaryColor, faction?.bannerSymbol ?? 'eagle');
        if (tex) this.scenarioResources.push(tex);
        const m = new THREE.MeshStandardMaterial({
          map: tex,
          color: tex ? '#ffffff' : a.primaryColor,
          side: THREE.DoubleSide,
          roughness: 0.78,
        });
        this.scenarioResources.push(m);
        return m;
      });
    }

    for (let fIdx = 0; fIdx < sim.formations.length; fIdx++) {
      const form = sim.formations[fIdx];
      const bGroup = new THREE.Group();
      const pole = new THREE.Mesh(poleGeo, poleMat);
      const finial = new THREE.Mesh(finialGeo, finialMat);
      finial.position.y = 7.75;

      let cloth: THREE.Mesh;
      if (useStandardsKit && v3ClothGeos && v3Mats) {
        const spec = resolveStandardSpec(form.armyId, form.id, fIdx);
        cloth = new THREE.Mesh(v3ClothGeos[spec.armyId], v3Mats[spec.armyId][spec.variantIndex]);
        cloth.name = `standard_${spec.cut}_${spec.pattern}`;
      } else {
        cloth = new THREE.Mesh(fallbackClothGeo!, fallbackMats![form.armyId]);
      }
      cloth.position.set(1.12, 5.7, 0);
      cloth.castShadow = true;

      const moraleMat = new THREE.MeshBasicMaterial({ color: '#56c271' });
      const moraleBar = new THREE.Mesh(barGeo, moraleMat);
      moraleBar.position.set(1.12, 7.45, 0);

      bGroup.add(pole, finial, cloth, moraleBar);
      const y = sim.terrain.getHeight(form.centroidX, form.centroidZ);
      bGroup.position.set(form.centroidX, y, form.centroidZ);
      this.group.add(bGroup);

      this.banners.push({
        group: bGroup,
        cloth,
        moraleBar,
        moraleMat,
        formationIndex: fIdx,
      });

      // Editor 3D placement footprint gizmo
      const gItem = this.createFormationGizmo(form, scenario.armies[form.armyId].primaryColor, sim);
      this.gizmoGroup.add(gItem.group);
      this.gizmos.push(gItem);
    }

    // Reset dust pool
    this.dustLife.fill(0);
    this.dustGeo.attributes.aLife.needsUpdate = true;
  }

  private createFormationGizmo(
    form: FormationRuntimeState,
    armyHex: string,
    sim: BattleSimulation,
  ): FormationGizmoItem {
    const g = new THREE.Group();
    const w = Math.max(8, form.width + 3);
    const d = Math.max(6, form.depth + 3);

    const fillGeo = new THREE.PlaneGeometry(w, d);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color: armyHex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const footprint = new THREE.Mesh(fillGeo, fillMat);
    footprint.userData = { gizmoType: 'formation', formationIndex: form.index };

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.2, d));
    const borderMat = new THREE.LineBasicMaterial({ color: armyHex, transparent: true, opacity: 0.85 });
    const border = new THREE.LineSegments(edges, borderMat);
    border.position.y = 0.25;

    // Facing chevron arrow pointing +Z
    const arrowShape = new THREE.ConeGeometry(1.4, 3.6, 4);
    arrowShape.rotateX(Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#e6c57a', transparent: true, opacity: 0.9 });
    const arrow = new THREE.Mesh(arrowShape, arrowMat);
    arrow.position.set(0, 0.55, d * 0.5 + 2.4);

    // Interactive rotation handle sphere ahead of arrow
    const handleGeo = new THREE.SphereGeometry(1.45, 10, 8);
    const handleMat = new THREE.MeshBasicMaterial({ color: '#f0cf80' });
    const rotHandle = new THREE.Mesh(handleGeo, handleMat);
    rotHandle.position.set(0, 1.1, d * 0.5 + 6.4);
    rotHandle.visible = false;
    rotHandle.userData = { gizmoType: 'rotate', formationIndex: form.index };

    g.add(footprint, border, arrow, rotHandle);
    const y = sim.terrain.getHeight(form.anchorX, form.anchorZ);
    g.position.set(form.anchorX, y + 0.35, form.anchorZ);
    g.rotation.y = form.facing;

    this.scenarioResources.push(fillGeo, edges, arrowShape, arrowMat, handleGeo, handleMat);

    return {
      formationIndex: form.index,
      group: g,
      footprint,
      borderMat,
      fillMat,
      rotHandle,
    };
  }

  setGizmosVisible(visible: boolean, selectedFormationIndex: number): void {
    this.gizmoGroup.visible = visible;
    for (const item of this.gizmos) {
      const sel = item.formationIndex === selectedFormationIndex;
      item.fillMat.opacity = sel ? 0.38 : 0.18;
      item.borderMat.color.set(sel ? '#f5d27b' : item.fillMat.color);
      item.rotHandle.visible = visible && sel;
    }
  }

  spawnDust(
    x: number,
    y: number,
    z: number,
    count: number,
    spread: number,
    size: number,
    r = 0.78,
    g = 0.72,
    b = 0.58,
  ): void {
    for (let k = 0; k < count; k++) {
      const idx = this.dustCursor;
      this.dustCursor = (this.dustCursor + 1) % MAX_DUST_PARTICLES;
      const i3 = idx * 3;
      const a = (idx * 2.39996) % (Math.PI * 2);
      const rad = ((idx * 17) % 100) * 0.01 * spread;
      this.dustPos[i3] = x + Math.cos(a) * rad;
      this.dustPos[i3 + 1] = y + 0.4 + (k % 3) * 0.3;
      this.dustPos[i3 + 2] = z + Math.sin(a) * rad;

      this.dustVel[i3] = Math.cos(a) * (0.8 + (k % 5) * 0.35);
      this.dustVel[i3 + 1] = 1.2 + (k % 4) * 0.65;
      this.dustVel[i3 + 2] = Math.sin(a) * (0.8 + (k % 5) * 0.35);

      const maxLife = 1.4 + (k % 5) * 0.35;
      this.dustLife[idx] = maxLife;
      this.dustMaxLife[idx] = maxLife;
      this.dustSize[idx] = size * (0.8 + (k % 4) * 0.16);
      this.dustColor[i3] = r;
      this.dustColor[i3 + 1] = g;
      this.dustColor[i3 + 2] = b;
    }
  }

  handleBattleEvents(events: BattleEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'breach') {
        this.spawnDust(ev.x, ev.y + 2.5, ev.z, 48, 6.5, 6.2, 0.72, 0.69, 0.63);
      } else if (ev.type === 'impact') {
        this.spawnDust(ev.x, ev.y + 0.8, ev.z, 22, 3.6, 4.4, 0.76, 0.7, 0.57);
      }
    }
  }

  update(
    dt: number,
    timeSec: number,
    sim: BattleSimulation,
    alpha: number,
    selectedFormationIndex: number,
    motion?: DisplayMotion,
    overview = 0,
  ): void {
    // 1. Update waving regiment banners & gizmo positions
    for (let i = 0; i < this.banners.length; i++) {
      const b = this.banners[i];
      const form = sim.formations[b.formationIndex];
      if (!form || form.aliveCount === 0) {
        b.group.visible = false;
        continue;
      }
      b.group.visible = this.bannersVisible;
      const center = motion?.centers[form.index];
      const x = center?.x ?? form.centroidX,
        z = center?.z ?? form.centroidZ;
      const y = sim.terrain.getHeight(x, z);
      b.group.position.set(x, y, z);
      b.cloth.rotation.x = -1.35 * overview;
      b.cloth.scale.setScalar(1 + overview * 0.95);
      b.cloth.position.x = 1.12 * (1 + overview * 0.95);
      b.moraleBar.position.z = -3.2 * overview;

      // Wind flutter sway
      b.cloth.rotation.y = Math.sin(timeSec * 4.2 + i * 1.3) * 0.22;
      b.cloth.rotation.z = Math.cos(timeSec * 3.1 + i * 0.7) * 0.05;

      // Morale bar color & width
      const mNorm = Math.max(0.08, Math.min(1, (form.morale + 14) / 28));
      b.moraleBar.scale.x = mNorm;
      if (form.isRouting) b.moraleMat.color.set('#e05252');
      else if (form.moraleBand === 'wavering' || form.moraleBand === 'shaken')
        b.moraleMat.color.set('#e6a947');
      else b.moraleMat.color.set('#5ec47c');

      // Sync editor gizmo when visible
      const gItem = this.gizmos[i];
      if (gItem && this.gizmoGroup.visible) {
        gItem.group.position.set(
          form.anchorX,
          sim.terrain.getHeight(form.anchorX, form.anchorZ) + 0.35,
          form.anchorZ,
        );
        gItem.group.rotation.y = form.facing;
        gItem.rotHandle.visible = i === selectedFormationIndex;
      }

      // Kick up atmospheric marching/charging dust beneath active cavalry & moving blocks
      if (
        sim.tick !== this.lastDustTick &&
        sim.tick > 0 &&
        (sim.tick + i) % 8 === 0 &&
        (form.unitType === 'cavalry' || form.engagedCount > 8)
      ) {
        const dustCount = form.unitType === 'cavalry' ? 4 : 2;
        this.spawnDust(x, y, z, dustCount, Math.min(14, form.width * 0.45), 3.4);
      }
    }

    this.lastDustTick = sim.tick;

    // 2. Update instanced ballistic arrows & siege boulders (interpolated!)
    let pulseIdx = 0;
    let arrowIdx = 0;
    let boulderIdx = 0;
    const pCount = sim.projCount;
    for (let p = 0; p < pCount; p++) {
      const p3 = p * 3;
      const x = sim.projPrev[p3] + (sim.projPos[p3] - sim.projPrev[p3]) * alpha;
      const y = sim.projPrev[p3 + 1] + (sim.projPos[p3 + 1] - sim.projPrev[p3 + 1]) * alpha;
      const z = sim.projPrev[p3 + 2] + (sim.projPos[p3 + 2] - sim.projPrev[p3 + 2]) * alpha;
      const kind = ((sim.projFlags[p] >>> 2) & 0x3) as ProjectileKind;

      this.tmpPos.set(x, y, z);
      if (kind === ProjectileKind.BOULDER) {
        if (boulderIdx >= MAX_BOULDER_INSTANCES) continue;
        this.tmpQuat.setFromAxisAngle(this.upVec, timeSec * 5 + p);
        this.tmpScale.set(1, 1, 1);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.boulderMesh.setMatrixAt(boulderIdx++, this.tmpMat);
      } else if (this.pulseMesh && isArenaPulse(sim, p)) {
        if (pulseIdx >= MAX_ARROW_INSTANCES) continue;
        this.tmpMat.makeTranslation(x, y, z);
        this.pulseMesh.setColorAt(pulseIdx, this.pulseColors[sim.projFlags[p] & 1]);
        this.pulseMesh.setMatrixAt(pulseIdx++, this.tmpMat);
      } else {
        if (arrowIdx >= MAX_ARROW_INSTANCES) continue;
        this.tmpDir.set(sim.projVel[p3], sim.projVel[p3 + 1], sim.projVel[p3 + 2]);
        if (this.tmpDir.lengthSq() > 1e-4) {
          this.tmpDir.normalize();
          this.tmpQuat.setFromUnitVectors(this.forwardVec, this.tmpDir);
        } else {
          this.tmpQuat.identity();
        }
        this.tmpScale.set(1, 1, 1);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.arrowMesh.setMatrixAt(arrowIdx++, this.tmpMat);
      }
    }
    if (this.pulseMesh) {
      this.pulseMesh.count = pulseIdx;
      if (pulseIdx && this.pulseMesh.instanceColor) {
        for (const a of [this.pulseMesh.instanceMatrix, this.pulseMesh.instanceColor]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, pulseIdx * a.itemSize);
          a.needsUpdate = true;
        }
      }
    }
    this.arrowMesh.count = arrowIdx;
    this.boulderMesh.count = boulderIdx;
    if (arrowIdx > 0) this.arrowMesh.instanceMatrix.needsUpdate = true;
    if (boulderIdx > 0) this.boulderMesh.instanceMatrix.needsUpdate = true;

    // 3. Step dust particle ring buffer
    let anyDust = false;
    for (let i = 0; i < MAX_DUST_PARTICLES; i++) {
      const life = this.dustLife[i];
      if (life <= 0) continue;
      anyDust = true;
      const next = Math.max(0, life - dt);
      this.dustLife[i] = next;
      const i3 = i * 3;
      this.dustPos[i3] += this.dustVel[i3] * dt;
      this.dustPos[i3 + 1] += this.dustVel[i3 + 1] * dt;
      this.dustPos[i3 + 2] += this.dustVel[i3 + 2] * dt;
      this.dustVel[i3] *= 0.96;
      this.dustVel[i3 + 1] *= 0.97;
      this.dustVel[i3 + 2] *= 0.96;
    }
    if (anyDust) {
      this.dustGeo.attributes.position.needsUpdate = true;
      this.dustGeo.attributes.aLife.needsUpdate = true;
      this.dustGeo.attributes.aMaxLife.needsUpdate = true;
      this.dustGeo.attributes.aSize.needsUpdate = true;
      this.dustGeo.attributes.aColor.needsUpdate = true;
    }
  }

  clearParticles(): void {
    this.lastDustTick = -1;
    this.dustLife.fill(0);
    this.dustGeo.attributes.aLife.needsUpdate = true;
  }

  private clearScenario(): void {
    this.lastDustTick = -1;
    this.arrowMesh.count = this.boulderMesh.count = 0;
    this.pulseMesh?.removeFromParent();
    this.pulseMesh = undefined;
    for (const b of this.banners) {
      this.group.remove(b.group);
      b.moraleMat.dispose();
    }
    this.banners.length = 0;

    for (const g of this.gizmos) {
      this.gizmoGroup.remove(g.group);
      g.borderMat.dispose();
      g.fillMat.dispose();
    }
    this.gizmos.length = 0;

    for (const resource of this.scenarioResources.splice(0)) resource.dispose();
    this.clearParticles();
  }

  dispose(): void {
    this.clearScenario();
    for (const d of this.disposables) d.dispose();
  }
}
