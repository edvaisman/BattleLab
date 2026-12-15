import { BattleSimulation, digestState, type SimSnapshot } from '@battlelab/simulation-core';
import { createMission, type MissionId } from '@battlelab/scenario-schema';

// Trusted fixtures in an automated test only. There is no snapshot importer in the app.
// Preserve signed zero, missing values and exact typed-array bytes across Playwright.
const types = {
  Float32Array,
  Float64Array,
  Uint32Array,
  Uint16Array,
  Uint8Array,
  Int32Array,
  Int16Array,
  Int8Array,
};
function encode(v: unknown): unknown {
  if (ArrayBuffer.isView(v)) {
    const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { type: v.constructor.name, value: btoa(s) };
  }
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object')
    return { type: 'record', value: Object.entries(v).map(([k, x]) => [k, encode(x)]) };
  if (v === undefined) return { type: 'missing' };
  if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)))
    return { type: 'number', value: Object.is(v, -0) ? '-0' : String(v) };
  return v;
}
function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (!v || typeof v !== 'object') return v;
  const { type, value } = v as { type: string; value: unknown };
  if (type === 'record')
    return Object.fromEntries((value as [string, unknown][]).map(([k, x]) => [k, decode(x)]));
  if (type === 'missing') return undefined;
  if (type === 'number') return Number(value);
  if (!Object.hasOwn(types, type)) throw Error('unexpected array type');
  const bytes = Uint8Array.from(atob(String(value)), (c) => c.charCodeAt(0));
  return new types[type as keyof typeof types](bytes.buffer);
}
function setup(id: MissionId) {
  const s = createMission(id);
  if (id === 'court') {
    s.mission!.opening = 'switch';
    s.mission!.orders = [
      { group: s.formations[1].id, tick: 192, order: 'hold' },
      { group: s.formations[1].id, tick: 304, order: 'release' },
    ];
  }
  return s;
}

export interface TestPoint {
  id: MissionId;
  ticks: number[];
  cut?: number;
  detail?: boolean;
}
export function samples({ id, ticks, cut, detail }: TestPoint, checkpoint = '') {
  const w = new BattleSimulation(setup(id), !!checkpoint);
  if (checkpoint) w.resumeMission(decode(JSON.parse(checkpoint)) as SimSnapshot);
  const start = w.tick;
  let packet = '';
  const points = ticks
    .filter((t) => t >= start)
    .map((t) => {
      while (w.tick < t && w.winnerArmyId < 0) w.step();
      if (w.tick !== t) throw Error(id + ' ended before tick ' + t + ' at ' + w.tick);
      const snapshot = w.captureSnapshot();
      if (!checkpoint && t === cut) packet = JSON.stringify(encode(snapshot));
      const layers = Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, digestState(v)]));
      return {
        tick: w.tick,
        digest: w.getStateDigest(),
        markerCount: w.projCount,
        layers,
        snapshot: detail
          ? JSON.parse(
              JSON.stringify(snapshot, (_, v) =>
                ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : Object.is(v, -0) ? '-0' : v,
              ),
            )
          : null,
      };
    });
  return { points, packet };
}
