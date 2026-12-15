# V3 priorities: meaningful rules, recognizable units and coordinated command

**P0 product blocker, escalated by the owner on 15 December 2026.** Development has drifted into repeated local repairs without delivering the reusable rules and AI engines. The engine checkpoint below is the next-session execution order. The longer checklist is reference acceptance material, not six independent implementation projects. Development remains paused for today.

## Blocking checkpoint: deliver the integrated rules and AI engines

The next milestone is a playable browser build that completes this causal loop:

**Commander assigns objectives -> groups choose tactics using doctrine and allowed observations -> individuals execute legal actions -> shared rules resolve equipment, movement and combat -> consequences change the next decisions.**

Implement three explicit responsibilities in one authoritative world:

| Responsibility | Required contribution |
| --- | --- |
| Rules engine | Capability-dependent movement, weapons, protection, ammunition, fatigue, cohesion/morale and state transitions. Resolve the same legal action consistently regardless of which controller requested it. |
| Individual and group AI | Execute orders, respond to immediate threats, and select persistent tactics from equipment, doctrine, current state and limited observations. Preserve recognizable role differences. |
| Command AI | Coordinate multiple group assignments and a reserve; react to a reported setback by revising an assignment or plan. |

The first review must include an end-to-end implementation, not only an architecture proposal, more utility labels, new art, a prettier inspector or another improved crowd statistic. Yuka arbitration is a useful component, not delivery of the full AI engine. Generic markers remain isolated engineering fixtures and cannot power the claimed military demonstration.

**Concrete demonstration:** use a substantial mixed-force encounter from the existing suite, with several independent formations and a reserve, in which shield response, mounted harassment, committed charge/recovery and a command reaction to a setback have actual consequences. Use the agreed group-scale workload. Then configure the existing fixed-40 modern-versus-preindustrial challenge through the same rules, capability and doctrine interfaces, with explicit ammunition/support assumptions. Use the existing peer control to expose modern behavior that overwhelming firepower might conceal. These are configurations of one engine, not separately scripted demonstrations.

**Exit evidence:** show the implemented loop and its source modules; trace at least one consequential chain from observation to order, individual execution, rule effect and changed decision; demonstrate an equipment-only and a doctrine-only variation without scenario-name branches; provide an ordinary-browser review build with its source/rules version. Preserve remaining failures and uncertainty. A particular winner, perfect formations or more tests passing is not the exit criterion.

**Execution limits:** courtyard-specific repairs, new measurement panels, visual polish, extra scale and new hosting are off the critical path. A movement fix may enter this milestone when it directly blocks the demonstration; state that dependency. Keep the useful Worker, world, renderer, replay and scheduling infrastructure. Reuse the already researched open-source components where appropriate; if a subsystem fundamentally blocks the loop, demonstrate a replacement adapter or a narrowly scoped redesign instead of accumulating symptom fixes. No new engine catalogue or standalone architecture study is required.

One integration owner is accountable for the complete loop; delegated work must fit its interfaces. Every progress report states which part now works, the observed consequence, and the remaining product blocker. The six sections below supply acceptance detail when needed and the later full-suite qualification. They do not postpone the integrated engine milestone.

The product goal remains: ask what would happen if specified forces fought under specified terrain, objectives and constraints, then watch an understandable outcome. The foundation should support additional scenarios without repeated reconstruction of movement, command or combat. We need the differences in equipment, training and tactics that change the battle. Joint-level accuracy and AAA visuals are unnecessary.

The blocking checkpoint supersedes the earlier movement-first reading of this plan and a next-session agenda limited to the Grand Siege courtyard or higher headcounts. The [browser AI requirements](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/architecture/v3-browser-ai-direction.md), [six scenario families and eight mechanism fixtures](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/research/v3-scenario-suite.md), and [release policy](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/architecture/v3-cloud-assist-and-release-policy.md) remain in force.

## Starting point and evidence

The behavior review inspected `6a908fa`; the final paused integration head is `b8c5e9bf49c4229db785a3094619db1dec49c660`, still rules revision 9. Read its [handover](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/HANDOVER.md) and [latest movement evidence](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/benchmarks/v3/diagnostics/space/README.md). The [new owner feedback record](../reviews/owner-playtest-2026-12-15.md) preserves eight screenshot observations and the supplied setup. That setup's revision 7 field does not identify the executable that produced the screenshots.

| Layer | Implemented basis | Remaining gap |
| --- | --- | --- |
| Individual execution | Position, turning, stamina, collision, owned formation places, directional protection, local action checks and real-event animations | Persistent congestion, incomplete guard presentation, limited individual reactions and military capabilities |
| Group decisions | Bounded Yuka utility selection, persistent orders, interruptions, role restrictions and inspectable reasons | Coarse fixed heuristics; little coordinated tactical action; limited doctrine |
| Army command | Delayed reports, reserve release, relief and courtyard vacancies | Coordinated plans, support relationships and revision after failure |
| Combat | Finite stocks, action intervals, contact and marker interception | V3 markers bypass the older weapon/armor calculations; generic damage fractions do not establish bow/rifle/armor distinctions |
| Content | Existing rosters, profiles, drills, scenarios and capability checks | Broad unit roles are not equipment- and army-specific doctrine; independent extensibility qualification remains open |

Sources: [dispatch and movement](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/packages/simulation-core/src/BattleSimulation.ts), [marker effects](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/packages/simulation-core/src/v3/markers.ts), [profiles](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/packages/scenario-schema/src/profiles.ts), [policy](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/packages/simulation-core/src/v3/policy.ts), [orders and general](https://github.com/edvaisman/BattleLab/blob/b8c5e9b/packages/simulation-core/src/v3/orders.ts).

The marker game can remain an explicitly labeled engineering fixture. Its success must not close the historical/cross-era capability gates. Earlier catalog fields and V1/V2 roadmap checkmarks are not evidence that the V3 execution path uses those mechanics.

## 1. Dependable movement and participation

Repair remaining failures of actual people executing valid orders: crowded recovery, movement after regrouping, turning and narrowing, friendly traffic, withdrawal and specialist participation. Investigate whether a member cannot reach its own place, whether another group occupies that place, or whether the requested place itself is moving. A centered banner is insufficient.

Acceptance:

- [ ] Positive controls with adequate space complete the requested movement and withdrawal. Narrowing, reopening, reversing and switching objectives preserve identity, staffing and valid occupancy.
- [ ] Measure recovery while moving again, including at least five and ten seconds after completion when the run permits. Record individual displacement separately from destination displacement, per-member error tails, throughput, active membership and unresolved attempts.
- [ ] Preserve congested and capacity-limited cases. Distinguish a blocked physical situation, a poor decision, a solver defect and a deliberate hold. Legitimate congestion need not disappear; unexplained endless oscillation or starvation is unacceptable.
- [ ] Audit the owner scenario's specialist groups and selected archer using ammunition, actions, targets, range/line-of-sight, orders and failure reasons. Zero kills does not establish inactivity. An empty specialist must follow a documented doctrine-dependent fallback, including self-defense where supported.
- [ ] Reuse the open-field, crossing, fortress and urban fixtures. A courtyard-specific improvement needs a relevant transfer case. Attrition or a reduced population cannot be the sole explanation for an improvement.

Do not turn this priority into another unbounded siege-only tuning exercise. Freeze the current baseline and define the targeted failure and success measure before each change.

## 2. Meaningful equipment and combat rules

Implement or qualify the smallest coherent set of capability effects needed by the existing scenarios: weapon reach and timing, ammunition/reload, appropriate hit/effect models, directional protection, fatigue, suppression and morale, plus mount/crew dependencies. Vehicle cases need meaningful mobility, protection and weapon capabilities before a cart can stand in for an armored vehicle. Use declared approximations and sourced ranges where evidence permits; preserve uncertainty rather than assigning invented precision.

Acceptance:

- [ ] Trace every advertised equipment field into the active V3 resolver. Reuse and test appropriate existing V1/V2 mechanics; document replacement or rejection where their assumptions fail. An unused setting must be identified as unsupported rather than silently presented as effective.
- [ ] Under the same scripted legal orders and fixed doctrine, relevant equipment changes produce the expected directional effects in controlled fixtures. A bow and rifle must not differ merely by the appearance of otherwise interchangeable markers.
- [ ] Protection depends on relevant direction and threat type; depleted ammunition, interrupted actions, fatigue and insufficient crew have actual consequences. No controller bypasses these rules.
- [ ] Define morale, suppression, injury/removal, routing and withdrawal consistently across the state, inspector and outcome counters. Validate causal responses rather than matching an arbitrary winning side.
- [ ] Retain the generic marker experiment separately and version changed combat semantics, saves and replay expectations explicitly.

This is an abstraction task, not a requirement for joint simulation, detailed wound anatomy or high-cost projectile physics for every effect.

## 3. Separate capabilities, doctrine, orders and observations

Capabilities describe what a unit can do. Dated doctrine and training describe how it prefers to act. Mission and command describe what it is trying to achieve. Observations describe what it currently knows. Keep those inputs independently inspectable and reusable.

Acceptance:

- [ ] Define versioned, validated profiles for equipment/capabilities and doctrine/training. Document provenance, uncertain assumptions, supported actions and meaningful behavioral parameters.
- [ ] Holding capabilities, observations and mission fixed, a suitable doctrine change alters decisions in relevant circumstances. Holding doctrine fixed, a relevant capability change alters feasibility or consequences. Changing only names, colors or historical labels changes neither.
- [ ] Demonstrate two infantry doctrines with the same available equipment, and two equipment configurations under the same doctrine. Generic infantry, mounted ranged troops, shock cavalry and modern teams must not collapse into a shared pursuit rule.
- [ ] Remove blanket personality shortcuts where they create obvious exploits. For example, a bold unit's willingness to continue through danger should be an explainable contextual choice, not an unconditional refusal to protect itself.
- [ ] Unsupported capabilities are reported before play. New content using supported capabilities should be data/policy work; a genuinely new phenomenon may require a localized reusable extension through a documented interface. Do not promise every future force can be represented through labels alone.

## 4. Complete a few reusable tactical interactions

Use variants inside the agreed families and mechanism fixtures. Small isolated tests diagnose causes; qualification still needs interacting formations numbering in the thousands, with the fixed-40 mismatch as the intentional exception.

| Interaction | What must happen physically | Useful counter/variant |
| --- | --- | --- |
| Formed infantry under missile pressure | Perception and orders cause an appropriate protective posture; direction, movement, fatigue and exposure affect consequences | Flank pressure, loss of formation, a requirement to advance, and the threat ending |
| Mounted ranged troops against formed troops | They manage range, ammunition, space and fatigue while retaining group intent | Restricted room, a threatened withdrawal route, faster pursuit, and opponents that hold rather than chase |
| Shock cavalry against prepared or disordered troops | Approach, readiness, cohesion, commitment and recovery affect contact; the order can fail for an explainable reason | Prepared facing/ranks, rough ground, interrupted preparation and a disrupted opponent |
| Modern teams moving under fire | Cover, observation, suppression and mutual support influence who moves or fires and why | Support loss, ammunition constraints, changed approach and a disrupted communication path where modeled |

Acceptance:

- [ ] Each interaction has a positive control, an adverse condition and an opponent response, with paired seeds and recorded assumptions.
- [ ] The trace connects observation -> decision -> legal action -> movement/interaction -> consequence. Choosing an intent named "flank" or displaying an animation does not establish that a flank occurred.
- [ ] Test repeated bait, a blocked route and an interrupted order. There is no requirement that every force always finds a winning counter or that asymmetric forces produce 50/50 outcomes.
- [ ] Show useful behavior in more than one layout or initial arrangement. Freeze the implementation before reserved evaluation cases and report failures as well as improvements.

## 5. A small competent army commander

Extend the existing command layer to allocate groups to explicit supporting tasks, commit a reserve for a reason, and revise a failed plan. Begin with a small vocabulary of plans and support relationships rather than an unrestricted planner.

Acceptance:

- [ ] Demonstrate at least one coordinated action requiring two groups, such as holding attention while another maneuvers, and one meaningful reserve/relief decision. Actual positions and actions must show the coordination.
- [ ] The plan changes appropriately when a route closes, support is lost, a threat is confirmed or a task fails. Record what changed, which report triggered it, and the intended effect.
- [ ] The commander acts through the same validated orders as the player. Limited reports, command delays, commitment periods and local execution remain authoritative.
- [ ] An unseen enemy-state change cannot influence a decision before allowed information arrives. Friendly information assumptions and static-map knowledge are explicit.
- [ ] Compare the commander against a simple baseline under equal capabilities and information. Judge coherent behavior, objective progress and failure recovery alongside outcomes; do not give it hidden bonuses to look intelligent.

No learned network or runtime language-model calls are required. Yuka or another narrow reused component can select among good actions, but it cannot supply missing military capabilities or doctrine.

## 6. Prove transfer, scale and browser delivery

Use the existing six families and eight mechanism fixtures rather than creating another large showcase catalogue. Preserve their agreed main sizes, larger variants and continuous urban exercise. Keep the Marine-like fixed-40 challenge separate from symmetric force tests, and state the actual equipment and support constraints.

Acceptance:

- [ ] Run relevant families after each shared change; qualify the complete suite before calling the foundation ready. Report which cases are implemented, passed, failed or untested.
- [ ] Reserve an unfamiliar composition/terrain/objective combination after the mechanisms are frozen. An independent author can add it through the declared content/policy interfaces without scenario-name branches in the core.
- [ ] Retain the 20-minute urban stress requirement and group-scale field/passage cases. A successful small armored column alone does not qualify a mechanized force taking a city; the larger traffic, command and supply interactions need their own existing-suite evidence.
- [ ] Recheck replay, interruption, save/resume and information integrity. Pin source commit, executed rules/policy, scenario hash, seed, settings and runtime in reports, distinct from the imported setup revision.
- [ ] Measure mechanics, navigation and decision backlog separately from rendering. Keep the CPU Worker/WebGL2 browser baseline and the same rules across quality levels; slow playback explicitly when necessary rather than silently dropping tactical systems or people.
- [ ] Complete automated Chromium/WebKit checks and owner-led physical-device review. Desktop touch emulation and headless throughput do not qualify Android, iPad or ChatGPT launch/resume behavior.

## Reuse, coordination and what can wait

Before a substantial new subsystem, consult the [existing reuse decision](../architecture/v3-foundation-decision.md) and the already recorded open-source/game-AI sources. Reuse suitable code, tests and documented design ideas with pinned versions and licenses. Reopen an engine/component choice for a measured gap; another broad engine survey is not the next milestone. Retain the single authoritative world, validated action interface, bounded simulation-tick scheduling and inspectable traces.

Keep work separable: movement correctness; capability/interaction rules; doctrine and command; independent evidence and device review. Each change declares the files/interfaces it owns and lands through the V3 integration path. Existing #22/#23 animation work can support truthful state presentation; it must not substitute for behavior acceptance.

Defer high-end art, elaborate animation blending, decorative effects, cinematic work, extreme-scale GPU experiments (#8), million-agent aggregation (#9), and new hosting work. Readable protection, facing, firing, movement, withdrawal and crew/mount states remain part of understanding the simulation, so those presentation fixes are not optional polish.

The owner-approved private Sites snapshot is a specific existing exception, not a new default publishing workflow. GitHub remains the development authority and normal release home until a qualified assisted release changes that under the release policy. This plan publishes no application, changes no runtime rules and does not mark the prototype or any scenario family complete.
