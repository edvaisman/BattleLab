# V3 direction: reusable rules and AI for the browser

**Owner instruction, 15 December 2026.** Develop both the simulation rules and the AI decision layer from established game-AI practice, suitable open-source implementations, research demonstrations and older games with effective behavior. Evaluate reuse before writing equivalent infrastructure. The delivered battle runs locally in the browser, within a measured consumer-device budget; it must not depend on AlphaStar-scale training or a remote model controlling the battle.

This is a development requirement, not an implemented feature or a selection of dependencies. Read it alongside the [scenario suite](../research/v3-scenario-suite.md) and [implementation handoff](../prompts/v3-implementation.md). Their formation-scale workloads, distinct unit behavior and extensibility gates remain in force.

## 1. Delivery requirement and precedence

Browser execution is the V3 delivery requirement. This supersedes earlier language allowing a native Recoil application as the primary deliverable. Existing native experiments remain useful evidence and potential sources of mechanisms, tests and design ideas. Preserve their results, but assess their delivery recommendations under this newer requirement.

JavaScript, TypeScript and a demonstrated browser/Wasm integration are eligible. A native executable, a browser viewer of a server-run battle, or a speculative future port does not establish local browser delivery. Avoid turning this into a project to port an entire native engine without evidence that it materially reduces the work.

Required code and dependencies remain free/open source, with appropriate licenses for any shipped assets or model weights. GPL and other compatible copyleft code remain eligible; browser delivery does not impose an MIT-only policy. No required paid service, proprietary gameplay API or commercial-game installation. All durable project work remains in GitHub.

## 2. Separate mechanics from decisions

| Layer                          | Responsibility                                                                                                                                                | Boundary                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Authoritative simulation rules | Movement and collision; weapon timing/effects; directional protection; finite stocks; fatigue/cohesion; visibility; crew/mount dependencies; mission outcomes | Resolve legal actions and consequences consistently, independently of the renderer and controller |
| Individual/local execution     | Follow a valid order, negotiate nearby obstacles, maintain spacing, perform contextual protection/fire/reload and react to immediate danger                   | Use the same action constraints; do not overwrite group intent continuously                       |
| Group tactical decisions       | Choose formations, objectives, cooperation, pursuit, recovery and withdrawal using doctrine and perceived conditions                                          | Issue bounded, inspectable orders through the shared action interface                             |
| Higher-level mission decisions | Allocate groups/reserves and revise priorities when relevant information changes                                                                              | Use explicit command and information limits; run less frequently than local execution             |

The AI emits proposed orders/actions. It cannot directly teleport actors, apply damage, refill stocks, reveal hidden opponents or alter morale to make its plan succeed. Human orders and every AI variant pass through the same mechanics.

Rules, state machines, behavior trees, utility scoring and bounded goal/task planning are all valid game AI. Choose a small coherent combination; do not stack competing frameworks or build a general planner merely to use the name. Keep capability, dated doctrine/training, mission and current belief state separate. Historical infantry, mounted missile troops, shock cavalry and modern teams must differ through meaningful policies and capabilities, not only speed/damage or faction-name branches.

Start with dependable local policies. A compact learned controller can later be evaluated behind the same action interface if it improves a specific demonstrated weakness. It must have eligible source/weights, measured download/memory/inference cost, predictable integration and an explicit replay/fallback contract. Runtime language-model calls per soldier and a large self-play training program are not prerequisites. AI tools may assist research, scenario authoring and offline testing without becoming a gameplay dependency.

## 3. Fit planning to the browser without changing the experiment

- Keep rendering separate from the authoritative simulation. Prefer the existing Worker/headless seams and compatible data-oriented storage; importing a library must not require a second object-based world that fights the authoritative state.
- Schedule local execution, group decisions and higher-level decisions at appropriate simulation-time intervals. Stagger routine work and bound event-triggered replanning. Share spatial queries and routes only where movement profiles and knowledge permit it.
- Bound each planning job by candidate count, node expansions, retained state and deterministic scheduling priority. Measure elapsed time to choose budgets, but do not choose authoritative actions according to whatever happens to finish within a wall-clock deadline. Different frame rates must not select different tactics.
- Define one owner for each order/action, valid interruptions, commitment periods and stale-result rejection. Worker or promise completion order cannot become the battle's decision order. Snapshot planning queues, policy state and random streams, or reproduce them through a tested deterministic reconstruction.
- Result eligibility and fallback selection depend on simulation ticks and deterministic work progress, not whether an asynchronous result has arrived in wall time. If a required result is late, defer that simulation tick while keeping the UI responsive, or complete the same deterministic quota locally. A slower device must not choose a different authoritative action simply because a worker is late.
- When a job yields, continue only a still-valid order or a documented fallback. Revalidate prerequisites. Fair scheduling must prevent starvation and unbounded backlog. Under sustained overload, preserve simulation ordering and expose reduced playback throughput; do not silently discard commands or replace doctrine with generic pursuit.
- Camera distance, visibility to the spectator and graphics quality may change presentation cost, not tactical knowledge or combat behavior. Render culling is not permission to stop simulating inconvenient groups.

Measure mechanics, perception, navigation, planning, Worker communication and rendering separately, including tail latency, decision delay, queue depth and memory growth. Pin numerical budgets after a bounded baseline on declared browser/device profiles. Headless throughput alone does not establish watchability. Preserve the scenario suite's main and selected larger workloads; a small successful demo cannot close those gates.

## 4. Reuse gate and concrete starting points

Before adding a substantial custom subsystem, record the need, candidates considered, exact revisions/licenses, useful facilities, adapter cost, browser constraints, evidence and the reason for adoption or rejection. Reuse working code and its tests where suitable; adapt only the missing pieces. A justified small custom component is acceptable when available alternatives fit poorly. Avoid a new exhaustive engine catalogue or rebuilding completed probes.

The following primary repositories were checked for documented scope and license. They are an evaluation shortlist, not adopted dependencies or measured BattleLab integrations.

| Candidate                                                                                                                                                      | Potential contribution                                                                               | Eligibility and limit                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Yuka](https://github.com/Mugen87/yuka)                                                                                                                        | JavaScript state/goal-driven agents, steering, navigation, perception and memory; examples and tests | MIT. Evaluate selected primitives and storage adapters; it does not supply historical doctrine or qualified formations                              |
| [Mistreevous](https://github.com/nikkorn/mistreevous)                                                                                                          | Inspectable behavior trees, reusable definitions, lifecycle/interruptions and state-change hooks     | MIT; documents Node/browser use. Prove save/load and deterministic scheduling before adoption                                                       |
| [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) and [upstream Recast/Detour](https://github.com/recastnavigation/recastnavigation) | Browser/Wasm navigation, queries, obstacle/crowd facilities and runnable integration examples        | JS bindings MIT; upstream Zlib. Pin both. Crowd avoidance does not automatically preserve formation, horse or vehicle constraints                   |
| [CircuitAI](https://github.com/rlcevg/CircuitAI)                                                                                                               | Existing RTS decision code and BAR/Zero-K variants for studying group coordination and integration   | GPL-2.0 repository; native Recoil integration. Reference or selected donor, with no established browser drop-in                                     |
| [Quake III Arena source release](https://github.com/id-Software/Quake-III-Arena)                                                                               | Older shipped bot implementation as a source of concrete behavior and navigation design              | GPL source with component-specific notices. Native legacy integration is not a browser solution; assess exact files and any asset rights separately |

One concrete adapter hazard: Mistreevous documents wall-clock waits and Math.random defaults, alongside getDeltaTime, random and onNodeStateChange hooks. Supply simulation time and world-owned seeded randomness, connect the trace, and control asynchronous action completion. A library being deterministic-capable is not evidence that its default configuration satisfies our contract.

For every imported source, preserve notices and record dependency/file licenses and changes. Publicly available papers, videos and demos do not automatically license commercial game code or assets. Verify source and rights before copying. Reuse design principles through a fresh implementation when source reuse is unavailable or unsuitable.

## 5. Practices to borrow, and what they do not prove

- [F.E.A.R., Jeff Orkin's original paper](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf): reusable actions, replanning, simple squad coordination and emergent interactions. Its candid distinction between real behavior and reinforcement dialogue is useful: our explanations must describe implemented causes.
- [Halo 2, Damian Isla's developer account](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai): behavior hierarchy, knowledge representation, coherent intentions and avoiding indecisive switching. Recognizable unit behavior is an engineering goal, not an animation-only effect.
- [Killzone 2's developer presentation](https://www.guerrilla-games.com/read/killzone-2-multiplayer-bots): commander, squad and individual responsibilities with hierarchical planning and terrain analysis. Adopt the separation where useful, not a requirement to reproduce its whole stack.
- [AlphaStar's research account](https://deepmind.google/blog/alphastar-grandmaster-level-in-starcraft-ii-using-multi-agent-reinforcement-learning/): deliberately test for exploitable weaknesses and against varied opponents. Borrow that evaluation principle; no AlphaStar-scale training or inference requirement follows.
- [Gran Turismo Sophy's training account](https://ai.sony/archive/how-to-train-your-race-car): varied situations and opponents expose interaction failures. [Sony's retrospective](https://ai.sony/archive/gran-turismo-sophy-five-years-on-from-nature-cover-to-open-frontier) also illustrates why optimizing victory alone can produce unwanted behavior.

These are design/method references. They do not establish historical accuracy, browser capacity, source-code availability or a chosen winner for our scenarios.

## 6. Acceptance within the existing suite

Use variants of the six scenario families and eight mechanism fixtures; this note does not add another large catalogue.

1. **Action integrity:** invalid movement, protection, firing and supply actions cannot bypass the rules, regardless of controller sophistication.
2. **Information integrity:** identical observations, orders and observer-local random streams produce identical decisions until new information arrives, even when unseen enemy states differ. Define knowledge of static terrain and discovered changes explicitly.
3. **Contextual identity:** a suitable doctrine swap changes decisions with capabilities fixed; merely renaming/recoloring a unit does not. A relevant situation change can change the same doctrine's response.
4. **Counterplay and recovery:** try repeated bait, blocked approaches, changed threats, misleading reports, order interruption and loss of support. Diagnose a bug, an avoidable policy failure and a genuine tactical disadvantage separately. No rule guarantees a winning counter, endless adaptation or a 50/50 result.
5. **Scale and persistence:** run representative interacting formations, contested traffic and the required continuous urban stress variant. Measure planning backlog and response delay as well as movement and frame pacing. Budget exhaustion cannot silently change the model.
6. **Replay and extensibility:** preserve authoritative results within the declared build/runtime scope across graphics/camera/playback changes. Version policy definitions and scheduling configuration. The existing post-freeze scenario holdout must use the same action/policy interfaces without core special cases.

Decisions and transitions need actual observations, orders, actions and consequences in the trace. A plausible narrated story is not evidence that the simulated mechanism occurred.

## 7. Handoff and evidence

Reconcile the existing independent foundation investigation before implementation. Record the browser foundation and component choices in docs/architecture/v3-foundation-decision.md, including reuse/rejection reasons and runnable evidence. Keep native experiments as research rather than deleting or relabeling their results. Preserve production and use the normal reviewable branch/PR workflow.

This documentation update adds no runtime dependency, AI implementation or benchmark result. Before editing, the unchanged source at b84a4ff passed frozen-lockfile installation, typecheck, 108 tests and production build. Those checks validate the existing baseline only. Candidate integration, historical behavior and the new acceptance requirements remain untested.
