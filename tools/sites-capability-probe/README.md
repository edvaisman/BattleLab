# Sites capability probe

A small owner-private infrastructure experiment. The canonical source belongs in this GitHub repository; a Sites project is a release mirror of a pinned GitHub commit. It is not an alternative development branch or a BattleLab release.

## What it does

- Bundles the existing MIT-licensed BattleLab V2.1 headless core. No second combat engine, new AI, external model or third-party asset is added.
- Serves one touch-friendly HTML page and bounded JSON endpoints from one Worker ES module.
- Uses the existing `benchmark_10k` preset scaled to 256 units (default) or 1,024 units. This is a tiny infrastructure diagnostic. It does not close V3 formation-scale acceptance gates.
- A click runs 12 ticks, returns a full checkpoint, resumes another 12 ticks in a separate request, then compares the digest against an independent fresh 24-tick run. Each request reconstructs its own world. No module-global simulation or server session is retained.
- The page draws the server-supplied positions. The simulation core is in the server bundle, not in the client page.
- A separate WebSocket check sends one message of at most 128 characters, echoes it, and closes. The server has a five-second timeout. Failure is reported separately from HTTP success.
- Checks actual browser Worker creation, an empty Wasm module, WebGL2 context creation, WebGPU adapter acquisition, secure context and cross-origin isolation. These are client facilities, not evidence of server GPU access.
- Offers a local checkpoint and downloadable observations. Browser storage and client-carried continuation do not establish durable server storage.

## Bounds and interpretation

Only the two fixed population counts and a fixed seed are allowed. A request advances 1–24 ticks; continuation stops at tick 120. JSON input is capped at 1 MiB, typed-array shapes are checked, and arbitrary scenarios, code and asset URLs are not accepted. There is no background loop or automatic load test. The default click performs three simulation requests plus small capability/info/echo checks.

The checkpoint envelope is a private diagnostic transport, not an authenticated production save format. A durable backend must define checkpoint validation, versioning, authorization and integrity separately. This test deliberately provisions no D1/R2 storage and requests no runtime secrets.

Client round-trip includes network, queuing, computation and serialization. The server's `performance.now()` difference is explicitly only a runtime clock sample: hosted Worker clocks may be coarse or frozen during CPU work. A zero sample is not evidence of free or infinitely fast computation. Do not infer CPU quota, hardware core count or sustained throughput from this microprobe.

An HTTP 200 sign-in or redirect HTML page is rejected by the client because it is not the expected JSON protocol. Success requires a matching request nonce and server execution marker. The digest is calculated by the imported simulation core.

Not established: continuous process lifetime, long-session stability, durable server storage, GPU access/video encoding, many simultaneous players, or real-time group-scale V3 capacity. The owner still performs actual phone/iPad/ChatGPT launch-path and visual checks. A successful Node test or deployment is not that evidence.

## Build and local checks

From the repository root, with the existing frozen dependencies installed:

```bash
node tools/sites-capability-probe/build.mjs --source-commit FULL_GITHUB_COMMIT
node tools/sites-capability-probe/check.mjs
```

The default output is ignored `tools/sites-capability-probe/.build/server/index.js`. `--out ABSOLUTE_DIRECTORY` changes the output directory; pass the same directory to `check.mjs --build ABSOLUTE_DIRECTORY`. The build requires a full 40-character commit and embeds it in `/api/info` and simulation responses. Publish only from clean, reviewed source corresponding to that commit. The local check invokes the exact built Worker module through the standard Request/Response API; it does not start a preview server or perform manual browser work.

The existing Vite build tool bundles the core and HTML into one ESM file with `default.fetch`. No new dependencies are required. Root `pnpm typecheck` also covers the Worker source.

## Bounded hosted HTTP check

`check-hosted.py` makes seven HTTPS requests against the exact private Sites origin: metadata, 256-unit 12+12 and independent 24 ticks, one 1,024-unit two-tick request, one invalid-count rejection and one non-upgrade WebSocket-route check. It follows no redirects and caps response sizes. It reads an **existing platform-provided runtime test credential** through a hidden terminal prompt, never from a command argument or committed file. Do not generate/rotate a credential or broaden Site access merely to run this check. The owner uses normal account access in the browser, not this diagnostic credential.

Save the output of `check.mjs` for the pinned artifact first, then run from the repository root in a terminal:

```bash
python tools/sites-capability-probe/check-hosted.py \
  --url EXACT_PRIVATE_SITE_HTTPS_ORIGIN \
  --source-commit FULL_GITHUB_COMMIT \
  --local-results LOCAL_CHECK_RESULTS_JSON \
  --out SANITIZED_HOSTED_RESULTS_JSON
```

Where the environment requires its own trusted CA, supply `--ca-bundle PATH_TO_CA_BUNDLE`; never disable TLS verification. The script validates that local results identify the same source revision and records the local/hosted digest comparison separately from same-runtime hosted continuation. A scoped HTTP pass does not qualify cross-runtime replay, browser access, WebSocket echo, CPU capacity or uptime. Do not run repeated trials as a load test.

The [15 December evidence](../../docs/research/sites-capability-probe/README.md) records a hosted continuation pass, a local/hosted full-state digest mismatch, and several-second round trips through the automated connection. The deployed source remains pinned to the recorded GitHub commit even when later documentation or verification tooling is added. No republication is required for evidence-only changes.

## Owner-private Sites release handoff

1. Commit all probe source to GitHub. Record the pinned full commit.
2. In a new owner-private Sites checkout, place the built bundle at `dist/server/index.js` and configure `.openai/hosting.json` with the actual returned project ID. Omit the static field; no D1/R2 binding is needed. Preserve the repository source provenance alongside the release artifact.
3. Use the supported Sites source/package/deploy workflow. The parent agent owns registration, credentials, publication and verification. Do not expose credentials or treat a local server as a published Site.
4. Make one bounded private deployment. Verify hosting and any safely accessible backend routes, recording exactly which surface was tested. Do not rotate bypass credentials or expose a private Site publicly just to automate access.
5. The owner opens the URL on the desired device, presses Run, reviews the independent HTTP/WebSocket/browser results, switches apps or reloads, presses Resume, and downloads the report. An external browser is the fallback if the ChatGPT view is restricted.

Return the observation report to GitHub with the tested commit, date, device/browser/launch context, deployment ID and verified limitations. Do not promote Sites to the default BattleLab release destination solely because this diagnostic exists. The project release policy determines that transition when backend assistance is actually used.
