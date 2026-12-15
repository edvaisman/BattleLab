# BattleLab: cloud assistance and release destinations

**Owner direction, 15 December 2026.** GitHub remains the shared development and collaboration system. Continue normal releases through GitHub Releases/GitHub Pages until the released experience actually uses OpenAI-hosted backend assistance. After that capability is demonstrated, Sites becomes the default application destination for a planned release or an explicit owner release request. Keep Sites publishing confined to releases, with the separately authorized small private capability probe as an early exception.

This policy refines the [browser/AI requirements](v3-browser-ai-direction.md) and [implementation handoff](../prompts/v3-implementation.md). Browser access from phone, iPad and desktop remains required. A functional local browser mode remains the baseline, and optional remote computation is now explicitly permitted. Existing behavior, scale, licensing and owner-review gates remain in force.

## 1. GitHub is authoritative; Sites is a release destination

All source, tests, scenarios, schemas, asset recipes, build/deployment recipes, research, benchmark evidence, issues and handoffs belong in `edvaisman/BattleLab`. Other agents must be able to clone the repository, reproduce the work and contribute without access to a private Sites editor or source repository.

| Stage                                        | Application publication                                                              | Required development/provenance                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Current browser-only product                 | Continue GitHub Releases and the existing GitHub Pages workflow                      | GitHub branches/PRs, automated checks and applicable owner gates                                                                 |
| Authorized early capability probe            | One small private Sites probe, isolated from the game release                        | Commit probe source and reproducible build to GitHub before publication; record results and limitations there                    |
| Release with demonstrated backend assistance | Sites is the default application destination for planned or owner-requested releases | Continue GitHub tags, release notes and reproducible artifacts; map the GitHub revision to the Sites version, deployment and URL |

Backend assistance means a delivered user workflow involving remote battle calculation, cloud-generated interactive replay, or a qualified live simulation service. Hosting static HTML/assets, building in Codex, preparing art, adding an unused feature flag, or passing this small probe does not trigger the switch. The probe is not a BattleLab release.

The first planned or owner-requested release containing a demonstrated, qualified assisted feature may itself publish to Sites. It does not need an earlier GitHub Pages release of the same assisted feature; GitHub source, tags, notes and artifacts remain required.

Do not create a Sites development preview for each commit, mirror every branch, or publish routine work-in-progress. Build and test in GitHub-connected worktrees/CI. Batch publication into release operations to limit token and hosting overhead. A planned release or explicit release request supplies authorization once its existing gates are satisfied; do not add a routine confirmation ritual.

If Sites requires its own managed source repository, treat it as a deployment mirror of a recorded GitHub revision. Never leave the only implementation, hotfix or configuration recipe there. Fix defects in GitHub first, then reproduce and republish the affected release. Record GitHub commit/tag, artifact hash/build recipe, Sites source commit/version/deployment, URL and access scope together. Keep credentials outside source and artifacts. Preserve the selected audience; an early private test does not authorize public publication.

## 2. Use cloud CPU where it helps

| Mode                                   | Remote work                                                             | Intended priority and limits                                                                   |
| -------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Local browser                          | Hosting only; simulation and graphics run on the device                 | Dependable baseline with declared supported workloads                                          |
| Cloud job and recorded replay          | Simulate a battle or parameter sweep, then return recorded state/events | First useful assisted mode; viewing does not require a continuously running simulation server  |
| Live remote simulation, local graphics | Advance the authoritative battle and send observation updates           | Later, after sustained CPU, session ownership, timeout and reconnect behavior are qualified    |
| Occasional remote calculation          | Bounded preparation, analysis or expensive planning                     | Adopt for a measured need; immediate movement/protection must not wait on a network round trip |
| Fully rendered video stream            | Simulation, graphics, encoding and delivery                             | Deferred; no suitable GPU/encoder/runtime guarantee has been established                       |

One versioned battle model must serve these modes. Preserve a headless core, commands with logical ticks, world-owned random state, full authoritative checkpoints, and a renderer that consumes observation frames. Use narrow local, recorded-replay and remote-session adapters. Do not build a general distributed-game platform or a second simulation engine merely to preserve this option.

A seed and command log alone do not offload simulation: the viewing device would have to recompute the battle. A lightweight recorded viewer needs motion/state samples and events with interpolation. Full checkpoints are a separate requirement for resuming or branching a calculation. Existing bounded replay history is not automatically a durable full-battle file format.

Cross-runtime continuation is a separate qualification gate. The [initial private probe](../research/sites-capability-probe/README.md) passed hosted checkpoint continuation but produced a different full-state digest from local Node for the same pinned source. Do not assume browser, Node and hosted JavaScript trajectories are byte-identical. Before seamless local/remote takeover, test checkpoint transfer and subsequent evolution, define the numerical/authority contract, and handle incompatibility explicitly. Until then, authoritative recorded-state viewing and an explicit local restart are valid alternatives; silently continuing with different mechanics or an unexplained trajectory is not.

Live state transfer also needs an actual protocol. Illustratively, 5,000 units at 24 bytes per update and 10 updates/second require 1.2 MB/s (9.6 Mbit/s) before other entities and protocol overhead. This is arithmetic, not a measured bandwidth target. Evaluate delta updates, quantization, compression, keyframes and backpressure. Lower transmitted visual detail must not change what the authoritative simulation computes. Network timing must not select different tactics or silently discard accepted commands; define ordering, cancellation, stale-result rejection and recovery.

The engine, rules, data and adapters remain appropriately open source and portable. The owner explicitly permits OpenAI/Sites infrastructure for optional assisted modes; that permission does not authorize a closed-source gameplay engine, a required commercial game, additional paid services or purchased compute. Keep a usable local/recorded route when assistance is unavailable, with honest workload limits.

## 3. Distinguish the available environments

The following was checked on 15 December 2026 and must be rechecked before making a release depend on it:

- **Task computer:** OpenAI's [Codex Cloud documentation](https://learn.chatgpt.com/docs/environments/cloud-environments) describes CPU task VMs and private HTTP previews where available. Saved-state recovery is not an uninterrupted-server guarantee. The current executor exposed logical CPUs and about 9.7 GiB of reported memory, but no readable CPU quota or GPU device; those observations are not a plan entitlement or a promise of a stable allocation.
- **Published Sites runtime:** the available Sites deployment guidance describes a Cloudflare Worker ES module, 128 MB per isolate and optional D1/R2 bindings. The [public Sites guide](https://learn.chatgpt.com/docs/sites) documents HTTP/HTTPS/WebSockets. Transport support and an allocated database do not establish continuous simulation capacity or durable in-memory session ownership.
- **Billing:** [Codex's plan documentation](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) says standard cloud VMs currently have no separate VM charge at launch; model usage still draws on the applicable allowance. [Sites usage documentation](https://learn.chatgpt.com/docs/sites/usage-and-cost) currently says hosting is free through 31 January 2027, with planned above-allowance charges from 1 February 2027. Verify the owner's actual account/limits; do not infer a billing tier from internal metadata or promise unlimited free hosting.

A deployed Sites request is not access to the larger Codex task VM. Do not assume a Site can start arbitrary subscription-funded agent jobs, rent a GPU, or keep a task alive indefinitely. An initial cloud-job workflow can be owner/agent-initiated and publish durable results for the viewer; automatic invocation requires its own supported, measured interface.

Existing [V2.1 measurements](../../benchmarks/v2.1.md) motivate CPU offload: the 10k simulation recorded approximately 6.85–12.22 ms p95 steps on a two-CPU-quota environment against a 50 ms simulation budget. A separate software-rendered browser run kept roughly 20 simulation ticks/second but reported 2 FPS. These are historical V2.1 observations, not V3, mobile, Sites Worker or current-session capacity claims.

## 4. Minimum gate before Sites becomes the default release destination

1. A user-visible assisted feature executes successfully with the pinned source and actual hosted backend. Static hosting or the diagnostic probe is insufficient.
2. The supported runtime/account envelope is recorded: bounded work, memory observations, timeouts, storage semantics, transport behavior and known limits. Distinguish local simulation tests, deployed backend tests and owner-device tests.
3. Failure and continuity work: clear failure/cancellation, bounded retries, retrievable results/checkpoints, safe reconnect where applicable, and an explicit local or recorded alternative. Qualify cross-runtime checkpoint transfer and subsequent evolution before promising seamless local/remote takeover. Client-carried state must not be described as server persistence.
4. The build is reproducible from GitHub, with release provenance and access scope recorded. Moving the hosting adapter later must not require recovering exclusive source from Sites.
5. Applicable automated and owner release gates are met. Phone/iPad access and the existing formation-scale suite remain required within declared profiles; a tiny successful backend request does not close those gates.

## 5. Authorized early private probe

Run this in parallel with foundation development without making it the release path. Keep one private Site, one bounded source package and a minimal number of publication attempts. Stop after the defined evidence is collected; no load test, background keepalive, public audience, paid upgrade or full streaming system is authorized by this probe.

The [probe plan and evidence](../research/sites-capability-probe/README.md) must distinguish:

- A bounded calculation executed by the hosted endpoint using pinned BattleLab code, its request limits, result digest and measured round-trip.
- Same-input repeatability and checkpoint continuation across requests. If the client returns the checkpoint, label that stateless continuation; durable server storage remains untested.
- A short optional WebSocket open/echo/close test, proving transport only.
- Browser-side feature detection and an exportable report from the owner's actual phone/iPad/desktop launch context.
- Local/emulated tests, deployed-server results, and owner-device observations. Server clocks may be coarse or frozen during CPU execution; do not infer CPU speed or quota from such a sample.

Agents use automated checks under the existing project policy. The owner performs the physical-device and in-app launch check once the private URL exists. Record honest failures or unsupported capabilities in GitHub; do not substitute documentation claims for executed evidence.
