# Private Sites capability probe

**Authorized and published 15 December 2026.** This is one bounded, owner-private feasibility experiment under the [cloud-assist/release policy](../../architecture/v3-cloud-assist-and-release-policy.md), not a BattleLab game release or a reason to move ordinary development/publication to Sites.

**Open the private probe:** [BattleLab backend capability probe](https://battlelab-backend-capability-probe.edvaisman.chatgpt.site).

## Result and decision

The deployed backend ran the existing BattleLab V2.1 headless simulation and resumed a client-carried checkpoint across separate requests. Two 12-tick requests produced the same hosted full-state digest as one independent 24-tick request. This establishes useful, bounded remote calculation through the published Site.

The owner subsequently reported that the probe worked within ChatGPT except for the download button; switching to Chrome allowed export. The [uploaded device report](owner-device-report-2026-12-15.json) records successful 256-unit calculations, matching hosted checkpoint continuation, a further resume and a verified WebSocket echo. It provides substantially better owner-path latency evidence: 58.1 ms for metadata and 155.6–706.6 ms for calculations, compared with the earlier automated connection's 3.09–6.31 seconds. These are different test paths and small samples; they do not isolate CPU time or establish sustained streaming capacity.

The hosted 24-tick digest still differs from the local Node digest despite the same pinned bundle. Exact cross-runtime reproducibility remains unqualified. The owner report reproduces the earlier hosted digest, not a local browser simulation. The digest alone does not show which fields differ, why, or whether there is a meaningful difference in battle outcomes.

Keep ordinary game releases on GitHub. Continue prioritizing a bounded cloud job with recorded-state playback before live state streaming. A recorded viewer can display authoritative server observations without recomputing a matching trajectory. Do not claim seamless server-to-local simulation takeover until checkpoint transfer and subsequent evolution have been tested under the chosen numerical and authority rules.

## What was tested

| Check                         | Observed result                                                                                              | What it establishes                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Private publication | One deployment succeeded; owner-only audience confirmed | Publication evidence; owner launch observations are recorded separately below |
| Pinned source                 | Responses identified GitHub commit `e0bdcd9994b7a2aa9991787bf988ba4d95b3659b` and the expected JSON protocol | The bounded endpoint reported the intended revision; deployment provenance records the bundle hash                         |
| Hosted 256-unit calculation   | First 12 ticks, checkpoint resume to tick 24, and independent 24 ticks all returned valid server responses   | Actual core execution and same-runtime request continuation                                                                |
| Same-runtime digest           | Resumed and independent hosted runs both produced `10bd45e17d8b983d`                                         | This short hosted calculation was repeatable across the tested request paths                                               |
| Local/hosted comparison       | Local `ab3b1779d4ca1c70` versus hosted `10bd45e17d8b983d`; checkpoint sizes 65,744 versus 65,750 bytes       | Full state was not byte-identical across these two runtime executions; cause and field-level differences remain unisolated |
| Hosted 1,024-unit calculation | One two-tick request succeeded                                                                               | A larger bounded request works; no sustained capacity or real-time scale claim                                             |
| Input bounds                  | Unsupported population rejected with HTTP 400; broader schema/size checks passed locally                     | The tested bounds are enforced on their stated surfaces                                                                    |
| WebSocket route | Automated plain HTTP request rejected with 426; owner report later verified a connection and echo in 142.4 ms | Upgrade requirement and one successful echo; sustained streaming remains untested |
| Browser/device capabilities | Owner device reported Worker, empty-Wasm validation, WebGL2 context and WebGPU adapter success | Basic feature availability in the reported context; iPad/desktop and game-scale performance remain untested |

The initial automated run made exactly seven hosted HTTP requests, of which four advanced simulations. The test used an existing platform-provided private runtime credential; it did not open the Site to public access, rotate credentials, provision storage or run a background simulation. The owner uses normal account access and does not need that test credential.

The server reported zero milliseconds for its runtime-clock deltas. Hosted clocks can be coarse or frozen during CPU execution, so those values are not evidence of zero computational cost. Network/authentication/routing/queuing and computation were not isolated. No FPS, CPU quota, core count, server GPU access, sustained throughput or subscription-wide capacity was measured.

## Owner device report — 15 December 2026

The owner supplied [this original JSON report](owner-device-report-2026-12-15.json), recorded at `2026-12-15T13:29:52.459Z`, and reported: “Only thing that didn't work from within chatgpt was download button. Switched to chrome and downloaded.”

**Provenance:** label this “owner device report, exported via Chrome; owner reports other functions worked inside ChatGPT.” The JSON's `launchContext` is a placeholder, and its Chrome-style user agent does not distinguish an embedded launch from an external Chrome tab. It does not separately instrument both contexts. Exact device model/OS were not recorded; do not treat the user agent's Android version token as a verified OS measurement.

| Observation | Result | Scope |
| --- | --- | --- |
| Source and calculation | Four 256-unit calculation responses identify the pinned source; no report error | No owner 1,024-unit run or full battle is in this file |
| Checkpoint continuity | 12+12 and independent 24 ticks match; a further request resumes tick 24 to 36 | Same hosted model and client-carried checkpoint, not server persistence |
| Hosted fingerprint | Tick 24 is `10bd45e17d8b983d`, matching the earlier automated hosted run | Does not resolve the local Node/hosted mismatch |
| Browser storage | “Saved in this browser” | A local storage write succeeded; reload, app termination and cross-browser recovery are not independently documented |
| Metadata request | 58.1 ms | End-to-end fetch and JSON processing |
| Calculation requests | 155.6, 339.7, 434.6 and 706.6 ms | Four short requests; no percentile, throughput or continuous session claim |
| WebSocket | Verified connection and first echo in 142.4 ms with the expected source revision | Includes connection establishment; not steady-state ping or a sustained stream |
| Ordinary Worker | Created and returned its expected message | Basic Worker operation |
| Wasm | Empty module validated | No substantial Wasm workload or threaded module ran |
| WebGL2 | Context created | No game rendering benchmark |
| WebGPU | API present and adapter acquired | No device request, buffer allocation, shader execution or GPU throughput test |
| Shared memory | Cross-origin isolation false; SharedArrayBuffer unavailable | Keep the ordinary-Worker baseline; shared-memory threading is unavailable in this page context |
| Report export | Failed inside ChatGPT according to the owner; succeeded after opening Chrome | A specific export compatibility defect; the underlying cause is not isolated |

The reported WebGPU buffer limits are advertised limits, not free/allocated memory or a safe workload budget. Browser graphics results describe the viewing device and establish no server GPU access. The server clock deltas remain zero and unsuitable for CPU measurements.

**Implementation follow-up:** save/report export must have a visible copyable representation, a Copy action with manual-copy fallback, and clear normal-browser instructions when a download does not complete. Preserve the current state; do not assume local storage is shared across launch contexts. Treat Share as an optional capability. The current probe already displays report text, but its Copy/export fallback remains to be implemented for a release. Follow the [device contract](../../architecture/v3-browser-ai-direction.md#11-launch-and-device-contract).

No further Sites deployment is needed to record this result. Owner iPad/desktop checks, long-session stability, game-scale rendering/simulation, server persistence and cross-runtime takeover remain separate gates.

## State mismatch: what is known

The existing [regression digest](../../../packages/simulation-core/src/digest.ts) explicitly scopes comparison to the same engine, build and runtime. It hashes exact floating-point bits and typed-array bytes; its object keys are sorted. The [probe](../../../tools/sites-capability-probe/worker.ts) adds its nonce, source metadata and performance-clock sample outside that simulation digest.

Cross-runtime floating-point math is a plausible hypothesis, not a diagnosis. The [battle core](../../../packages/simulation-core/src/BattleSimulation.ts) and the probe's [rolling-hills terrain](../../../packages/terrain/src/terrain.ts) use functions such as sine, cosine, exponential, hypotenuse and arctangent. No raw hosted checkpoint was retained, so the first differing field, magnitude, tick and effect on decisions have not been isolated. A six-byte difference in checkpoint-string length does not mean six corrupted state bytes.

Record hosted continuation as **passed**, exact Node–Sites parity for this comparison as **failed**, and cause/behavioral significance as **unknown**. Do not weaken the regression digest to make this pass. A later portability investigation should compare paired checkpoints at the earliest ticks, separate discrete decisions/RNG state from numeric fields, and define how runtime changes affect replay and takeover. This finding does not prevent a viewer from displaying one backend's authoritative recorded states.

## Source and evidence

All durable source and evidence live in GitHub. The private Sites checkout is only a release mirror.

- [Source, build and checks](../../../tools/sites-capability-probe/README.md).
- [Pinned local check output](local-check-results.json): seven checks passed against the exact built Worker module, including checkpoint continuation and the self-contained bundle. Local execution is not a deployed-browser pass.
- [Hosted HTTP observations](hosted-http-results.json): unmodified sanitized test output. Its `status: passed` refers only to its explicitly scoped HTTP/core/checkpoint checks; `matches_recorded_local_digest: false` is an outstanding portability finding.
- [Owner device report](owner-device-report-2026-12-15.json): original uploaded observations, with launch-context and interpretation notes above.
- [Release provenance](release-provenance.json): GitHub source revision, artifact SHA-256, Sites mirror revision, project/version/deployment and private URL. Later evidence-only commits do not require redeploying this pinned artifact.

Before this work, the unchanged repository baseline at `942958a` passed frozen install, typecheck, all 108 tests and production build. The probe reuses that V2.1 model; it does not implement or validate V3 historical behavior, formation-scale acceptance, or a Mongols-versus-Marines scenario.

The implementation allows only 256 or 1,024 agents, a fixed seed, 1–24 ticks per request, a 120-tick continuation ceiling and a 1 MiB input limit. Requests reconstruct the simulation; there is no durable store or retained server session. The short diagnostic does not establish uninterrupted simulation lifetime, long-session stability, server GPU/video encoding, many concurrent users, real V3 scale or account-specific billing quotas.

## Owner device check

1. Open the private link from ChatGPT on the desired phone, iPad or desktop. If its embedded view is insufficient, open the same link in the normal browser. Record which launch path and browser were used.
2. Keep the default **256** units and press **Run small check**. Review HTTP, checkpoint, browser and WebSocket observations separately. Wait for completion; observed timings depend on the launch and network path.
3. After completion, switch apps, return and reload. Press **Resume saved checkpoint** if the browser retained it. If browser storage is unavailable, record that limitation.
4. Press **Download report** and return the JSON for attachment to this GitHub evidence directory with device/browser/launch context. The owner encountered a download failure inside ChatGPT and succeeded in Chrome; use the normal browser if needed, and do not assume the prior report/checkpoint transfers between contexts. The page also displays the report as text. Do not include cookies, tokens or account credentials.

The 1,024-unit option is available for a later small comparison; repeated trials or a load test are unnecessary for the initial device check. A browser Worker, WebGL or WebGPU result describes the viewing device, not server GPU access. A successful single WebSocket echo establishes transport only. A client-carried checkpoint establishes stateless continuation, not server-side persistence.
