/**
 * Checkpoint serialization, quantization, integrity validation, and
 * save/restart recovery verification for Delivery 56.
 *
 * Supports two formats:
 *   1. `battlelab-star-gru-int8-b64-v1` (per-tensor symmetric int8, runtime-ready)
 *   2. `battlelab-d56-fp32-train-v1` (bit-exact FP32 + Adam moments + RNG state)
 */
import { createHash } from 'node:crypto';
import {
  CONTEXT_TOTAL_DIM,
  GROUP_DIM,
  PLAN_DIM,
  StarGruModel,
  TENSOR_ORDER,
} from './architecture.js';
import type {
  Fp32TrainingCheckpoint,
  Int8PackedCheckpoint,
  StarTensorName,
} from './types.js';

function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function float32ToBase64(arr: Float32Array): string {
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64');
}

function base64ToFloat32(b64: string, expectedLength: number): Float32Array {
  const buf = Buffer.from(b64, 'base64');
  if (buf.byteLength !== expectedLength * 4) {
    throw new Error(
      `Invalid FP32 payload length: got ${buf.byteLength} bytes, expected ${expectedLength * 4}`,
    );
  }
  const out = new Float32Array(expectedLength);
  new Uint8Array(out.buffer).set(buf);
  return out;
}

export function packInt8Checkpoint(model: StarGruModel): Int8PackedCheckpoint {
  const n = model.layout.totalParams;
  const bytes = new Int8Array(n);
  const tensors = {} as Int8PackedCheckpoint['tensors'];

  for (const name of TENSOR_ORDER) {
    const d = model.layout.descriptors[name];
    const src = model.views[name];
    let maxAbs = 0;
    for (let i = 0; i < src.length; i++) {
      const a = Math.abs(src[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs > 0 ? Math.min(1, maxAbs / 127) : 1 / 127;
    const inv = 1 / scale;
    for (let i = 0; i < src.length; i++) {
      const q = Math.round(src[i] * inv);
      bytes[d.offset + i] = Math.max(-127, Math.min(127, q));
    }
    tensors[name] = {
      shape: [...d.shape],
      offset: d.offset,
      length: d.length,
      scale,
    };
  }

  const weightsB64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  const payload: Omit<Int8PackedCheckpoint, 'sha256'> = {
    format: 'battlelab-star-gru-int8-b64-v1',
    meta: {
      H: model.layout.hiddenSize,
      A: model.layout.actorHiddenSize,
      C: CONTEXT_TOTAL_DIM,
      G: GROUP_DIM,
      P: PLAN_DIM,
      num_params: n,
      quant: 'per_tensor_sym_int8',
      scaleId: model.spec.id,
    },
    tensors,
    tensorOrder: [...TENSOR_ORDER] as StarTensorName[],
    totalBytes: n,
    weightsB64,
  };

  return {
    ...payload,
    sha256: sha256Hex(JSON.stringify(payload)),
  };
}

export function unpackInt8Checkpoint(ckpt: Int8PackedCheckpoint): StarGruModel {
  if (ckpt.format !== 'battlelab-star-gru-int8-b64-v1') {
    throw new Error(`Unsupported checkpoint format: ${ckpt.format}`);
  }
  const { sha256, ...rest } = ckpt;
  const computed = sha256Hex(JSON.stringify(rest));
  if (computed !== sha256) {
    throw new Error(`Int8 checkpoint integrity check failed: expected ${sha256}, got ${computed}`);
  }

  const model = new StarGruModel(ckpt.meta.scaleId);
  const raw = Buffer.from(ckpt.weightsB64, 'base64');
  if (raw.byteLength !== model.layout.totalParams) {
    throw new Error(`Int8 payload size mismatch: got ${raw.byteLength}, expected ${model.layout.totalParams}`);
  }
  const qBytes = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength);

  for (const name of TENSOR_ORDER) {
    const t = ckpt.tensors[name];
    const dst = model.views[name];
    for (let i = 0; i < t.length; i++) {
      const q = qBytes[t.offset + i];
      if (q === -128) throw new Error(`Forbidden int8 value -128 in tensor ${name}`);
      dst[i] = q * t.scale;
    }
  }
  return model;
}

export function serializedByteLength(obj: unknown): number {
  return Buffer.byteLength(JSON.stringify(obj), 'utf8');
}

export function packFp32TrainingCheckpoint(
  model: StarGruModel,
  adamM: Float32Array,
  adamV: Float32Array,
  step: number,
  rngState: number,
  learningRate: number,
): Fp32TrainingCheckpoint {
  const payload: Omit<Fp32TrainingCheckpoint, 'sha256'> = {
    format: 'battlelab-d56-fp32-train-v1',
    scaleId: model.spec.id,
    hiddenSize: model.layout.hiddenSize,
    paramCount: model.layout.totalParams,
    step,
    rngState: rngState >>> 0,
    learningRate,
    weightsB64: float32ToBase64(model.params),
    adamMB64: float32ToBase64(adamM),
    adamVB64: float32ToBase64(adamV),
  };
  return {
    ...payload,
    sha256: sha256Hex(JSON.stringify(payload)),
  };
}

export function unpackFp32TrainingCheckpoint(ckpt: Fp32TrainingCheckpoint): {
  model: StarGruModel;
  adamM: Float32Array;
  adamV: Float32Array;
  step: number;
  rngState: number;
  learningRate: number;
} {
  if (ckpt.format !== 'battlelab-d56-fp32-train-v1') {
    throw new Error(`Unsupported FP32 training checkpoint format: ${ckpt.format}`);
  }
  const { sha256, ...rest } = ckpt;
  const computed = sha256Hex(JSON.stringify(rest));
  if (computed !== sha256) {
    throw new Error(`FP32 checkpoint integrity check failed: expected ${sha256}, got ${computed}`);
  }
  const params = base64ToFloat32(ckpt.weightsB64, ckpt.paramCount);
  const adamM = base64ToFloat32(ckpt.adamMB64, ckpt.paramCount);
  const adamV = base64ToFloat32(ckpt.adamVB64, ckpt.paramCount);
  const model = new StarGruModel(ckpt.scaleId, params);
  return {
    model,
    adamM,
    adamV,
    step: ckpt.step,
    rngState: ckpt.rngState,
    learningRate: ckpt.learningRate,
  };
}
