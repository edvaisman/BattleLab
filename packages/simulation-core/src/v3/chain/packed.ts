/** Portable signed-byte command network. Training and live play share exactly
 * the same layout, bounds and conversion to the ordinary Bundle v2 model. */
import { ARMY, COMMAND, parseBundle, type Bundle } from './network.js';

export type LayerName = keyof Bundle['general'];
export const LAYER_ORDER: readonly LayerName[] = [
  'group',
  'groupGate',
  'plan',
  'planGate',
  'input',
  'recurrent',
  'actor',
  'logit',
] as const;

export interface PackedTensorMeta {
  offset: number;
  length: number;
  scale: number;
}

export interface PackedBundleV2 {
  format: 'battlelab-bundle-v2-int8-b64';
  meta: {
    version: 2;
    generalHidden: typeof ARMY;
    commanderHidden: typeof COMMAND;
    generalParams: number;
    commanderParams: number;
    totalParams: number;
    quant: 'per_tensor_sym_int8';
    generation: number;
    stage: string;
  };
  tensors: {
    general: Record<LayerName, PackedTensorMeta>;
    commander: Record<LayerName, PackedTensorMeta>;
  };
  totalBytes: number;
  weightsB64: string;
}

function decodeBase64Int8(s: string, expectedLen: number): Int8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  if (typeof s !== 'string' || s.length !== Math.ceil(expectedLen / 3) * 4) {
    throw new Error('Invalid base64 length for packed bundle');
  }
  const out = new Int8Array(expectedLen);
  let bits = 0;
  let pending = 0;
  let at = 0;
  for (let i = 0; i < s.length; i++) {
    if (i >= Math.ceil((8 * expectedLen) / 6)) {
      if (s[i] !== '=') throw new Error('Invalid base64 padding');
      continue;
    }
    const val = alphabet.indexOf(s[i]);
    if (val < 0) throw new Error('Invalid base64 character');
    pending = (pending << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = pending >> bits;
      pending &= (1 << bits) - 1;
    }
  }
  if (at !== expectedLen || pending !== 0) throw new Error('Corrupt base64 payload');
  return out;
}

export function unpackBundleInt8(raw: unknown): Bundle {
  const packed = raw as PackedBundleV2;
  if (packed?.format !== 'battlelab-bundle-v2-int8-b64' || packed.meta?.version !== 2) {
    throw new Error('Unsupported packed Bundle v2 format');
  }
  const m = packed.meta;
  if (
    m.generalHidden !== ARMY ||
    m.commanderHidden !== COMMAND ||
    m.generalParams !== 32_243 ||
    m.commanderParams !== 13_587 ||
    m.totalParams !== 45_830 ||
    m.quant !== 'per_tensor_sym_int8' ||
    !Number.isSafeInteger(m.generation) ||
    m.generation < 0 ||
    typeof m.stage !== 'string' ||
    !m.stage ||
    packed.totalBytes !== m.totalParams
  )
    throw new Error('Invalid packed policy dimensions or version metadata');
  // Keep the size bound ahead of any allocation and reject overlapping layers.
  const bytes = decodeBase64Int8(packed.weightsB64, packed.totalBytes);
  let offset = 0;
  const decodeRole = (role: 'general' | 'commander'): Bundle['general'] => {
    const out = {} as Bundle['general'];
    for (const name of LAYER_ORDER) {
      const meta = packed.tensors?.[role]?.[name];
      if (
        !meta ||
        !Number.isFinite(meta.scale) ||
        meta.scale <= 0 ||
        meta.offset !== offset ||
        !Number.isSafeInteger(meta.length) ||
        meta.length <= 0 ||
        meta.length > bytes.length - offset
      ) {
        throw new Error(`Invalid tensor meta for ${role}.${name}`);
      }
      const arr = new Array<number>(meta.length);
      for (let i = 0; i < meta.length; i++) {
        arr[i] = bytes[meta.offset + i] * meta.scale;
      }
      offset += meta.length;
      out[name] = arr;
    }
    if (offset !== (role === 'general' ? m.generalParams : m.totalParams))
      throw new Error('Incomplete role payload');
    return out;
  };
  return parseBundle({
    version: 2,
    general: decodeRole('general'),
    commander: decodeRole('commander'),
  });
}
