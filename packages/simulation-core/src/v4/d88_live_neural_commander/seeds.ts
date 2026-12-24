export const D88_SEED_MIN = 156_000_000;
export const D88_SEED_MAX = 156_999_999;
export const D88_DEV_SEED_MIN = 156_000_000;
export const D88_DEV_SEED_MAX = 156_849_999;
export const D88_SEALED_SEED_MIN = 156_850_000;
export const D88_SEALED_SEED_MAX = 156_999_999;

export const D88_DEV_SEEDS: readonly number[] = [
  156_010_103,
  156_123_407,
  156_245_719,
];

export const D88_SEALED_SEEDS: readonly number[] = [
  156_851_021,
  156_913_547,
  156_978_803,
];

export const D88_DEFAULT_THEATERS = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
] as const;

export const D88_DEFAULT_COMMANDERS = [
  'attention_memory_trained',
  'distilled_45k_trained',
  'rules_baseline',
] as const;

export function assertD88SeedInSplit(seed: number, split: 'dev' | 'sealed'): void {
  if (!Number.isInteger(seed) || seed < D88_SEED_MIN || seed > D88_SEED_MAX) {
    throw new Error(`D88 seed ${seed} outside allowed range [${D88_SEED_MIN}, ${D88_SEED_MAX}]`);
  }
  if (split === 'dev' && seed > D88_DEV_SEED_MAX) {
    throw new Error(`D88 dev seed ${seed} enters sealed range >= ${D88_SEALED_SEED_MIN}`);
  }
  if (split === 'sealed' && seed < D88_SEALED_SEED_MIN) {
    throw new Error(`D88 sealed seed ${seed} is below sealed range >= ${D88_SEALED_SEED_MIN}`);
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}
