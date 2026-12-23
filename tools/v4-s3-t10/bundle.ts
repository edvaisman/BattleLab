/**
 * V4 Build III · Team 10: Reloadable int8 bundle & variant wrappers
 * compatible with packages/simulation-core/src/v3/chain/network.ts (Bundle v2).
 *
 * Zero process.env flags. Never alters existing V2/V3 defaults.
 */
import { digestState } from '../../packages/simulation-core/src/digest.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import {
  ARMY,
  COMMAND,
  infer,
  initial,
  parseBundle,
  type Bundle,
} from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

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

export function countBundleParams(bundle: Bundle): { general: number; commander: number; total: number } {
  const sum = (layers: Bundle['general']) => LAYER_ORDER.reduce((acc, k) => acc + layers[k].length, 0);
  const general = sum(bundle.general);
  const commander = sum(bundle.commander);
  return { general, commander, total: general + commander };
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

function encodeBase64Int8(data: Int8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < data.length; i += 3) {
    const b0 = data[i] & 0xff;
    const has1 = i + 1 < data.length;
    const has2 = i + 2 < data.length;
    const b1 = has1 ? data[i + 1] & 0xff : 0;
    const b2 = has2 ? data[i + 2] & 0xff : 0;
    out += alphabet[b0 >> 2];
    out += alphabet[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += has1 ? alphabet[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += has2 ? alphabet[b2 & 0x3f] : '=';
  }
  return out;
}

export function packBundleInt8(bundle: Bundle, generation = 0, stage = 'selfplay'): PackedBundleV2 {
  const valid = parseBundle(bundle);
  const counts = countBundleParams(valid);
  const bytes = new Int8Array(counts.total);
  const tensors = {
    general: {} as Record<LayerName, PackedTensorMeta>,
    commander: {} as Record<LayerName, PackedTensorMeta>,
  };
  let offset = 0;
  for (const role of ['general', 'commander'] as const) {
    for (const name of LAYER_ORDER) {
      const arr = valid[role][name];
      let maxAbs = 0;
      for (let i = 0; i < arr.length; i++) {
        const v = Math.abs(arr[i]);
        if (v > maxAbs) maxAbs = v;
      }
      const scale = maxAbs > 0 ? maxAbs / 127 : 1e-6;
      for (let i = 0; i < arr.length; i++) {
        const q = Math.max(-127, Math.min(127, Math.round(arr[i] / scale)));
        bytes[offset + i] = q;
      }
      tensors[role][name] = { offset, length: arr.length, scale };
      offset += arr.length;
    }
  }
  return {
    format: 'battlelab-bundle-v2-int8-b64',
    meta: {
      version: 2,
      generalHidden: ARMY,
      commanderHidden: COMMAND,
      generalParams: counts.general,
      commanderParams: counts.commander,
      totalParams: counts.total,
      quant: 'per_tensor_sym_int8',
      generation,
      stage,
    },
    tensors,
    totalBytes: counts.total,
    weightsB64: encodeBase64Int8(bytes),
  };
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

export function loadAnyBundle(raw: unknown): Bundle {
  const obj = raw as { format?: string; version?: number };
  if (obj?.format === 'battlelab-bundle-v2-int8-b64') return unpackBundleInt8(raw);
  return parseBundle(raw);
}

export type VariantName = 'general_only' | 'commander_only' | 'paired' | 'no_memory';

/**
 * Build a Council for one of the 4 Team-10 comparison variants:
 * - general_only: trained general + base/frozen commander (with memory)
 * - commander_only: base/frozen general + trained commander (with memory)
 * - paired: trained general + trained commander (with memory)
 * - no_memory: trained general + trained commander, recurrent state reset to zeros every decision
 */
export function buildVariantCouncil(
  trained: Bundle,
  base: Bundle,
  variant: VariantName,
  tag?: string,
): Council {
  const validTrained = parseBundle(trained);
  const validBase = parseBundle(base);
  const effective: Bundle =
    variant === 'general_only'
      ? { version: 2, general: validTrained.general, commander: validBase.commander }
      : variant === 'commander_only'
        ? { version: 2, general: validBase.general, commander: validTrained.commander }
        : validTrained;
  const resetMemory = variant === 'no_memory';
  const fp = `t10-${variant}-${tag ?? digestState(effective).slice(0, 12)}`;
  return {
    fingerprint: fp,
    pick(b, slot, duty, units, options, previous) {
      const obs = observe(b, slot, duty, units, options);
      const mem = resetMemory ? initial(slot) : (previous ?? initial(slot));
      const res = infer(effective, slot, obs, mem);
      return {
        logits: res.logits,
        memory: resetMemory ? initial(slot) : res.memory,
        index: res.logits.indexOf(Math.max(...res.logits)),
      };
    },
  };
}

/** Prior reweighting baseline: scales option logits with a scripted prior blend (no weight changes). */
export function buildPriorReweightCouncil(base: Bundle, scriptedWeight = 0.25): Council {
  const validBase = parseBundle(base);
  return {
    fingerprint: `t10-prior-reweight-${scriptedWeight}`,
    pick(b, slot, duty, units, options, previous) {
      const obs = observe(b, slot, duty, units, options);
      const nn = infer(validBase, slot, obs, previous ?? initial(slot));
      const sc = scripted.pick(b, slot, duty, units, options, previous);
      const logits = nn.logits.map((v, i) => (1 - scriptedWeight) * v + scriptedWeight * sc.logits[i]);
      return {
        logits,
        memory: nn.memory,
        index: logits.indexOf(Math.max(...logits)),
      };
    },
  };
}
