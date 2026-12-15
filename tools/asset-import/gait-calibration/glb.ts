import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { REQUIRED_CLIPS, type ClipName, type ClipTiming, type LodTier } from './types.js';

export interface ParsedMeshTier {
  name: string;
  vertexCount: number;
  triangleCount: number;
  indices: Uint32Array;
  basePositions: Float32Array; // length = vertexCount * 3
  uvs: Float32Array; // length = vertexCount * 2
  morphDeltas: Float32Array[]; // 32 targets, each length = vertexCount * 3
  /** Pre-packed absolute XYZ positions after IEEE-754 binary16 round-trip, matching HistoricalModels.ts */
  vatHalfFloatPositions: Float32Array[]; // 32 frames, each length = vertexCount * 3
  /** Raw float32 absolute XYZ positions (base + morphDelta) */
  vatFloat32Positions: Float32Array[]; // 32 frames, each length = vertexCount * 3
  maxHalfFloatErrorMetres: number;
}

export interface ParsedGlbAsset {
  sha256: string;
  copyright: string;
  clips: Partial<Record<ClipName, ClipTiming>>;
  availableClipNames: string[];
  tiers: Record<string, ParsedMeshTier>;
}

const f32View = new Float32Array(1);
const u32View = new Uint32Array(f32View.buffer);

/**
 * Exact binary16 encoder matching THREE.DataUtils.toHalfFloat (truncation, clamped to +/-65504).
 */
export function toHalfFloat(val: number): number {
  if (Number.isNaN(val)) return 0x7e00;
  const clamped = Math.max(-65504, Math.min(65504, val));
  f32View[0] = clamped;
  const x = u32View[0];
  const sign = (x >>> 16) & 0x8000;
  const e = ((x >>> 23) & 0xff) - 127;
  const mant = x & 0x007fffff;

  if (e < -27) return sign;
  if (e < -14) {
    return sign | ((0x0400 >>> (-e - 14)) + (mant >>> (-e - 1)));
  }
  if (e <= 15) {
    return sign | (((e + 15) << 10) + (mant >>> 13));
  }
  return sign | 0x7c00;
}

/**
 * Exact IEEE-754 binary16 decoder matching THREE.DataUtils.fromHalfFloat.
 */
export function fromHalfFloat(h: number): number {
  const s = (h & 0x8000) >>> 15;
  const e = (h & 0x7c00) >>> 10;
  const f = h & 0x03ff;
  if (e === 0) {
    return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  }
  if (e === 31) {
    return f ? NaN : s ? -Infinity : Infinity;
  }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

export function quantizeHalfFloat(val: number): number {
  return fromHalfFloat(toHalfFloat(val));
}

export function sha256Buffer(bytes: Buffer | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function sha256File(filePath: string): string {
  return sha256Buffer(readFileSync(filePath));
}

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4';
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfJson {
  asset?: { copyright?: string };
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  meshes: Array<{
    name?: string;
    primitives: Array<{
      attributes: Record<string, number>;
      indices?: number;
      targets?: Array<Record<string, number>>;
    }>;
  }>;
  animations?: Array<{
    name?: string;
    samplers: Array<{ input: number; output: number }>;
  }>;
}

const COMPONENT_SIZE: Record<number, number> = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};

const TYPE_COMPONENTS: Record<GltfAccessor['type'], number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
};

function readAccessorFloat32(json: GltfJson, bin: Buffer, accessorIndex: number): Float32Array {
  const acc = json.accessors[accessorIndex];
  if (!acc) throw new Error(`Missing accessor ${accessorIndex}`);
  if (acc.componentType !== 5126) {
    throw new Error(`Expected FLOAT accessor at ${accessorIndex}, got ${acc.componentType}`);
  }
  const bv = json.bufferViews[acc.bufferView];
  const compCount = TYPE_COMPONENTS[acc.type];
  const byteOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride ?? compCount * 4;
  const out = new Float32Array(acc.count * compCount);
  if (stride === compCount * 4) {
    for (let i = 0; i < acc.count * compCount; i++) {
      out[i] = bin.readFloatLE(byteOffset + i * 4);
    }
  } else {
    for (let i = 0; i < acc.count; i++) {
      const row = byteOffset + i * stride;
      for (let c = 0; c < compCount; c++) {
        out[i * compCount + c] = bin.readFloatLE(row + c * 4);
      }
    }
  }
  return out;
}

function readAccessorIndices(json: GltfJson, bin: Buffer, accessorIndex: number): Uint32Array {
  const acc = json.accessors[accessorIndex];
  if (!acc) throw new Error(`Missing index accessor ${accessorIndex}`);
  const bv = json.bufferViews[acc.bufferView];
  const compSize = COMPONENT_SIZE[acc.componentType];
  const byteOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride ?? compSize;
  const out = new Uint32Array(acc.count);
  for (let i = 0; i < acc.count; i++) {
    const pos = byteOffset + i * stride;
    if (acc.componentType === 5123) out[i] = bin.readUInt16LE(pos);
    else if (acc.componentType === 5125) out[i] = bin.readUInt32LE(pos);
    else if (acc.componentType === 5121) out[i] = bin.readUInt8(pos);
    else throw new Error(`Unsupported index componentType ${acc.componentType}`);
  }
  return out;
}

export function buildVatPositions(
  basePositions: Float32Array,
  morphDeltas: Float32Array[],
): {
  vatFloat32Positions: Float32Array[];
  vatHalfFloatPositions: Float32Array[];
  maxHalfFloatErrorMetres: number;
} {
  const vatFloat32Positions: Float32Array[] = [];
  const vatHalfFloatPositions: Float32Array[] = [];
  let maxHalfFloatErrorMetres = 0;
  for (const delta of morphDeltas) {
    const f32 = new Float32Array(basePositions.length);
    const f16 = new Float32Array(basePositions.length);
    for (let i = 0; i < basePositions.length; i++) {
      const abs = basePositions[i] + delta[i];
      const q = quantizeHalfFloat(abs);
      f32[i] = abs;
      f16[i] = q;
      const err = Math.abs(abs - q);
      if (err > maxHalfFloatErrorMetres) maxHalfFloatErrorMetres = err;
    }
    vatFloat32Positions.push(f32);
    vatHalfFloatPositions.push(f16);
  }
  return { vatFloat32Positions, vatHalfFloatPositions, maxHalfFloatErrorMetres };
}

export function parseGlbBuffer(bytes: Buffer): ParsedGlbAsset {
  if (bytes.length < 28) throw new Error('GLB buffer too small');
  const magic = bytes.toString('ascii', 0, 4);
  const version = bytes.readUInt32LE(4);
  if (magic !== 'glTF' || version !== 2) {
    throw new Error(`Invalid GLB header: magic=${magic}, version=${version}`);
  }
  const jsonLength = bytes.readUInt32LE(12);
  const jsonType = bytes.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error('Expected JSON chunk first in GLB');
  const json: GltfJson = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf-8'));

  const binHeaderOffset = 20 + jsonLength;
  const binLength = bytes.readUInt32LE(binHeaderOffset);
  const binType = bytes.readUInt32LE(binHeaderOffset + 4);
  if (binType !== 0x004e4942) throw new Error('Expected BIN chunk second in GLB');
  const bin = bytes.subarray(binHeaderOffset + 8, binHeaderOffset + 8 + binLength);

  const clips: Partial<Record<ClipName, ClipTiming>> = {};
  const availableClipNames: string[] = [];
  const frameOffsets: Record<ClipName, number> = {
    idle: 0,
    march: 8,
    attack: 16,
    fall: 24,
  };

  for (const anim of json.animations ?? []) {
    const name = anim.name ?? '';
    availableClipNames.push(name);
    if ((REQUIRED_CLIPS as readonly string[]).includes(name)) {
      const clipName = name as ClipName;
      const times = anim.samplers.length > 0 ? readAccessorFloat32(json, bin, anim.samplers[0].input) : new Float32Array();
      const duration = times.length > 0 ? times[times.length - 1] : 0;
      clips[clipName] = {
        name: clipName,
        frameOffset: frameOffsets[clipName],
        frameCount: 8,
        keyframeCount: times.length,
        durationSeconds: Number(duration.toFixed(6)),
        loops: clipName !== 'fall',
      };
    }
  }

  const tiers: Record<string, ParsedMeshTier> = {};
  for (const mesh of json.meshes) {
    const name = mesh.name ?? 'UNNAMED';
    const prim = mesh.primitives[0];
    if (!prim || prim.attributes.POSITION === undefined) continue;
    const basePositions = readAccessorFloat32(json, bin, prim.attributes.POSITION);
    const vertexCount = basePositions.length / 3;
    const uvs =
      prim.attributes.TEXCOORD_0 !== undefined
        ? readAccessorFloat32(json, bin, prim.attributes.TEXCOORD_0)
        : new Float32Array(vertexCount * 2);
    const indices =
      prim.indices !== undefined ? readAccessorIndices(json, bin, prim.indices) : new Uint32Array(0);
    const morphDeltas: Float32Array[] = [];
    for (const target of prim.targets ?? []) {
      if (target.POSITION === undefined) throw new Error(`Morph target missing POSITION in ${name}`);
      morphDeltas.push(readAccessorFloat32(json, bin, target.POSITION));
    }
    const { vatFloat32Positions, vatHalfFloatPositions, maxHalfFloatErrorMetres } = buildVatPositions(
      basePositions,
      morphDeltas,
    );
    tiers[name] = {
      name,
      vertexCount,
      triangleCount: Math.floor(indices.length / 3),
      indices,
      basePositions,
      uvs,
      morphDeltas,
      vatHalfFloatPositions,
      vatFloat32Positions,
      maxHalfFloatErrorMetres,
    };
  }

  return {
    sha256: sha256Buffer(bytes),
    copyright: json.asset?.copyright ?? '',
    clips,
    availableClipNames,
    tiers,
  };
}

export function parseGlbFile(filePath: string): ParsedGlbAsset {
  return parseGlbBuffer(readFileSync(filePath));
}

export function getTierOrThrow(asset: ParsedGlbAsset, tier: LodTier): ParsedMeshTier {
  const mesh = asset.tiers[tier];
  if (!mesh) {
    throw new Error(`Missing mesh tier ${tier}`);
  }
  return mesh;
}
