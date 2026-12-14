// Non-cryptographic regression digest. Compare within the same engine, build and runtime.
// Sort object keys and hash typed views as bytes, including signed zeros and float mantissas.
export function digestState(state: unknown): string {
  let a = 2166136261,
    b = 0x9e3779b9;
  const scratch = new DataView(new ArrayBuffer(8));
  const bytes = new Uint8Array(scratch.buffer);
  function feed(byte: number) {
    a = Math.imul(a ^ byte, 16777619);
    b = Math.imul(b ^ byte, 0x85ebca6b);
    b ^= b >>> 13;
  }
  function number(n: number) {
    scratch.setFloat64(0, n, true);
    for (const byte of bytes) feed(byte);
  }
  function string(text: string) {
    number(text.length);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      feed(code & 255);
      feed(code >> 8);
    }
  }
  function visit(value: unknown) {
    if (ArrayBuffer.isView(value)) {
      string(value.constructor.name);
      const data = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      number(data.length);
      for (let i = 0; i < data.length; i++) feed(data[i]);
    } else if (Array.isArray(value)) {
      string('array');
      number(value.length);
      value.forEach(visit);
    } else if (value && typeof value === 'object') {
      string('object');
      const keys = Object.keys(value).sort();
      number(keys.length);
      for (const key of keys) {
        string(key);
        visit((value as Record<string, unknown>)[key]);
      }
    } else {
      string(typeof value);
      if (typeof value === 'number') number(value);
      else string(String(value));
    }
  }
  visit(state);
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}
