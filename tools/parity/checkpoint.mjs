// Observe an actual browser save and preserve typed arrays during transport.
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';

export async function checkpoint(page, tick, after = 0) {
  // A seek and a portable replay can reach exactly the same tick while
  // inspecting different groups. A pause can also write another entry after
  // our last read. Wait for the save requested here, not an older same-tick one.
  const requested = await page.evaluate(() => {
    const start = Date.now();
    window.dispatchEvent(new Event('pagehide'));
    return start;
  });
  // The write request and the rendered frame arrive independently.
  const saved = await page.evaluateHandle(
    async ({ tick, after }) => {
      const get = () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('battlelab-recovery', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const query = db.transaction('sessions').objectStore('sessions').getAll();
            query.onerror = () => reject(query.error);
            query.onsuccess = () => {
              db.close();
              resolve(query.result.find((e) => e.written > after && e.snapshot.tick === tick));
            };
          };
        });
      const until = performance.now() + 30000;
      do {
        const data = await get();
        if (data) return data;
        await new Promise(requestAnimationFrame);
      } while (performance.now() < until);
      throw Error('Checkpoint was not written at tick ' + tick);
    },
    { tick, after: Math.max(after, requested - 1) },
  );
  // Transport typed views with their exact bytes, including signed zero.
  const raw = await saved.evaluate((entry) =>
    JSON.stringify(entry, (_, v) => {
      if (v === undefined) return { $undefined: true };
      if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)))
        return { $number: Object.is(v, -0) ? '-0' : String(v) };
      if (!ArrayBuffer.isView(v)) return v;
      const data = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      let s = '';
      for (let k = 0; k < data.length; k += 16384) s += String.fromCharCode(...data.subarray(k, k + 16384));
      return { $typed: v.constructor.name, bytes: btoa(s) };
    }),
  );
  await saved.dispose();
  const views = {
    Float64Array,
    Float32Array,
    Uint32Array,
    Uint16Array,
    Uint8Array,
    Int32Array,
    Int16Array,
    Int8Array,
    Uint8ClampedArray,
  };
  function decode(v) {
    if (!v || typeof v !== 'object') return v;
    if (v.$undefined) return undefined;
    if (v.$number) return Number(v.$number);
    if (v.$typed) {
      assert.ok(Object.hasOwn(views, v.$typed));
      return new views[v.$typed](Uint8Array.from(Buffer.from(v.bytes, 'base64')).buffer);
    }
    for (const k of Object.keys(v)) v[k] = decode(v[k]);
    return v;
  }
  const { written, scenario, snapshot, ui, fingerprint, format } = decode(JSON.parse(raw));
  assert.equal(digestState({ written, scenario, snapshot, ui, format }), fingerprint, 'checkpoint integrity');
  return { written, scenario, ui, snapshot, digest: digestState(snapshot) };
}

export function equalState(a, b, where) {
  if (a.digest === b.digest) return;
  const keys = Object.keys(a.snapshot).filter(
    (k) => digestState(a.snapshot[k]) !== digestState(b.snapshot[k]),
  );
  assert.fail(
    where + ' tick ' + a.snapshot.tick + ' ' + a.digest + ' vs ' + b.digest + ' changed ' + keys.join(', '),
  );
}
