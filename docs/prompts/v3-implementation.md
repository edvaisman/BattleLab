# BattleLab V3 — credible tactical behavior on an open foundation

Continue BattleLab in https://github.com/edvaisman/BattleLab. Reconcile the investigations and current repository state first, resolve the bounded browser foundation/component choices, then implement the next major version. Work autonomously through implementation and verification; produce a playable browser V3 candidate and a complete GitHub handoff.

**Latest owner acceptance refinement:** Read [the scenario and capability suite](../research/v3-scenario-suite.md). Its group-scale workloads supersede earlier small main-battle counts. Small scenes remain necessary engine/mechanism diagnostics, not the finished product.

**Latest browser, AI and release direction, 15 December 2026:** Read [the rules and AI development requirements](../architecture/v3-browser-ai-direction.md) and [cloud-assist/release policy](../architecture/v3-cloud-assist-and-release-policy.md). Keep GitHub authoritative for all development. Deliver a functional local browser mode and preserve optional cloud-job/replay/live-simulation interfaces. Continue GitHub Releases/Pages until a released feature actually uses qualified OpenAI-hosted backend assistance; Sites then becomes the default for planned or owner-requested releases. The authorized small private Sites probe is an exception, not a game release. Reuse appropriate open-source code and established practices before building equivalents.

**Owner device clarification, 15 December 2026:** Deliver one hosted HTTPS link that can be opened from the OpenAI/ChatGPT app on a phone, iPad or desktop, with a normal-browser fallback if the embedded view is insufficient. Follow the [launch and device contract](../architecture/v3-browser-ai-direction.md#11-launch-and-device-contract): qualify Android Chrome, iPad Safari/Chrome and desktop browsers, preserve a common compatible path, and measure each device profile. Chrome on iPad uses WebKit; it is not desktop Chromium. Visual settings and playback throughput may differ; battle rules and doctrine must not silently change. This does not promise unmeasured real-time capacity on every device.

Start with two historical infantry profiles, mounted missile troops, mounted shock troops and a modern dismounted team. Then qualify the six reusable families: field/fortress battles of roughly 4,000–8,000 people total with selected 8,000–10,000 checks; connected urban district tests at 2,000 people/60 vehicles and 4,000/120; and a fixed synthetic 40-person Marine roster versus growing forces from existing eras. Add the crewed-gun and narrow ground-platform capabilities needed for this suite before expanding content breadth. Campaign systems, complex interiors, extreme scale and a freeform terrain editor remain later work.

## 1. Product goal and authority

Build an understandable historical and counterfactual battle laboratory. Units must behave recognizably according to their equipment, training, organization, orders, terrain, resources and perceived situation. Different infantry should do more than share one movement rule with different statistics. Mounted archers must differ from shock cavalry; modern infantry must act as coordinated teams.

We want the differences that change how a battle develops. We do not need AAA visuals, joint-level physics, detailed wounds or a campaign logistics simulator.

Hard requirements:

- Free/open-source foundations and required shipped game code, with appropriately open reusable assets. No paid or closed-source gameplay engine, required commercial-game mod, additional paid service, unlicensed repository, or merely free-to-download asset mistaken for open content. Optional OpenAI/Sites hosting is explicitly permitted under the cloud policy; keep the implementation portable. GPL and other copyleft licenses are eligible; preserve notices and applicable obligations.
- All durable code, source assets or reproducible asset recipes, tests, evidence, decisions and handoffs belong in this GitHub project. Use normal GitHub build/release artifacts for binaries; keep dependency trees and local executables out of source control.
- The baseline battle and decision layer run locally in the browser using proven JavaScript/TypeScript or browser/Wasm components. The same versioned battle model may also execute in optional cloud jobs or a qualified remote session; keep full checkpoints separate from lightweight recorded display state. No required remote model service, native launcher or large training program; any learned policy must pass the applicable budget, action, information and replay contracts.
- Browser delivery includes touch-complete phone/iPad controls, a hosted link launch, safe pause/resume and save recovery, and explicit tested device/browser limits. Retain a WebGL2/ordinary-Worker compatibility path while qualifying optional WebGPU and shared-memory acceleration. Test the actual hosting requirements; desktop emulation is not a passed physical-device or ChatGPT in-app check. Keep the existing group-scale acceptance gates.
- Agents use headless tests and scripted browser/graphics checks. Do not conduct manual browser playtesting. The owner performs hands-on visual and hardware review.
- Work on isolated branches/worktrees, preserve others' work and keep the existing release usable. Check current branches, PRs and ownership before editing. With multiple agents, assign distinct ownership and one integration lead; do not duplicate engine implementations or independently redesign shared interfaces.

This instruction supersedes the old V3 priority of 100,000-agent GPU compute and earlier permission to deliver a native-only application. Prioritize browser delivery, behavior and whole-encounter correctness. The foundation need not be MIT-only. You are authorized to evaluate, select and implement an eligible browser foundation without asking me again about routine technical decisions.

V3 development may proceed in isolation while V2.1 owner/release checks remain open. Preserve those release gates; do not present pending checks as passed. Do not stop implementation merely to wait for a manual playtest.

## 2. Reconcile the investigations and current repository state

Fetch the repository and inspect current branches, releases and work ownership. At the 15 December 2026 documentation update, production has released V2.1.0 at main commit `99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d`. The earlier engine investigation is on `research/v3-open-engine-evaluation`, with historical evidence pinned at `57b10ea47bf7810ea1d4722e1eb690e4f1fea909`; that is not the current production baseline.

Before executing this handoff, finish and inspect the independent investigation on `feat/astra-foundation-benchmarks`, then reconcile its findings with the earlier research and the scenario suite. Reuse applicable completed probes and results. Do not duplicate that investigation or treat the older candidate recommendation as a decision that overrides newer evidence.

Read AGENTS.md, HANDOVER.md, ROADMAP.md, the architecture documentation, and these files from the research branch:

- `docs/research/v3-open-engine-evaluation/README.md`
- `docs/research/v3-open-engine-evaluation/model-evidence.md`
- `docs/research/v3-open-engine-evaluation/skeptical-review.md`
- `docs/research/v3-open-engine-evaluation/next-session-brief.md`
- The candidate reports, results and reproduction scripts in that directory.

If the research directory is absent from your checkout, retrieve that branch/commit. Recover repository work from GitHub if temporary workspace files are missing. Run the applicable existing baseline before implementation and record which source revision it tested.

Do not repeat the engine catalogue or replace executed evidence with README claims. The following are earlier observed findings, tied to their recorded revisions. Check the current source and independent results before carrying an old defect or limitation forward as a current fact:

- V2.1 has substantial formation/retreat repairs and a passing 108-test baseline. The resolver at the audited revision nevertheless exhibited endpoint tunneling and descending-only body collision; the capability model at that revision lacked important cross-era semantics.
- Legiomachia has working mounted controllers, but stock Mongol definitions fail to activate archery; group retreat and phalanx-specific wiring have separate defects. Treat it as a selective donor, not an automatically reliable replacement.
- FLANKS builds, passes six headless integration tests and completed a 4,000-soldier, 90-second observation. Its implemented repertoire is four foot roles. Those results do not establish cavalry, modern combat, or its advertised maximum scale.
- Recoil executed a repeatable native movement/order/visibility fixture. Historical combat, human/horse animation and BattleLab integration remain unproved. Its existing robot probe is not the V3 acceptance test.

## 3. First milestone: establish the browser foundation and reuse choices

Use the reconciled investigation evidence from section 2 and the reuse shortlist in the browser/AI note. Run only the bounded proofs needed to resolve an actual choice. Evaluate existing browser-capable mechanics, navigation and decision components before writing equivalents; record specific adoption/rejection reasons. Native Recoil/Circuit and legacy-game implementations remain comparative references or selected donors. A complete native engine port is not a prerequisite or an assumed shortcut.

Use dozens of agents and minimal, inspectable policies to prove the extension paths. A scripted state transition can establish feasibility here; it does not satisfy the later autonomous behavior tests. Full doctrine tuning and information/command depth follow foundation selection. Build one small connected scenario demonstrating:

- Readable foot and horse/rider poses during movement, turning, stopping and weapon/protection actions. Piece-based animation available in the selected browser runtime or another suitable pipeline is acceptable; imported skeletal GLTF is not mandatory. Static proxies sliding over the ground are insufficient for this gate.
- Group orders with local execution and a demonstrated interruption/recovery path.
- Distinct mounted missile and mounted shock behavior, plus contextual protection for a shield-bearing foot profile.
- A target that enters/leaves visibility and a simple last-seen record available to the controller.
- Correct ranged resolution, finite resources, reload/recovery availability and a meaningful end condition.
- A simple usable launch flow, scenario save/load and an inspectable event trace or replay.

Keep each material unresolved choice to a bounded implementation attempt and focused remediation pass, then record the decision. Record environment/setup failures separately from evidence of unsuitable behavior. Do not expand the proof into a general engine rewrite or broad asset conversion project.

Compare candidate components with the existing browser evidence under the same behavior and workload contract. Prove Worker/headless integration, seeded scheduling, state ownership and save/replay. Reuse completed evidence. Select a coherent stack and continue; do not build multiple complete V3 products or adopt every library on the shortlist.

Record the decision in `docs/architecture/v3-foundation-decision.md`, including actual reused facilities, custom code, engine overrides, content workflow, delivery cost, failures and evidence:

- Select a browser-capable foundation/component set that materially reduces custom work while meeting the required model, delivery and inspection contracts.
- Keep or write a bounded custom component only when the reuse comparison demonstrates a concrete gap or disproportionate integration cost.
- Mark unsupported or untested capabilities honestly. A successful native probe or attractive crowd demo cannot close browser delivery, formation or performance gates.

Then continue implementation on the selected browser foundation. Do not end the implementation task with only a recommendation. Document any required architecture changes and update AGENTS.md and the roadmap explicitly. Preserve existing contracts until that documented change and retain headless simulation, controlled randomness, reproducibility and inspectability.

## 4. Build a compact, coherent battle model

Separate equipment capabilities, dated doctrine/training profiles, and current situation. Use group intent with individual/local execution, with clear ownership of orders and state transitions. Avoid competing controllers overwriting one another.

Mechanics define legal actions and effects; AI selects proposed actions using permitted knowledge. Build the decision layer from appropriate state machines, behavior trees, utility scoring and bounded planning. Budget higher-level decisions per group/command rather than per soldier per render frame. Use deterministic work quotas and simulation-time scheduling, explicit overload fallbacks and traceable reasons. Follow the browser/AI note for concrete reuse candidates, information tests and replay requirements.

Aggregate fatigue, disruption and willingness states, simple contact memory, and incapacitation or coarse capability loss are sufficient when they produce the required observable behavior. Detailed injuries, reporting networks and extensive doctrine calibration are later work.

Minimum systems:

- **Movement:** footprints, traversability, bounded acceleration/braking/turning, spacing, cohesion, fatigue, obstacle handling, blocked-order recovery and regrouping. Groups must survive turns, passages, contact, losses and changed orders.
- **Knowledge and command:** group-level contacts with age/uncertainty, observations/reports, order receipt and local fallback. The observer may see the world; tactical AI must not read hidden live enemy positions. Cosmetics-only fog does not satisfy this.
- **Weapons and timing:** equipment-specific opportunities, facing/arcs, posture/motion constraints, readiness, consistent cadence, finite inventories and meaningful reload/recovery. Support equipment capabilities without forcing every actor into one exclusive role and cooldown. Use continuous segment/time collision or a verified equivalent; test both fast and close shots and obstruction ordering.
- **Protection:** distinguish concealment, physical cover, armor and shield coverage. Threat type, direction, exposure and posture must matter through one authoritative state shared with presentation. Do not reuse an arbitrary universal armor multiplier across unrelated threats.
- **Disruption and recovery:** temporary suppression/disruption, cohesion, injury/capability loss and willingness to continue are distinct. Incoming threats can change behavior without a casualty. Expose uncertain response assumptions rather than hiding them in damage.
- **Resources and mounts:** finite ammunition, initial readiness, endurance and mount condition. A combined horse/rider agent with a mobility-loss or dismounted state is sufficient initially; preserve person accounting across transitions.
- **Resolution:** objective completion, organized withdrawal, inability to continue, disengagement or an explicitly unresolved horizon. Retreat exits must work; the map edge must not invisibly trap mobile troops.

Use fixed simulation time or the engine's verified equivalent, controlled random streams and recorded commands. Presentation frame rate and supported playback speeds must not silently change the rules. Replay/checkpoint state must include relevant AI knowledge, orders, resources, formation state and randomness, not just visible positions.

## 5. Make the units recognizable

Start with a small reference roster that proves these behaviors:

1. **At least two historically distinct infantry profiles.** Choose dated, sourced equipment and organization that justify different spacing, formation, protection, maneuver or recovery policies. Labels, colors and damage bonuses are insufficient.
2. **Shield-bearing infantry.** Supported states include carried/running and threat-facing protection. Perceived missile threats should cause appropriate eligible reactions; protective facing/coverage and movement/attack consequences must agree with the displayed pose. Overhead group protection is only available to profiles equipped and trained for it.
3. **Mounted missile troops.** Reposition and use weapons under supported motion/orientation conditions, manage distance and resources, and withdraw/regroup coherently. Individual shooting while moving away does not prove a coordinated feigned retreat.
4. **Mounted shock troops.** Distinct preparation, commitment, contact and recovery/disengagement, constrained by approach, terrain, speed, readiness and cohesion.
5. **Modern dismounted teams.** Situation-dependent spacing/posture, coordinated member/subgroup activity, exposure management, fire discipline, finite ammunition and recovery. They must not behave as modern-looking archers independently pursuing targets.

Share physical rules where appropriate. Distinct equipment, training and policies should create the differences. Do not invent ethnicity-based combat bonuses or portray doctrine as flawlessly executed in every circumstance. Tie consequential rules to sources, reconstruction notes or explicit abstractions.

## 6. Stage the Marine-versus-era size sweep after the mechanisms work

Use this after mechanism tests, the exact Marine-profile peer control and the reused opponents qualify. Keep Mongols as a leading example, and reuse classical, medieval, Napoleonic and WWII profiles from the suite. Freeze a synthetic 40-person Marine roster; vary opponents through the declared 100, 250, 500, 1,000, 2,000, 4,000 and 8,000-person ladder where runtime capacity qualifies. Do not tune the model to produce a chosen winner or equal win rate.

Create a versioned baseline manifest: a researched thirteenth-century Mongol force profile with explicitly selected mounted roles, against a dated, documented modern dismounted Marine element. State counts, equipment, group structure, mission, map scale, starting awareness/readiness, carried resources and duration. Start with fixed daylight, finite ammunition, no automatic resupply and no off-map support. Keep the Marine roster and its permitted support fixed. Added Marine aircraft, artillery, vehicles or other assistance require explicitly named variants. Preserve any guns or vehicles already declared in the selected opponent era's qualified roster and composition rule.

Use terrain with room to maneuver and leave. The primary comparison is a declared hold mission, initially proposed at 20 simulated minutes, with fixed supplies, knowledge, terrain and opponent composition/deployment rules. Report outcomes versus opponent size, alongside assigned, arrived, engaged and withdrawn counts. Holding against an assigned force is not defeating every member. Unsupported larger sizes are untested workloads, not military conclusions. Keep selected terrain, ammunition and passage variants separate; follow the suite for compact sampling and nonmonotonic outcomes. Do not give an isolated Marine element the undeclared support of a modern military.

Clearly label documented facts, disputed evidence, reconstruction and game abstractions. Use a verified equipment snapshot rather than calling an old roster current. Treat unfamiliar-threat and mount responses as uncertain assumptions. Repeated random seeds measure stochastic variation within a model; separately vary a few consequential assumptions.

Report conditional results and explanations. Do not claim a validated real-world casualty ratio for a battle that never occurred.

## 7. Deliver an understandable sandbox

Provide a usable route from launch to a preset battle, with reference-profile selection, composition and the supported mission/terrain/resource settings. Simple controls and versioned scenario files are sufficient; reuse the existing editor where economical. Include pause, speed control, reset/reseed, scenario save/load, repeatable replay/review and outcome export. Document any differences in replay seeking or branching from V2.

The inspector should explain consequential behavior: current order, perceived threat/contact, readiness, ammunition, protection, cohesion and the reason for a transition. Keep internal coefficients behind an advanced view. Preserve useful existing assets, scenario data and inspection concepts where integration is economical; validate imports and explicitly identify unsupported legacy semantics.

Deliver a usable browser launch/save/load/replay workflow and state the tested browser/device envelope. Preserve a functional local mode; optional cloud jobs, recorded replays or live remote simulation may supply battle results under the cloud policy. A browser-only installation path remains required. Prove packaging and startup for any Wasm component. Keep GitHub as the development/release source, retain current GitHub publication until real backend assistance qualifies, and then publish planned/owner-requested releases to Sites with pinned provenance and the existing review gates.

## 8. Verification, scale and completion

Define observable pass/fail expectations before tuning each behavior. Extend the existing research fixtures into automated regressions where applicable. Test:

- Fast and close projectile hits, intervening cover/walls, protection direction, cadence and resource conservation across supported timing/playback settings.
- Hidden-target knowledge boundaries and stale contacts, including after replay/restore.
- Distinct role behavior under the same relevant conditions, interrupted orders, depletion, losses, regrouping and exit.
- Obstructed routes, invalid/unreachable goals, crowded passages and prolonged contact; no invalid numeric state, dead-target pursuit, ghost attacks or unexplained oscillation.
- Repeatability within the claimed runtime/build scope and complete state restoration if checkpoints are used.
- Complete encounters and a continuous stress fixture of at least 20 simulated minutes with scripted order changes and no world resets. Test repeated reset/load cycles separately for leaks; ordinary encounters may terminate earlier. Check resource/memory growth and late movement behavior, not merely startup.
- The actual launch/save/load/replay flow through automated checks, with scripted captures for owner review. Log failed and blocked checks honestly.

Start with small diagnostics, then qualify the suite's main group-battle sizes. Increase independently tasked formations, fronts/objectives and command/traffic interactions, not only headcount. Verify the 2,000-person urban district and 4,000-person repeat with vehicles, and selected 8,000–10,000-person field/passage workloads. Declare hardware, build and fidelity, and report watchability as well as headless completion. These are targets, not existing performance claims; an unmet target stays open and cannot be replaced silently by a small successful extract. Run continuous 20-minute stress at representative group scale without resets. Defer 100k GPU and million-agent aggregation.

Initially keep one simulated person equal to one person; declare mounted representation. Report represented, individually simulated, present, living, incapacitated, withdrawn and rendered counts with consistent meanings. Never infer survivor counts from allocated records or compare unlike workloads as engine benchmarks.

Deliver the chosen implementation, source/provenance records, scenario manifests, automated evidence, foundation decision, supported launch instructions and a short owner playtest checklist. Update HANDOVER.md, CHANGELOG.md, ROADMAP.md and relevant issues; open a reviewable PR with runnable build artifacts. Promote a release only after its applicable automated and owner gates are met.

Work through the milestones without routine approval pauses. If a genuine blocker prevents completion, commit a reproducible checkpoint with the exact failure, completed evidence and next command. The intended result is a playable V3 candidate whose different units behave coherently and whose outcomes can be explained.
