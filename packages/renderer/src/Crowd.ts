import * as THREE from 'three';
import type { DisplayMotion } from './DisplayMotion.js';
import { Impostor } from './Impostors.js';
import { UNIT_CATALOG, type UnitTypeId } from '@battlelab/scenario-schema';
import {
  AnimClipId,
  unpackArmyId,
  unpackVariant,
  unpackLifecycle,
  LifecycleState,
  type BattleSimulation,
} from '@battlelab/simulation-core';
import {
  buildUnitGeometry,
  buildDistantUnit,
  createAnimatedSoldierMaterial,
} from './ProceduralUnitGeometry.js';
import { kitFor, loadKit, disposeKit, installPose, type Model, type Kit } from './HistoricalModels.js';
import { buildTravellingKit, isTravellingKit, outfits, type TravellingKit } from './TravellingKits.js';
import { buildMongolKit } from './MongolRidersKit.js';
import { buildMarineKit, marineEligible, MarineSquadMarkers } from './MarinePlatoonKit.js';

export type Quality = 'mobile' | 'balanced' | 'cinematic';
export type AppearanceCast = TravellingKit | 'stock' | 'marine_platoon' | 'mongol_host' | 'bellstone';
export const qualityScale = { mobile: 0.58, balanced: 1, cinematic: 1.65 };
export function detailLevel(distance: number, last: number, scale: number) {
  // A Schmitt trigger on each band suppresses churn from small camera adjustments.
  const d = distance / scale;
  if (d < (last === 0 ? 42 : 36)) return 0;
  if (d < (last <= 1 ? 100 : 88)) return 1;
  if (d < (last <= 2 ? 224 : 200)) return 2;
  return 3;
}

class Draw {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  readonly values: THREE.InstancedInterleavedBuffer;
  count = 0;
  constructor(
    unit: UnitTypeId,
    capacity: number,
    readonly lod: number,
    model?: Model,
    readonly impostor?: Impostor,
  ) {
    const shape = impostor
      ? new THREE.PlaneGeometry(1, 1)
      : (model?.geometry ?? (lod === 0 ? buildUnitGeometry(unit) : buildDistantUnit(unit)));
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(shape.index);
    for (const [key, attr] of Object.entries(shape.attributes)) geo.setAttribute(key, attr);
    this.values = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 12), 12);
    this.values.setUsage(THREE.DynamicDrawUsage);
    ['aPose', 'aAnim', 'aTeamTint'].forEach((name, i) =>
      geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.values, 4, i * 4)),
    );
    geo.instanceCount = 0;
    const mat = impostor
      ? impostor.material()
      : model
        ? new THREE.MeshStandardMaterial({
            map: model.atlas,
            side: THREE.DoubleSide,
            roughness: 0.84,
            flatShading: lod === 0,
          })
        : createAnimatedSoldierMaterial(UNIT_CATALOG[unit].visual.isMounted);
    if (!impostor) installPose(mat, model);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false; // Visible instances compacted on CPU below.
    this.mesh.receiveShadow = lod < 2;
    if (lod === 0) {
      this.mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      installPose(this.mesh.customDepthMaterial, model, true, UNIT_CATALOG[unit].visual.isMounted);
    }
  }
  flush(shadows: boolean) {
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.castShadow = shadows && this.lod === 0;
    if (!this.count) return 0;
    this.values.clearUpdateRanges();
    this.values.addUpdateRange(0, this.count * 12);
    this.values.needsUpdate = true;
    return this.count * 48;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.customDepthMaterial?.dispose();
  }
}

interface Group {
  kit?: Kit;
  unit: UnitTypeId;
  indices: number[];
  draws: Draw[];
  bounds: THREE.Box3[];
}
const CHUNK = 64;
// Historical foot packs have idle, travel, action and fall rows. Map
// guarding to the idle row, including the previous clip and blend fraction.
// The group panel is still drawn separately. Procedural guards retain their
// distinct pose, and earlier game modes retain their own mapping.
export function historicalFootClip(value: number) {
  return Math.floor(value) === AnimClipId.BLOCK ? value - AnimClipId.BLOCK : value;
}

export class Crowd {
  readonly group = new THREE.Group();
  private readonly models = new Map<Kit, Model[]>();
  private readonly impostors = new Map<Kit | UnitTypeId, Impostor>();
  private allowImpostors = false;
  private mounted?: boolean[];
  private readonly requested = new Set<Kit>();
  private alive = true;
  private appearanceCast: AppearanceCast = 'stock';
  private outfitSide = -1;
  readonly squadMarkers = new MarineSquadMarkers();
  private readonly squads: { index: number; squadIndex: number; x: number; y: number; z: number; active: boolean }[] = [];
  private badgesVisible = true;
  private readonly eye = new THREE.Vector3();
  constructor(private readonly fetchKit: typeof loadKit = loadKit) {}
  setBadgesVisible(visible: boolean) {
    this.badgesVisible = visible;
    this.squadMarkers.group.visible = visible && this.squads.length > 0;
    this.tick = -1;
  }
  getAppearanceCast(): AppearanceCast {
    return this.appearanceCast;
  }
  setAppearanceCast(cast: AppearanceCast, sim?: BattleSimulation, side = -1) {
    if (this.appearanceCast === cast && this.outfitSide === side) return;
    this.appearanceCast = cast;
    this.outfitSide = side;
    this.squads.length = 0;
    this.squadMarkers.update([], false);
    if (sim) this.load(sim, this.allowImpostors);
  }
  private groups: Group[] = [];
  private previous = new Uint8Array(0);
  private tints = new Float32Array(0);
  private readonly matrix = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 4);
  private readonly projection = new THREE.Matrix4();
  private tick = -1;
  private alpha = -1;
  private cut = -1;
  private quality: Quality = 'balanced';
  private shadows = false;
  private overview = 0;
  submitted = 0;
  imported = 0;
  riders = 0;
  upload = 0;
  frozen = 0;
  hidden = 0;
  lodCounts = [0, 0, 0, 0];
  releaseDeviceResources() {
    for (const atlas of this.impostors.values()) atlas.dispose();
    for (const models of this.models.values())
      for (const m of models) {
        m.motion.dispose();
        m.atlas.dispose();
        m.hair?.dispose();
      }
  }
  restore() {
    for (const atlas of this.impostors.values()) atlas.ready = false;
    this.tick = -1;
  }
  prepare(renderer: THREE.WebGLRenderer) {
    for (const g of this.groups) {
      const far = g.draws.at(-1);
      if (far?.count) far.impostor?.prepare(renderer);
    }
  }
  private setup(g: Group) {
    for (const d of g.draws) d.dispose();
    const models = g.kit && this.models.get(g.kit);
    const tiers = models ? [0, 1, 2, 3] : [0, 3];
    let atlas: Impostor | undefined;
    if (this.allowImpostors && (models || !g.kit)) {
      const key = g.kit ?? g.unit;
      atlas = this.impostors.get(key);
      if (!atlas) {
        atlas = new Impostor(g.unit, models?.[models[1].hair ? 2 : 1]);
        this.impostors.set(key, atlas);
      }
    }
    g.draws = tiers.map(
      (lod) => new Draw(g.unit, g.indices.length, lod, models?.[lod], lod === 3 ? atlas : undefined),
    );
    for (const d of g.draws) this.group.add(d.mesh);
    this.tick = -1;
  }
  load(sim: BattleSimulation, canAnimate: boolean) {
    for (const g of this.groups) for (const d of g.draws) d.dispose();
    const groups = new Map<string, Group>();
    this.previous = new Uint8Array(sim.agentCount).fill(3);
    this.tints = new Float32Array(sim.agentCount * 4);
    const colors = sim.scenario.armies.map((a) => new THREE.Color(a.primaryColor));
    this.mounted = sim.mission?.current.groups.map((g) => g.riding);
    const perArmy = [0, 0];
    this.squads.length = 0;
    this.squadMarkers.update([], false);
    for (const f of sim.formations) {
      const group = sim.mission?.current.groups[f.index];
      const unit = group?.profile.rider && !group.riding ? 'light_infantry' : f.unitType;
      const choice = sim.scenario.formations[f.index].model ?? 'auto';
      const marineOptIn =
        (this.appearanceCast === 'marine_platoon' || this.appearanceCast === 'bellstone') &&
        !!sim.mission &&
        !group?.riding &&
        marineEligible(sim.scenario.formations[f.index]);
      // Assign once per roster, before the first group disappears or a replay seeks.
      const squadIndex = marineOptIn ? perArmy[f.armyId]++ % 4 : -1;
      const mongolOptIn = (this.appearanceCast === 'mongol_host' || this.appearanceCast === 'bellstone') && Boolean(group?.riding) && choice !== 'procedural';
      const costumed = isTravellingKit(this.appearanceCast) && choice === 'auto' && !!group &&
        (this.outfitSide === -1 || f.armyId === this.outfitSide) &&
        (outfits[this.appearanceCast].riding ? group.riding : !group.riding && marineEligible(sim.scenario.formations[f.index]));
      const kit: Kit | undefined =
        !canAnimate || choice === 'procedural'
          ? undefined
          : costumed ? this.appearanceCast as TravellingKit
          : group?.riding
            ? mongolOptIn
              ? group.profile.role === 'outrider'
                ? 'mongol_outrider'
                : 'mongol_warden'
              : group.profile.role === 'outrider'
                ? 'outrider'
                : 'warden'
            : group?.profile.rider
              ? 'medieval'
              : marineOptIn
                ? (squadIndex % 2 === 0 ? 'marine_a' : 'marine_b')
                : choice === 'auto'
                  ? kitFor(sim.scenario.armies[f.armyId].factionId, unit)
                  : choice;
      if (kit && isTravellingKit(kit)) {
        if (!this.models.has(kit)) this.models.set(kit, buildTravellingKit(kit));
      } else if (kit === 'marine_a' || kit === 'marine_b') {
        this.squads.push({ index: f.index, squadIndex, x: 0, y: 0, z: 0, active: true });
        if (!this.models.has(kit)) this.models.set(kit, buildMarineKit(kit));
      } else if ((kit === 'mongol_outrider' || kit === 'mongol_warden') && !this.models.has(kit)) {
        this.models.set(kit, buildMongolKit(kit));
      }
      const key = kit ?? unit;
      let g = groups.get(key);
      if (!g) {
        g = { kit, unit, indices: [], draws: [], bounds: [] };
        groups.set(key, g);
      }
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (g.indices.length % CHUNK === 0) g.bounds.push(new THREE.Box3());
        g.indices.push(i);
        const id = sim.identityPacked[i];
        colors[unpackArmyId(id)].toArray(this.tints, i * 4);
        this.tints[i * 4 + 3] = 0.86 + ((unpackVariant(id) & 15) / 15) * 0.28;
      }
      if (kit && !this.models.has(kit) && !this.requested.has(kit)) {
        this.requested.add(kit);
        void this.fetchKit(kit)
          .then((models) => {
            if (!this.alive || !this.groups.some((current) => current.kit === kit)) {
              disposeKit(models);
              return;
            }
            this.models.set(kit, models);
            for (const current of this.groups) if (current.kit === kit) this.setup(current);
          })
          .catch((error) => {
            if (this.alive && this.groups.some((current) => current.kit === kit))
              console.warn('Using built-in geometry', kit, error);
          })
          .finally(() => this.requested.delete(kit));
      }
    }
    this.allowImpostors = canAnimate;
    for (const [key, atlas] of this.impostors) {
      if (!canAnimate || !groups.has(key)) {
        atlas.dispose();
        this.impostors.delete(key);
      }
    }
    // Retain shared kits across quick edits. Off-screen scenarios must not
    // accumulate decoded textures or motion arrays on mobile devices.
    for (const [kit, models] of this.models) {
      if (!groups.has(kit)) {
        disposeKit(models);
        this.models.delete(kit);
      }
    }
    this.groups = [...groups.values()];
    for (const g of this.groups) this.setup(g);
  }
  sync(
    sim: BattleSimulation,
    camera: THREE.Camera,
    alpha: number,
    quality: Quality,
    shadows: boolean,
    motion?: DisplayMotion,
    overview = 0,
  ) {
    if (
      sim.mission &&
      this.mounted &&
      sim.mission.current.groups.some((g, i) => g.riding !== this.mounted![i])
    )
      this.load(sim, this.allowImpostors);
    camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.upload = 0;
    if (
      sim.tick === this.tick &&
      this.alpha === alpha &&
      this.cut === (motion?.cut ?? 0) &&
      this.quality === quality &&
      shadows === this.shadows &&
      this.overview === overview &&
      this.matrix.equals(this.projection)
    )
      return;
    const updateBounds = sim.tick !== this.tick;
    this.matrix.copy(this.projection);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.tick = sim.tick;
    this.alpha = alpha;
    this.cut = motion?.cut ?? 0;
    this.shadows = shadows;
    this.overview = overview;
    this.quality = quality;
    this.submitted = this.imported = this.frozen = this.hidden = this.riders = 0;
    this.lodCounts.fill(0);
    const time = motion ? motion.fromTime + alpha * (sim.time - motion.fromTime) : sim.time;
    const scale = qualityScale[quality],
      pos = this.sphere.center;
    const a = sim.kinematicsA,
      b = sim.kinematicsB,
      p = sim.prevPose,
      anim = sim.animLive;
    for (const g of this.groups) {
      for (const d of g.draws) {
        d.count = 0;
        if (d.impostor) (d.mesh.material as THREE.ShaderMaterial).uniforms.overview.value = overview;
      }
      const historical = g.draws.length === 4;
      const gestures =
        !sim.mission && UNIT_CATALOG[g.unit].role === 'ranged' ? motion?.gestureStart : undefined;
      for (let chunk = 0; chunk < g.bounds.length; chunk++) {
        const start = chunk * CHUNK,
          end = Math.min(g.indices.length, start + CHUNK),
          box = g.bounds[chunk];
        if (updateBounds) {
          box.makeEmpty();
          for (let k = start; k < end; k++) {
            const j = g.indices[k] * 4;
            box.expandByPoint(pos.set(a[j], b[j], a[j + 1]));
            box.expandByPoint(pos.set(p[j], motion?.previousHeight[g.indices[k]] ?? b[j], p[j + 1]));
          }
          box.expandByScalar(6);
        }
        if (!this.frustum.intersectsBox(box)) continue;
        for (let k = start; k < end; k++) {
          const i = g.indices[k],
            j = i * 4;
          const state = unpackLifecycle(sim.identityPacked[i]);
          if (state === LifecycleState.WITHDRAWN) continue;
          const fromY = motion?.previousHeight[i] ?? b[j];
          const y = fromY + (b[j] - fromY) * alpha;
          pos.set(p[j] + (a[j] - p[j]) * alpha, y + 1, p[j + 1] + (a[j + 1] - p[j + 1]) * alpha);
          if (!this.frustum.intersectsSphere(this.sphere)) continue;
          const distance = pos.distanceTo(camera.position);
          const dead = state === LifecycleState.DEAD;
          if (sim.mission?.carried[i] || (dead && g.unit === 'cavalry' && sim.mission)) {
            this.hidden++;
            continue;
          }
          if (dead && distance > 95 * scale) {
            this.hidden++;
            continue;
          }
          let level = detailLevel(distance, this.previous[i], scale);
          if (dead) {
            this.frozen++;
            level = Math.max(1, level);
          }
          this.previous[i] = level;
          const d = historical ? g.draws[level] : g.draws[level <= 1 && !dead ? 0 : 1];
          const data = d.values.array,
            off = d.count++ * 12;
          let delta = b[j + 1] - p[j + 2];
          if (delta > Math.PI) delta -= 2 * Math.PI;
          if (delta < -Math.PI) delta += 2 * Math.PI;
          data[off] = pos.x;
          data[off + 1] = y;
          data[off + 2] = pos.z;
          data[off + 3] = p[j + 2] + delta * alpha;
          for (let c = 0; c < 4; c++) {
            data[off + 4 + c] = anim[j + c];
            data[off + 8 + c] = this.tints[j + c];
          }
          if (alpha < 1 && !dead) {
            data[off + 5] = p[j + 3] + (anim[j + 1] - p[j + 3]) * alpha;
            if (motion) {
              const from = motion.previousBlend[i],
                to = anim[j + 2];
              if (Math.floor(from) === Math.floor(to) && from >= to)
                data[off + 6] = from + (to - from) * alpha;
              data[off + 7] = motion.previousFall[i] + (anim[j + 3] - motion.previousFall[i]) * alpha;
            }
          }
          if (sim.mission && historical && g.unit !== 'cavalry') {
            data[off + 4] = historicalFootClip(data[off + 4]);
            data[off + 6] = historicalFootClip(data[off + 6]);
          }
          if (g.unit === 'cavalry' && sim.mission) {
            if (historical) this.riders++;
            else {
              if (data[off + 4] === AnimClipId.TROT) data[off + 4] = AnimClipId.MARCH;
              if (state === LifecycleState.ALIVE) data[off + 7] = 0;
            }
          } else if (gestures && state === LifecycleState.ALIVE) {
            const phase = time - gestures[i];
            if (phase >= 0 && phase < 1) {
              // Keep the walking phase for both ends of the blend. Negative
              // progress in the otherwise idle fall lane cues one gesture cycle.
              const clip = anim[j] === AnimClipId.SHOOT ? Math.floor(anim[j + 2]) : anim[j];
              data[off + 4] = AnimClipId.SHOOT;
              data[off + 6] = clip + Math.max(0, 1 - Math.min(phase, 1 - phase) * 8) * 0.5;
              data[off + 7] = -Math.max(0.0001, Math.min(0.9999, phase));
            }
          }
          this.lodCounts[d.lod]++;
          this.submitted++;
          if (historical) this.imported++;
        }
      }
      for (const d of g.draws) this.upload += d.flush(shadows);
    }
    if (this.badgesVisible && this.squads.length) {
      for (const badge of this.squads) {
        const f = sim.formations[badge.index];
        const center = motion?.centers[badge.index];
        badge.active = f.aliveCount > 0;
        badge.x = center?.x ?? f.centroidX;
        badge.z = center?.z ?? f.centroidZ;
        badge.y = sim.terrain.getHeight(badge.x, badge.z);
      }
      this.squadMarkers.update(this.squads, true);
      for (const child of this.squadMarkers.group.children) {
        if (!child.visible) continue;
        child.quaternion.copy(camera.quaternion);
        // Keep the symbol legible above a small group without covering the flag.
        const depth = -this.eye.copy(child.position).applyMatrix4(camera.matrixWorldInverse).z;
        const scale = THREE.MathUtils.clamp((depth * 0.032) / camera.projectionMatrix.elements[5], 1, 6);
        child.scale.setScalar(scale);
        child.translateX(-0.85 * scale);
      }
    }
  }
  dispose() {
    this.alive = false;
    this.squadMarkers.dispose();
    for (const g of this.groups) for (const d of g.draws) d.dispose();
    for (const models of this.models.values()) disposeKit(models);
    this.models.clear();
    for (const atlas of this.impostors.values()) atlas.dispose();
    this.impostors.clear();
    this.groups = [];
  }
}
