import * as THREE from 'three';
import type { UnitTypeId } from '@battlelab/scenario-schema';
import { articulation, buildUnitGeometry } from './ProceduralUnitGeometry.js';
import type { Model } from './HistoricalModels.js';

// One offscreen draw samples four poses of each clip from 32 directions. Each
// row is an elevation/azimuth pair. Columns are idle, march, attack and fall.
// The target stays local to the renderer. No extra model or image download.
const TILE = 24;
const WIDTH = TILE * 16;
const HEIGHT = TILE * 32;
const axes = `
  const float yawStep = 0.7853981634;
  const float pitchStep = 0.5235987756;
  const vec2 tiles = vec2(16., 32.);
  uniform float centerY;
  uniform float span;
`;
const bakeVertex =
  axes +
  `
  #ifdef IMPORTED
    uniform highp sampler2D motion;
  #else
    attribute float aPartId;
    attribute float aTintMask;
    attribute vec3 color;
    uniform float uIsMounted;
    ${articulation}
  #endif
  varying vec2 surface;
  varying vec4 paint;
  varying vec2 local;
  varying float light;
  void main() {
    int col = gl_InstanceID % 16;
    int row = gl_InstanceID / 16;
    int pose = col % 4;
    int clip = col / 4;
    float fall = float(pose) / 3.;
    #ifdef IMPORTED
      int frame = clip * 8 + (clip == 3 ? int(7. * fall + .5) : 2 * pose);
      #ifdef RIDING
        frame=clip==0?2*pose:clip==1?8+4*pose:clip==2?24+4*pose:40+int(7.*fall+.5);
      #endif
      vec3 p = texelFetch(motion, ivec2(gl_VertexID, frame), 0).xyz;
      surface = uv;
    #else
      vec4 anim = vec4(clip == 2 ? 3 : clip, float(pose) * 1.570796327, 1., clip == 3 ? fall : 0.);
      vec3 p = articulate(position, anim);
      paint = vec4(color, 1. - aTintMask);
    #endif
    p.y -= centerY;
    float yaw = float(row % 8) * yawStep;
    float pitch = float(row / 8) * pitchStep;
    vec3 right = vec3(cos(yaw), 0., -sin(yaw));
    vec3 eye = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
    local = vec2(dot(p,right), dot(p,cross(eye,right))) / span;
    vec2 atlas = (vec2(col,row) + local + .5) / tiles;
    gl_Position = vec4(2. * atlas - 1., -dot(p,eye) / span, 1.);
    light = .58 + .48 * max(0., dot(normal, vec3(.45,.81,.37)));
  }
`;
const bakeFragment = `
  uniform sampler2D cloth;
  #ifdef RIDING
  uniform sampler2D mane;
  #endif
  varying vec2 surface;
  varying vec4 paint;
  varying vec2 local;
  varying float light;
  void main() {
    if (max(abs(local.x),abs(local.y)) > .475) discard;
    #ifdef IMPORTED
      vec4 base = texture2D(cloth, surface);
      #ifdef RIDING
      if(surface.x<0.){
        base=texture2D(mane,surface+vec2(2.,0.));
        if(base.a<.45)discard;
        base.a=1.;
      }
      #endif
      float mask = dot(base.rgb, vec3(.3,.55,.15));
    #else
      vec4 base = paint;
      float mask = 1.;
    #endif
    // Keep two neutral paint channels, a separate team mask and coverage.
    // Mipmap filtering averages the channels without baking in either side.
    gl_FragColor = vec4(vec3(base.r * base.a, mask * (1.-base.a), base.b * base.a) * light, 1.);
  }
`;

const viewVertex =
  axes +
  `
  #include <fog_pars_vertex>
  attribute vec4 aPose;
  attribute vec4 aAnim;
  attribute vec4 aTeamTint;
  varying vec4 frameUV;
  varying vec3 tint;
  varying float blend;
  void main() {
    vec3 center = aPose.xyz + vec3(0.,centerY,0.);
    vec3 eye = normalize(cameraPosition - center);
    vec3 right = length(eye.xz) < .0001 ? vec3(1.,0.,0.) : normalize(vec3(eye.z,0.,-eye.x));
    vec3 up = cross(eye,right);
    float yaw = atan(-right.z,right.x) - aPose.w;
    float row = mod(floor(yaw / yawStep + .5),8.) + 8. * clamp(floor(asin(clamp(eye.y,-1.,1.)) / pitchStep + .5),0.,3.);
    bool falling = aAnim.x == 7.;
    bool walking = (aAnim.x > .5 && aAnim.x < 2.5) || aAnim.x > 5.5;
    float clip = falling ? 12. : (walking ? 4. : (aAnim.x > 2.5 ? 8. : 0.));
    #ifdef RIDING
      if(aAnim.x==2.||aAnim.x==6.)clip=8.;
    #endif
    float pose = falling ? clamp(aAnim.w,0.,1.) * 3. : fract(aAnim.y / 6.2831853) * 4.;
    if (aAnim.w < 0.) pose = -aAnim.w * 4.;
    float next = falling ? min(floor(pose)+1.,3.) : mod(floor(pose)+1.,4.);
    blend = fract(pose);
    frameUV.xy = (uv + vec2(clip + floor(pose),row)) / tiles;
    frameUV.zw = (uv + vec2(clip + next,row)) / tiles;
    tint = aTeamTint.rgb * aTeamTint.a;
    vec4 mvPosition = viewMatrix * vec4(center + span * (position.x * right + position.y * up),1.);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const viewFragment = `
  #include <fog_pars_fragment>
  uniform sampler2D atlas;
  uniform float overview;
  varying vec4 frameUV;
  varying vec3 tint;
  varying float blend;
  void main() {
    // Cap minification before a mip level starts averaging unrelated poses.
    vec2 texel = frameUV.xy * vec2(${WIDTH}.,${HEIGHT}.);
    float lod = clamp(log2(max(length(dFdx(texel)),length(dFdy(texel)))),0.,2.);
    vec4 sprite = mix(textureLod(atlas, frameUV.xy, lod), textureLod(atlas, frameUV.zw, lod), blend);
    if (sprite.a < .19) discard;
    vec3 color = vec3(sprite.r, mix(sprite.r,sprite.b,.46), sprite.b) + sprite.g * tint;
    // Make a mostly neutral helmet or shoulder retain some team pigment
    // when the entire unit is only a couple of pixels high.
    color /= sprite.a;
    color = mix(color, tint * (0.84 + dot(color,vec3(.25,.5,.25))), .52 * overview);
    gl_FragColor = vec4(color, min(1., sprite.a*(1.4+.35*overview)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class Impostor {
  private target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  private dimensions;
  ready = false;
  constructor(
    private unit: UnitTypeId,
    private model?: Model,
  ) {
    const large = unit === 'cavalry' || unit === 'siege_onager';
    this.dimensions = { centerY: { value: large ? 1.4 : 0.95 }, span: { value: large ? 5.6 : 4.2 } };
  }
  material() {
    return new THREE.ShaderMaterial({
      vertexShader: viewVertex,
      defines: this.model?.hair ? { RIDING: 1 } : {},
      fragmentShader: viewFragment,
      fog: true,
      alphaToCoverage: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        ...this.dimensions,
        atlas: { value: this.target.texture },
        overview: { value: 0 },
      },
    });
  }
  prepare(renderer: THREE.WebGLRenderer) {
    if (this.ready) return;
    const source = this.model?.geometry.clone() ?? buildUnitGeometry(this.unit);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(source.index);
    for (const [key, attr] of Object.entries(source.attributes)) geometry.setAttribute(key, attr);
    geometry.instanceCount = 16 * 32;
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      defines: this.model?.hair ? { IMPORTED: 1, RIDING: 1 } : this.model ? { IMPORTED: 1 } : {},
      uniforms: {
        ...this.dimensions,
        motion: { value: this.model?.motion },
        cloth: { value: this.model?.atlas },
        mane: { value: this.model?.hair },
        uIsMounted: { value: this.unit === 'cavalry' ? 1 : 0 },
      },
      vertexShader: bakeVertex,
      fragmentShader: bakeFragment,
    });
    const batch = new THREE.Mesh(geometry, material);
    batch.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(batch);
    const previous = renderer.getRenderTarget();
    const clearColor = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    try {
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0, 0);
      renderer.render(scene, new THREE.Camera());
      this.ready = true;
    } finally {
      renderer.setRenderTarget(previous);
      renderer.setClearColor(clearColor, alpha);
      material.dispose();
      geometry.dispose();
      source.dispose();
    }
  }
  dispose() {
    this.target.dispose();
  }
}
