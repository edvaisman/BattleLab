# Private Sites capability probe

**Authorized and published 15 December 2026.** This is one bounded, owner-private feasibility experiment under the [cloud-assist/release policy](../../architecture/v3-cloud-assist-and-release-policy.md), not a BattleLab game release or a reason to move ordinary development/publication to Sites.

**Open the private probe:** [BattleLab backend capability probe](https://battlelab-backend-capability-probe.edvaisman.chatgpt.site).

## Result and decision

The deployed backend ran the existing BattleLab V2.1 headless simulation and resumed a client-carried checkpoint across separate requests. Two 12-tick requests produced the same hosted full-state digest as one independent 24-tick request. This establishes useful, bounded remote calculation through the published Site.

Two findings prevent a broader claim. First, observed HTTPS round trips were 3.09–6.31 seconds through the automated testing connection, including a small metadata response and rejected requests. These are end-to-end observations, not CPU-time measurements or a forecast of owner-device latency. Second, the hosted 24-tick digest differed from the local Node digest despite the same pinned bundle. Exact cross-runtime reproducibility is therefore not qualified. The digest alone does not show which fields differ, why, or whether there is a meaningful difference in battle outcomes.

Keep ordinary game releases on GitHub. Continue prioritizing a bounded cloud job with recorded-state playback before live state streaming. A recorded viewer can display authoritative server observations without recomputing a matching trajectory. Do not claim seamless server-to-local simulation takeover until checkpoint transfer and subsequent evolution have been tested under the chosen numerical and authority rules.

## What was tested

| Check                         | Observed result                                                                                              | What it establishes                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Private publication           | One deployment succeeded; owner-only audience confirmed                                                      | The owner has a published diagnostic URL; not a phone/iPad sign-in or launch pass                                          |
| Pinned source                 | Responses identified GitHub commit `e0bdcd9994b7a2aa9991787bf988ba4d95b3659b` and the expected JSON protocol | The bounded endpoint reported the intended revision; deployment provenance records the bundle hash                         |
| Hosted 256-unit calculation   | First 12 ticks, checkpoint resume to tick 24, and independent 24 ticks all returned valid server responses   | Actual core execution and same-runtime request continuation                                                                |
| Same-runtime digest           | Resumed and independent hosted runs both produced `10bd45e17d8b983d`                                         | This short hosted calculation was repeatable across the tested request paths                                               |
| Local/hosted comparison       | Local `ab3b1779d4ca1c70` versus hosted `10bd45e17d8b983d`; checkpoint sizes 65,744 versus 65,750 bytes       | Full state was not byte-identical across these two runtime executions; cause and field-level differences remain unisolated |
| Hosted 1,024-unit calculation | One two-tick request succeeded                                                                               | A larger bounded request works; no sustained capacity or real-time scale claim                                             |
| Input bounds                  | Unsupported population rejected with HTTP 400; broader schema/size checks passed locally                     | The tested bounds are enforced on their stated surfaces                                                                    |
| WebSocket route               | Plain HTTP request rejected with 426                                                                         | Upgrade requirement only; actual echo remains pending                                                                      |
| Browser/device capabilities   | Probe UI contains feature checks and downloadable observations                                               | Owner phone/iPad/desktop and ChatGPT launch-path checks remain pending                                                     |

Exactly seven automated hosted HTTP requests were made, of which four advanced simulations. The test used an existing platform-provided private runtime credential; it did not open the Site to public access, rotate credentials, provision storage or run a background simulation. The owner uses normal account access and does not need that test credential.

The server reported zero milliseconds for its runtime-clock deltas. Hosted clocks can be coarse or frozen during CPU execution, so those values are not evidence of zero computational cost. Network/authentication/routing/queuing and computation were not isolated. No FPS, CPU quota, core count, GPU access, sustained throughput or subscription-wide capacity was measured.

## State mismatch: what is known

The existing [regression digest](../../../packages/simulation-core/src/digest.ts) explicitly scopes comparison to the same engine, build and runtime. It hashes exact floating-point bits and typed-array bytes; its object keys are sorted. The [probe](../../../tools/sites-capability-probe/worker.ts) adds its nonce, source metadata and performance-clock sample outside that simulation digest.

Cross-runtime floating-point math is a plausible hypothesis, not a diagnosis. The [battle core](../../../packages/simulation-core/src/BattleSimulation.ts) and the probe's [rolling-hills terrain](../../../packages/terrain/src/terrain.ts) use functions such as sine, cosine, exponential, hypotenuse and arctangent. No raw hosted checkpoint was retained, so the first differing field, magnitude, tick and effect on decisions have not been isolated. A six-byte difference in checkpoint-string length does not mean six corrupted state bytes.

Record hosted continuation as **passed**, exact Node–Sites parity for this comparison as **failed**, and cause/behavioral significance as **unknown**. Do not weaken the regression digest to make this pass. A later portability investigation should compare paired checkpoints at the earliest ticks, separate discrete decisions/RNG state from numeric fields, and define how runtime changes affect replay and takeover. This finding does not prevent a viewer from displaying one backend's authoritative recorded states.

## Source and evidence

All durable source and evidence live in GitHub. The private Sites checkout is only a release mirror.

- [Source, build and checks](../../../tools/sites-capability-probe/README.md).
- [Pinned local check output](local-check-results.json): seven checks passed against the exact built Worker module, including checkpoint continuation and the self-contained bundle. Local execution is not a deployed-browser pass.
- [Hosted HTTP observations](hosted-http-results.json): unmodified sanitized test output. Its `status: passed` refers only to its explicitly scoped HTTP/core/checkpoint checks; `matches_recorded_local_digest: false` is an outstanding portability finding.
- [Release provenance](release-provenance.json): GitHub source revision, artifact SHA-256, Sites mirror revision, project/version/deployment and private URL. Later evidence-only commits do not require redeploying this pinned artifact.

Before this work, the unchanged repository baseline at `942958a` passed frozen install, typecheck, all 108 tests and production build. The probe reuses that V2.1 model; it does not implement or validate V3 historical behavior, formation-scale acceptance, or a Mongols-versus-Marines scenario.

The implementation allows only 256 or 1,024 agents, a fixed seed, 1–24 ticks per request, a 120-tick continuation ceiling and a 1 MiB input limit. Requests reconstruct the simulation; there is no durable store or retained server session. The short diagnostic does not establish uninterrupted simulation lifetime, long-session stability, server GPU/video encoding, many concurrent users, real V3 scale or account-specific billing quotas.

## Owner device check

1. Open the private link from ChatGPT on the desired phone, iPad or desktop. If its embedded view is insufficient, open the same link in the normal browser. Record which launch path and browser were used.
2. Keep the default **256** units and press **Run small check**. Review HTTP, checkpoint, browser and WebSocket observations separately. The automated route took several seconds per request, so the three-request run may take a while.
3. After completion, switch apps, return and reload. Press **Resume saved checkpoint** if the browser retained it. If browser storage is unavailable, record that limitation.
4. Press **Download report** and return the JSON for attachment to this GitHub evidence directory with device/browser/launch context. Do not include cookies, tokens or account credentials.

The 1,024-unit option is available for a later small comparison; repeated trials or a load test are unnecessary for the initial device check. A browser Worker, WebGL or WebGPU result describes the viewing device, not server GPU access. A successful single WebSocket echo establishes transport only. A client-carried checkpoint establishes stateless continuation, not server-side persistence.
