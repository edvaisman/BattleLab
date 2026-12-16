import * as THREE from 'three';
import { articulation } from './ProceduralUnitGeometry.js';
import { packLoader } from './PackLoader.js';
import { loadRider, mountedPose } from './MountedModels.js';
import { buildMongolKit } from './MongolRidersKit.js';
import { buildTravellingKit, isTravellingKit, type TravellingKit } from './TravellingKits.js';
import { buildMarineKit } from './MarinePlatoonKit.js';
import { UNIT_CATALOG, FACTION_CATALOG, type ModelKit, type UnitTypeId } from '@battlelab/scenario-schema';

export type Kit = ModelKit | TravellingKit | 'warden' | 'outrider' | 'marine_a' | 'marine_b' | 'mongol_outrider' | 'mongol_warden';
export interface Model {
  geometry: THREE.BufferGeometry;
  atlas: THREE.Texture;
  motion: THREE.DataTexture;
  hair?: THREE.Texture;
}

export function kitFor(faction: string, unit: UnitTypeId): Kit | undefined {
  const { visual, role } = UNIT_CATALOG[unit];
  if (visual.kit) return visual.kit;
  if (faction === 'han_dynasty' && visual.weapon === 'bow') return 'han_archer';
  if (faction === 'high_medieval' && visual.weapon === 'bow') return 'medieval_archer';
  if (faction === 'high_medieval' && (role === 'melee' || role === 'polearm')) return 'medieval_foot_guard';
  const base = FACTION_CATALOG[faction]?.defaultUnit;
  if (base && (role === 'melee' || role === 'polearm') && UNIT_CATALOG[base].role !== 'ranged')
    return UNIT_CATALOG[base].visual.kit;
  if (unit !== 'heavy_infantry' && unit !== 'sword_cohort' && unit !== 'spear_phalanx') return;
  if (faction === 'early_norse') return 'medieval';
  if (faction === 'roman_republic' && unit !== 'spear_phalanx') return 'rome';
  if (faction === 'classical_greece' && unit !== 'sword_cohort') return 'athens';
  if (faction === 'carthage' && unit !== 'sword_cohort') return 'carthage';
}

export async function loadKit(kit: Kit): Promise<Model[]> {
  if (isTravellingKit(kit)) return buildTravellingKit(kit);
  if (kit === 'outrider' || kit === 'warden') return loadRider(kit);
  if (kit === 'marine_a' || kit === 'marine_b') return Promise.resolve(buildMarineKit(kit));
  if (kit === 'mongol_outrider' || kit === 'mongol_warden') return Promise.resolve(buildMongolKit(kit));
  const url = new URL('packs/0ad/' + kit + '.glb', document.baseURI);
  const { scene } = await packLoader().loadAsync(url.href);
  return [0, 1, 2].map((lod) => {
    const mesh = scene.getObjectByName('LOD' + lod) as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.MeshStandardMaterial
    >;
    const geometry = mesh.geometry;
    const base = geometry.attributes.position;
    const targets = geometry.morphAttributes.position;
    const atlas = mesh.material.map;
    if (!atlas || !targets || targets.length !== 32 || !geometry.morphTargetsRelative)
      throw new Error('Invalid baked animation');
    // Pack once per model, independent of population. Each texel is one absolute XYZ pose.
    const data = new Uint16Array(base.count * targets.length * 4);
    targets.forEach((frame, row) => {
      for (let v = 0; v < base.count; v++) {
        for (let c = 0; c < 3; c++)
          data[(row * base.count + v) * 4 + c] = THREE.DataUtils.toHalfFloat(
            base.getComponent(v, c) + frame.getComponent(v, c),
          );
      }
    });
    const motion = new THREE.DataTexture(
      data,
      base.count,
      targets.length,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    motion.needsUpdate = true;
    geometry.morphAttributes = {};
    mesh.material.dispose();
    return { geometry, atlas, motion };
  });
}

export function disposeKit(models: Model[]) {
  for (const model of models) {
    model.geometry.dispose();
    model.motion.dispose();
  }
  for (const atlas of new Set(models.flatMap((m) => (m.hair ? [m.atlas, m.hair] : [m.atlas])))) {
    atlas.dispose();
    if (typeof ImageBitmap !== 'undefined' && atlas.image instanceof ImageBitmap) atlas.image.close();
  }
}

const pose = `
attribute vec4 aPose;
vec3 orient(vec3 p) {
  float s=sin(aPose.w), c=cos(aPose.w);
  return vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x);
}
`;
const vatHeader = `
attribute vec4 aAnim;
attribute vec4 aTeamTint;
uniform highp sampler2D motion;
varying vec4 cloth;
`;
const footPose = `
vec3 samplePose(float clipId) {
  bool falling=clipId>6.5;
  bool walking=(clipId>0.5 && clipId<2.5) || (clipId>5.5 && !falling);
  int row=falling?24:(walking?8:(clipId>2.5?16:0));
  float f=falling?clamp(aAnim.w,0.,1.)*7.:fract(aAnim.y/6.2831853)*8.;
  if ((clipId==5. || clipId==3.) && aAnim.w<0.) f=-aAnim.w*8.;
  int a=int(f), b=falling?min(a+1,7):((a+1)%8);
  vec3 p=texelFetch(motion,ivec2(gl_VertexID,row+a),0).xyz;
  vec3 q=texelFetch(motion,ivec2(gl_VertexID,row+b),0).xyz;
  return mix(p,q,fract(f));
}
`;
const blendPose = `
vec3 animated() {
  vec3 current=samplePose(aAnim.x);
  float weight=fract(aAnim.z)*2.;
  if (weight<.001) return current;
  return mix(current,samplePose(floor(aAnim.z)),smoothstep(0.,1.,weight));
}
`;

// InstancedBufferGeometry avoids the implicit 64-byte instanceMatrix in InstancedMesh.
// The shadow pass uses the same baked pose and compact world transform.
export function installPose(material: THREE.Material, model?: Model, depth = false, mounted = false) {
  const prior = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () =>
    key + '-pose' + (model?.hair ? '-mounted' : model ? '-vat' : '') + (depth ? '-depth' : '');
  material.onBeforeCompile = (shader, renderer) => {
    prior(shader, renderer);
    if (depth && !model) {
      shader.uniforms.uIsMounted = { value: mounted ? 1 : 0 };
      shader.vertexShader =
        'attribute float aPartId; attribute vec4 aAnim; uniform float uIsMounted;\n' +
        articulation +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          'vec3 transformed=articulate(position,aAnim);',
        );
    }
    if (model) {
      shader.uniforms.motion = { value: model.motion };
      if (model.hair) shader.uniforms.mane = { value: model.hair };
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed=animated(); cloth=aTeamTint;',
      );
      if (!depth)
        shader.fragmentShader =
          'varying vec4 cloth;\n' +
          (model.hair ? 'uniform sampler2D mane;\n' : '') +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `
        vec4 sampleColor=texture2D(map,vMapUv);
        ${
          model.hair
            ? `if(vMapUv.x<0.){
          sampleColor=texture2D(mane,vMapUv+vec2(2.,0.));
          if(sampleColor.a<.45)discard;
          sampleColor.a=1.;
        }`
            : ''
        }
        diffuseColor.rgb*=sampleColor.rgb*mix(cloth.rgb*cloth.a,vec3(1.),sampleColor.a);
      `,
          );
    }
    shader.vertexShader =
      pose +
      (model ? vatHeader + (model.hair ? mountedPose : footPose) + blendPose : '') +
      shader.vertexShader
        .replace(
          '#include <defaultnormal_vertex>',
          'objectNormal=orient(objectNormal);\n#include <defaultnormal_vertex>',
        )
        .replace(
          '#include <project_vertex>',
          'transformed=orient(transformed)+aPose.xyz;\n#include <project_vertex>',
        );
  };
}
