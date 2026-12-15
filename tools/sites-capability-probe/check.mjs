import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const argument = (name) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
};
const build = path.resolve(argument("--build") ?? path.join(here, ".build"));
const { default: worker } = await import(
  pathToFileURL(path.join(build, "server/index.js"))
);
const protocol = "battlelab-sites-probe/v1";
const checks = [];
async function request(body, route = "/api/simulate", method = "POST") {
  const response = await worker.fetch(
    new Request("https://probe.local" + route, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    }),
  );
  assert.match(response.headers.get("content-type"), /application\/json/);
  return { status: response.status, data: await response.json() };
}
function job(agents, steps, checkpoint) {
  return { protocol, agents, steps, checkpoint, nonce: "local_check" };
}

const info = await request(undefined, "/api/info", "GET");
assert.equal(info.status, 200);
assert.equal(info.data.protocol, protocol);
checks.push("JSON protocol and source metadata");
const start = performance.now();
const first = await request(job(256, 12));
const continued = await request(job(256, 12, first.data.checkpoint));
const reference = await request(job(256, 24));
assert.equal(first.status, 200);
assert.equal(continued.status, 200);
assert.equal(reference.status, 200);
assert.equal(first.data.endTick, 12);
assert.equal(continued.data.startTick, 12);
assert.equal(continued.data.endTick, 24);
assert.equal(continued.data.digest, reference.data.digest);
assert.equal(continued.data.executed, "server");
assert.equal(continued.data.nonce, "local_check");
assert.equal(continued.data.display.length, 256);
checks.push(
  "256-unit real-core checkpoint continuation equals independent 24-tick run",
);
const bigger = await request(job(1024, 2));
assert.equal(bigger.status, 200);
assert.equal(bigger.data.display.length, 1024);
checks.push("1,024-unit bounded route");
for (const bad of [
  job(1000000, 12),
  job(256, 25),
  job(256, -1),
  job(256, 1.2),
  job(256, 1, "{}"),
]) {
  assert.equal((await request(bad)).status, 400);
}
const invalidShape = JSON.parse(first.data.checkpoint);
invalidShape.kinematicsA = { typed: "Float32Array", base64: "" };
assert.equal(
  (await request(job(256, 1, JSON.stringify(invalidShape)))).status,
  400,
);
assert.equal((await request(job(256, 1, "x".repeat(1024 * 1024)))).status, 400);
checks.push("Count/step/checkpoint/schema/request-size bounds");
assert.equal((await request(undefined, "/api/socket", "GET")).status, 426);
checks.push("WebSocket endpoint rejects non-upgrade HTTP");
const html = await (
  await worker.fetch(new Request("https://probe.local/"))
).text();
assert.match(html, /No simulation starts until/);
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);
new Function(script);
checks.push("Embedded client script parses");
const server = await readFile(path.join(build, "server/index.js"), "utf8");
assert.doesNotMatch(server, /from\s*["'](?:node:|three|@battlelab)/);
checks.push("Worker bundle has no external Node/rendering/package imports");
console.log(
  JSON.stringify(
    {
      status: "passed",
      checks,
      localWallMs: Number((performance.now() - start).toFixed(2)),
      sourceCommit: info.data.sourceCommit,
      digest256At24: continued.data.digest,
      checkpointBytes256: continued.data.checkpointUtf8Bytes,
      bundleBytes: Buffer.byteLength(server),
      scope:
        "Local Node execution of built Worker module. Not a deployed Sites, WebSocket, browser or device pass.",
    },
    null,
    2,
  ),
);
