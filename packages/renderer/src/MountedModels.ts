import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Model } from './HistoricalModels.js';
import { packLoader } from './PackLoader.js';
import type { Rider } from '@battlelab/scenario-schema';

/** Frame rows shared by the rig sampler, near-field shader and directional atlas.
 * Gaits omit the repeated endpoint. Settle keeps its exact terminal key. */
const gaits = [
  ['idle', 8],
  ['trot', 16],
  ['gallop', 16],
  ['settle', 8],
  ['walk', 16],
] as const;
export const RIDER_ROWS = 64;

type Piece = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
function layout(scene: THREE.Group, level: number) {
  const parts: Piece[] = [];
  scene.getObjectByName('LOD' + level)?.traverse((node) => {
    if (node instanceof THREE.SkinnedMesh) parts.push(node as Piece);
  });
  const count = parts.reduce((n, p) => n + p.geometry.attributes.position.count, 0);
  if (!parts.length || count > 4096) throw new Error('Unexpected mounted geometry');
  const index: number[] = [],
    uv = new Float32Array(count * 2);
  let cursor = 0;
  for (const part of parts) {
    const g = part.geometry,
      coords = g.attributes.uv;
    if (!g.index || !coords) throw new Error('Missing mounted index or texture coordinates');
    for (let i = 0; i < g.index.count; i++) index.push(cursor + g.index.getX(i));
    // The two materials have distinct alpha semantics. Use a separate UV
    // interval for the hair cards while batching both skins in one draw.
    const offset = part.material.alphaTest > 0 ? -2 : 0;
    for (let i = 0; i < coords.count; i++) {
      uv[2 * cursor] = coords.getX(i) + offset;
      uv[2 * cursor + 1] = coords.getY(i);
      cursor++;
    }
  }
  const atlas = parts.find((p) => !p.material.alphaTest)?.material.map;
  const hair = parts.find((p) => p.material.alphaTest > 0)?.material.map;
  if (!atlas || !hair) throw new Error('Incomplete mounted paint layers');
  const xyz = new Float32Array(count * 3);
  const data = new Uint16Array(count * RIDER_ROWS * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const motion = new THREE.DataTexture(data, count, RIDER_ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
  motion.needsUpdate = true;
  const pt = new THREE.Vector3();
  return {
    sample(row: number) {
      let v = 0;
      for (const piece of parts) {
        piece.skeleton.update();
        const n = piece.geometry.attributes.position.count;
        for (let i = 0; i < n; i++, v++) {
          piece.getVertexPosition(i, pt).applyMatrix4(piece.matrixWorld);
          const dst = 4 * (row * count + v);
          data[dst] = THREE.DataUtils.toHalfFloat(pt.x);
          data[dst + 1] = THREE.DataUtils.toHalfFloat(pt.y);
          data[dst + 2] = THREE.DataUtils.toHalfFloat(pt.z);
          if (!row) pt.toArray(xyz, v * 3);
        }
      }
    },
    finish(): Model {
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      return { geometry, atlas, hair, motion };
    },
  };
}

export async function bakeMounted(
  source: Pick<GLTF, 'scene' | 'animations'>,
  yieldTurn?: () => Promise<void>,
) {
  const { scene, animations } = source,
    mixer = new THREE.AnimationMixer(scene);
  const tiers = [0, 1, 2].map((level) => layout(scene, level));
  let row = 0,
    last = performance.now();
  try {
    for (const [name, n] of gaits) {
      const clip = animations.find((a) => a.name === name);
      if (!clip) throw new Error('Missing mounted clip ' + name);
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      for (let i = 0; i < n; i++) {
        mixer.setTime((clip.duration * i) / (name === 'settle' ? n - 1 : n));
        scene.updateMatrixWorld(true);
        for (const tier of tiers) {
          tier.sample(row);
          // Bound the load spike when changing a roster on a small device.
          // This yields only the presentation work. No clock enters simulation.
          if (yieldTurn && performance.now() - last >= 3) {
            await yieldTurn();
            last = performance.now();
          }
        }
        row++;
      }
      action.stop();
    }
    return tiers.map((t) => t.finish());
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    scene.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) {
        node.skeleton.dispose();
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }
}

let pending: Promise<unknown> = Promise.resolve();
export function loadRider(id: Rider) {
  // Serialize expensive conversion across kits. Never schedule a mixer for
  // each member. The three finished textures are shared by the whole roster.
  const task = pending.then(async () => {
    const url = new URL('packs/mounted-v3/' + id + '.glb', document.baseURI);
    const gltf = await packLoader().loadAsync(url.href);
    return bakeMounted(gltf, () => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  });
  pending = task.then(
    () => {},
    () => {},
  );
  return task;
}
export const mountedPose = `
vec3 samplePose(float clipId) {
  bool retiring=clipId==7.;
  bool stop=clipId==0. && aAnim.w>0.;
  int row=(retiring||stop)?40:clipId==1.?48:clipId==8.?8:(clipId==2.||clipId==6.)?24:0;
  int frames=(row==0||row==40)?8:16;
  float f=(row==40)?clamp(retiring?aAnim.w:1.-aAnim.w,0.,1.)*7.:fract(aAnim.y/6.2831853)*float(frames);
  int a=min(int(f),frames-1),b=(row==40)?min(a+1,7):(a+1)%frames;
  vec3 p=texelFetch(motion,ivec2(gl_VertexID,row+a),0).xyz;
  vec3 q=texelFetch(motion,ivec2(gl_VertexID,row+b),0).xyz;
  return mix(p,q,fract(f));
}
`;
