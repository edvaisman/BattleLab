import {
  BattleSimulation,
  FIXED_DT,
  type SimSnapshot,
} from "@battlelab/simulation-core";
import { getPresetById } from "@battlelab/scenario-schema";

declare const __PROBE_HTML__: string;
declare const __SOURCE_COMMIT__: string;
declare const WebSocketPair: new () => {
  0: WebSocket;
  1: WebSocket & { accept(): void };
};

const PROTOCOL = "battlelab-sites-probe/v1";
const SEED = 20261215;
const MAX_BODY = 1024 * 1024;
const MAX_TICK = 120;
const COUNTS = [256, 1024];
const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};
const typed = {
  Float32Array,
  Float64Array,
  Uint32Array,
  Int32Array,
  Uint16Array,
};
type TypedName = keyof typeof typed;

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: HEADERS });
}

function scenario(agents: number) {
  const value = getPresetById("benchmark_10k")!;
  value.id = "sites_probe_" + agents;
  value.name = "Sites capability diagnostic";
  value.description =
    "Scaled V2.1 preset; infrastructure diagnostic, not V3 battle acceptance.";
  value.seed = SEED;
  let assigned = 0;
  for (const formation of value.formations) {
    formation.count = Math.max(
      1,
      Math.floor((formation.count * agents) / 10000),
    );
    assigned += formation.count;
  }
  value.formations[0].count += agents - assigned;
  return value;
}

function encode(snapshot: SimSnapshot): string {
  return JSON.stringify(snapshot, (_key, value) => {
    if (!ArrayBuffer.isView(value)) return value;
    const bytes = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    );
    let binary = "";
    for (let i = 0; i < bytes.length; i++)
      binary += String.fromCharCode(bytes[i]);
    return { typed: value.constructor.name, base64: btoa(binary) };
  });
}

function validateTree(value: unknown, depth = 0): void {
  if (depth > 20)
    throw new RangeError("Checkpoint nesting exceeds the probe limit");
  if (
    typeof value === "number" &&
    (!Number.isFinite(value) || Math.abs(value) > 1e12)
  ) {
    throw new RangeError("Invalid checkpoint number");
  }
  if (typeof value === "string" && value.length > MAX_BODY)
    throw new RangeError("Checkpoint string too long");
  if (ArrayBuffer.isView(value)) {
    for (const number of value as unknown as Iterable<number>) {
      if (!Number.isFinite(number) || Math.abs(number) > 1e12)
        throw new RangeError("Invalid checkpoint array");
    }
  } else if (Array.isArray(value)) {
    if (value.length > 32768) throw new RangeError("Checkpoint array too long");
    for (const child of value) validateTree(child, depth + 1);
  } else if (value && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length > 80)
      throw new RangeError("Checkpoint object too large");
    for (const [key, child] of entries) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        throw new RangeError("Invalid checkpoint key");
      validateTree(child, depth + 1);
    }
  }
}

function decode(text: string, sim: BattleSimulation): SimSnapshot {
  if (text.length > MAX_BODY)
    throw new RangeError("Checkpoint exceeds the probe limit");
  const snapshot = JSON.parse(text, (_key, value) => {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, "typed"))
      return value;
    if (!Object.hasOwn(typed, value.typed) || typeof value.base64 !== "string")
      throw new RangeError("Invalid typed array");
    const binary = atob(value.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const Constructor = typed[value.typed as TypedName];
    if (bytes.byteLength % Constructor.BYTES_PER_ELEMENT)
      throw new RangeError("Invalid array alignment");
    return new Constructor(bytes.buffer);
  }) as SimSnapshot;
  validateTree(snapshot);
  if (
    !Number.isInteger(snapshot.tick) ||
    snapshot.tick < 0 ||
    snapshot.tick > MAX_TICK ||
    Math.abs(snapshot.time - snapshot.tick * FIXED_DT) > 1e-6 ||
    !Number.isInteger(snapshot.projCount) ||
    snapshot.projCount < 0 ||
    snapshot.projCount > 8192 ||
    !Array.isArray(snapshot.formations) ||
    snapshot.formations.length !== sim.formations.length
  ) {
    throw new RangeError("Invalid checkpoint clock or population");
  }
  const template = sim.captureSnapshot();
  const expected = Object.keys(template).sort().join(",");
  if (Object.keys(snapshot).sort().join(",") !== expected)
    throw new RangeError("Invalid checkpoint schema");
  for (const [key, expectedValue] of Object.entries(template)) {
    if (!ArrayBuffer.isView(expectedValue)) continue;
    const actual = snapshot[key as keyof SimSnapshot] as
      | ArrayBufferView
      | undefined;
    const projectileFactor =
      key === "projMeta" ? 4 : key === "projFlags" ? 1 : 3;
    const expectedBytes = key.startsWith("proj")
      ? snapshot.projCount * projectileFactor * 4
      : expectedValue.byteLength;
    if (
      !actual ||
      actual.constructor !== expectedValue.constructor ||
      actual.byteLength !== expectedBytes
    ) {
      throw new RangeError("Checkpoint array shape mismatch: " + key);
    }
  }
  return snapshot;
}

async function body(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new RangeError("JSON body required");
  const reader = request.body?.getReader();
  if (!reader) throw new RangeError("Body required");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new RangeError("Request exceeds 1 MiB");
    }
    chunks.push(next.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const value = JSON.parse(new TextDecoder().decode(bytes));
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new RangeError("Object required");
  return value;
}

async function simulate(request: Request) {
  const input = await body(request);
  const agents = input.agents;
  const steps = input.steps;
  if (
    input.protocol !== PROTOCOL ||
    typeof agents !== "number" ||
    !COUNTS.includes(agents) ||
    typeof steps !== "number" ||
    !Number.isInteger(steps) ||
    steps < 1 ||
    steps > 24 ||
    typeof input.nonce !== "string" ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(input.nonce) ||
    (input.checkpoint !== undefined &&
      input.checkpoint !== null &&
      typeof input.checkpoint !== "string")
  ) {
    throw new RangeError("Invalid probe request");
  }
  const clockStart = performance.now();
  const sim = new BattleSimulation(scenario(agents), false, 0);
  if (typeof input.checkpoint === "string")
    sim.restoreSnapshot(decode(input.checkpoint, sim));
  const startTick = sim.tick;
  if (startTick + steps > MAX_TICK)
    throw new RangeError("Maximum probe continuation is 120 ticks");
  for (let i = 0; i < steps; i++) sim.step(FIXED_DT, false);
  const digest = sim.getStateDigest();
  const checkpoint = encode(sim.captureSnapshot());
  const display = Array.from({ length: agents }, (_, i) => [
    sim.kinematicsA[i * 4],
    sim.kinematicsA[i * 4 + 1],
    sim.identityPacked[i] & 15,
  ]);
  return json({
    protocol: PROTOCOL,
    sourceCommit: __SOURCE_COMMIT__,
    executed: "server",
    nonce: input.nonce,
    agents,
    startTick,
    endTick: sim.tick,
    simulatedSeconds: (sim.tick - startTick) * FIXED_DT,
    digest,
    checkpoint,
    checkpointUtf8Bytes: new TextEncoder().encode(checkpoint).byteLength,
    serverClockDeltaMs: performance.now() - clockStart,
    clockWarning:
      "Runtime clock sample only; may be quantized or frozen during CPU work. Not a CPU-time or capacity measurement.",
    display,
    persistence: "client-carried checkpoint; no server persistence",
  });
}

function socket(request: Request) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket")
    return json({ error: "WebSocket upgrade required" }, 426);
  if (typeof WebSocketPair === "undefined")
    return json(
      { error: "WebSocketPair is not available in this runtime" },
      501,
    );
  const pair = new WebSocketPair();
  pair[1].accept();
  const timer = setTimeout(() => pair[1].close(1000, "Probe timeout"), 5000);
  pair[1].addEventListener("message", (event: MessageEvent) => {
    if (typeof event.data !== "string" || event.data.length > 128) {
      clearTimeout(timer);
      pair[1].close(1009, "Probe message too large");
      return;
    }
    pair[1].send(
      JSON.stringify({
        protocol: PROTOCOL,
        echo: event.data,
        sourceCommit: __SOURCE_COMMIT__,
      }),
    );
    clearTimeout(timer);
    pair[1].close(1000, "Single echo complete");
  });
  pair[1].addEventListener("close", () => clearTimeout(timer));
  pair[1].addEventListener("error", () => clearTimeout(timer));
  return new Response(null, {
    status: 101,
    webSocket: pair[0],
  } as ResponseInit & { webSocket: WebSocket });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    try {
      if (path === "/" && request.method === "GET") {
        return new Response(__PROBE_HTML__, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
          },
        });
      }
      if (path === "/api/info" && request.method === "GET")
        return json({
          protocol: PROTOCOL,
          sourceCommit: __SOURCE_COMMIT__,
          counts: COUNTS,
          maxStepsPerRequest: 24,
          maxTick: MAX_TICK,
          maxBodyBytes: MAX_BODY,
          core: "BattleLab V2.1 headless simulation",
          persistence: "None; checkpoints are carried by the browser",
          unverified: [
            "continuous server lifetime",
            "server GPU/video encoding",
            "durable storage",
            "V3 group-scale capacity",
            "phone/iPad performance",
          ],
        });
      if (path === "/api/simulate" && request.method === "POST")
        return await simulate(request);
      if (path === "/api/socket" && request.method === "GET")
        return socket(request);
      return json(
        { protocol: PROTOCOL, error: "Route or method not supported" },
        404,
      );
    } catch (error) {
      return json(
        {
          protocol: PROTOCOL,
          error: error instanceof Error ? error.message : "Probe failed",
        },
        400,
      );
    }
  },
};
