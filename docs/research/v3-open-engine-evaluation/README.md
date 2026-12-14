# BattleLab V3: open-engine investigation and model decision

**Research checkpoint: 14 December 2026.** This is an evidence pack and decision proposal, not a V3 release or an implemented Mongols-versus-Marines simulation. All engine tests were automated/headless; there was no manual browser playtest. No runtime, scenario or production asset was changed in BattleLab.

## Recommendation

Make V3 a **behavior and model upgrade before a scale upgrade**. Retain the useful scenario authoring, inspection, presentation and replay concepts, while redesigning the combat and tactical contracts that do not support the intended experience. Reuse tested engine facilities wherever they remove substantial foundational work.

**A wholesale switch to Legiomachia or FLANKS is not justified by the current evidence.** Legiomachia has useful mounted controllers alongside demonstrated behavior-wiring defects. FLANKS passed its corrected headless tests and contains useful infantry mechanisms, but its current role coverage does not meet the cross-era goal. **Recoil is the leading native foundation to test further**, because its documented sensing, weapons, orders and RTS infrastructure may remove broader foundational work. Its local probe establishes execution feasibility, not superiority over FLANKS. It is not yet the selected production replacement: historical formation policies, melee/mounted behavior, finite resources, the human/horse asset path and inspection/replay integration still need a small complete demonstration.

The next development instruction should authorize **one bounded Recoil proof slice evaluated against the same behavior contract as the browser path**, followed by a recorded engine decision. It should not authorize two parallel V3 products or a broad content migration. Favor Recoil if ordinary game-level extensions deliver the slice while avoiding substantial navigation, sensing, collision and order infrastructure we would otherwise maintain. Favor the browser path if the same small model remains simpler there and native integration requires pervasive bypasses or engine surgery.

This is a concrete decision gate, not an indefinite postponement. The proof must show an entire encounter, including interruption, lost targets, resource depletion, recovery and an end condition. Failure to meet the gate should produce a specific scope decision, not a new round of framework browsing.

**Hard eligibility rule:** the end product uses free/open-source code and appropriately licensed reusable content. No paid or closed-source engine fallback, including commercial historical game mods. Native delivery is eligible; browser convenience is a product advantage, not a reason to ignore a better foundation. A public repository is not itself a license. Copyleft code is eligible; integration must honor its actual terms rather than assuming everything remains MIT.

## 1. What was built after the movement complaint

The inspected V2.1 branch is `feat/astra-v2.1` at **e3e0a6b463c5fd8f059292938c0b971243c4cdd8**. Main/live remains V2.0 at **d46f6b1408df8c5b1cec2e87c3ecb55e242c01a2**. The branch heads were rechecked during this investigation. Do not confuse preview fixes with deployed behavior.

V2.1 made substantive changes: group objectives and commitment, bounded local pursuit, formation frontage/rank handling, shared crossing routes, group retreat/rally, withdrawn-survivor accounting, stalemate closure, presentation interpolation, and full-battle/replay regression coverage. Those are valuable repairs. They do not add a complete knowledge model, modern suppression, magazine/reload semantics, contextual shield posture, or doctrine-specific mounted archery. [Pinned handover](https://github.com/edvaisman/BattleLab/blob/e3e0a6b463c5fd8f059292938c0b971243c4cdd8/HANDOVER.md).

The original engine audit explicitly chose a new TypeScript core that **synthesized architectural patterns**, prioritizing a zero-install browser product, permissive code and future GPU-compatible data layout. It excluded Pyrogenesis/Recoil as desktop GPL foundations. It did not adopt a working historical battle game and then inherit all its unit behavior. That is the concrete mismatch with an expectation that an existing engine would already supply the basics. [Original decision](https://github.com/edvaisman/BattleLab/blob/e3e0a6b463c5fd8f059292938c0b971243c4cdd8/docs/research/engine-and-asset-audit.md).

The expectation that basic movement and recognizable unit behavior should work is reasonable. The correction is to assess reuse at the level of **working integrated mechanisms**, rather than assuming that a renderer, pathfinder, data layout or impressive crowd count supplies the game model.

## 2. Executed evidence

Full scripts, pins, small results and qualifications are linked below. These workloads differ; their wall times must not be used to rank engine performance.

| Subject | Executed work | Observed result | What it establishes |
|---|---|---|---|
| BattleLab V2.1 | Frozen-lockfile install, typecheck, 108 tests, production build | All baseline gates passed on the pinned source. | Existing implementation is reproducibly buildable; passing tests do not fill unmodeled capabilities. |
| BattleLab projectiles | Five controlled synthetic projectile fixtures against unchanged production integration/collision code | Endpoint controls hit; a segment crossing a unit between ticks misses; a low rising shot also misses. | Current resolver cannot safely become a direct-fire model by raising arrow velocity. |
| Legiomachia mounted roles | 21 real 90-second simulations: seven variants at three seeds | Stock Mongol mounted archers fire zero arrows; adding both the skirmish flag and range restores moving fire. Heavy cavalry follows a distinct charge/contact/withdraw controller. | A useful mounted-archery path exists, but stock content does not correctly activate it. |
| Legiomachia full era | Stock and experimental 466-initial-agent Mongol/Eastern scenarios | Mongol mounted arrow launches change from zero to 956 after the two-field definition repair. | An integration defect materially changes behavior; shot count does not validate doctrine or a winner. |
| Legiomachia characterization | Phalanx direction, regiment retreat, close-range bullets and fast synthetic projectiles | Stale field assumptions disable the phalanx special multiplier and break group retreat; projectile edge cases fail. | It is unsafe to adopt advertised features without executing their complete path. |
| Recoil native | Two 60-second runs; 24 moving robots plus one stationary enemy; move, interrupt, return and LOS sampling | Both finish; all return near original goals; selected-state hashes match; LOS changes. One intermediate goal remains unresolved. | Real native simulation and instrumentation are feasible. This is a narrow mechanics probe, not a historical/combat test. |
| FLANKS native | Six upstream headless integration tests plus an extended 90-second contact scene | **6/6 passed.** The 4,000-soldier scene completed 2,700 ticks, exit zero, outcome undecided; 35-second hold and 55-second maneuver reached; held-centroid drift 2.23 m across 20 seconds, without a quality threshold. | Formation/contact code runs beyond its short default tests. It does not supply mounted/modern doctrine. |

The [FLANKS result](flanks/research-result.json) preserves the final success and the resolved setup problems: missing native development files, inherited log filtering and a missing LFS heightmap. Its upstream integration tests cover at most twenty simulated seconds and primarily hashes/CLI behavior; 143 additional source-level test declarations were inventoried but not executed in this task.

### The projectile defect in plain language

At a 0.05-second update, a synthetic projectile moving 800 m/s travels 40 m. In the probe, a target at 10 m is crossed but receives no damage; a target at the final 40 m position does receive damage. At the same speed with a shorter step ending at 10 m, the first target is hit. The current code also restricts agent collision to descending projectiles.

This is a controlled implementation diagnosis, not a claimed specification for a particular firearm. It demonstrates why speed, damage and range sliders are insufficient. The fix is a suitable continuous segment/time collision model, with correct ordering against terrain and protective geometry. Raising the entire world tick rate is not the appropriate general solution. See [BattleLab evidence](battlelab/README.md).

### The donor-code lesson

Legiomachia's individual mounted-archery controller and heavy-cavalry controller are genuinely different. That is valuable reuse material. However, the named Mongol units omit the fields that select and parameterize that behavior. A separate group feigned-retreat path reads nonexistent live-state and map-extent fields and fails to update the authoritative order. The phalanx path reads the wrong facing field. These defects can coexist with an apparently convincing battle and passing smoke/build checks. See [executed findings](legiomachia/FINDINGS.md).

Repairing those faults may be straightforward; establishing robust interaction among the repaired systems takes additional testing. Importing the entire donor would also import its assumptions about information, resources, combat and time.

## 3. Pros, cons and adoption roles

| Option | Main advantages | Main costs and risks | Recommended role |
|---|---|---|---|
| **BattleLab browser shell with redesigned model and audited components** | Existing authoring, web access, rendering, licensed asset pipeline, Worker isolation and inspection/rewind work; direct control over a compact teaching model. | We own the integration and much of the tactical foundation. Every borrowed component must agree about time, units, knowledge, lifecycle and authority. Existing interfaces may need redesign. | Comparison baseline and viable fallback if native integration proves costly; browser delivery is a real product advantage, not a default engine decision. |
| **Recoil native game/module** | Existing integrated RTS world, navigation, orders, sensing, weapon infrastructure and headless execution. Can move foundational maintenance out of our bespoke core. | Native packaging; new game-level historical behavior; animation/content pipeline; exporting and explaining state; rewind and version compatibility; GPL obligations. Generic engine defaults can still be unsuitable. | Leading native challenger. Build a small complete slice before migrating. |
| **FLANKS as full foundation** | Executable formation/contact model, explicit defense direction, swept arrow collision, separate simulation/view plugin groups; permissive code. | Early prototype; four foot roles and packed type assumptions; no implemented cavalry/firearm framework to inherit. Native Rust/Bevy and asset/tooling migration. Some audio is under separate terms. | Selective mechanism/reference donor; possible foundation for a narrower infantry scope; full cross-era switch not justified yet. |
| **Legiomachia as full foundation** | Browser JavaScript, broad illustrative roster, distinct mounted controllers, MIT code, short iteration loop. | Demonstrated wiring/API defects; projectile limitations; no inherited historical calibration; a variable-step browser loop differs from fixed-step research execution. | Targeted behavior donor after repairs and contract tests. Avoid wholesale adoption. |
| **0 A.D./Pyrogenesis** | Historical asset ecosystem and existing RTS game/simulation. | RTS abstractions do not automatically deliver the requested continuous regiment combat or cross-era model; desktop GPL engine and migration cost. | Continue using licensed art and reviewing relevant components. No new runtime benchmark in this pass. |
| **Godot or a navigation library alone** | General-purpose open tooling or reusable pathfinding/avoidance components. | Supplies a lower layer; doctrine, formations, perception, combat coupling and historical interpretation remain ours. | Tools when a specific gap warrants them, not an answer to inherited battle behavior. No new runtime benchmark here. |

The last two rows are source/design screening, not experimentally ranked contenders. This pass did not run every open engine. Existing competitive game balance is not evidence for this counterfactual: it optimizes its own units, maps, objectives and intended challenge.

Recoil's human/horse visual path is an explicit feasibility gate even though AAA appearance is out of scope. The current documentation describes GLTF support as experimental, says skinning was not retested after initial implementation, and says embedded animations are unsupported. A simple clear pose pipeline may suffice, but it must be shown with the intended content rather than inferred from robot movement. [Official import guide](https://recoilengine.org/docs/guides/getting-started/blender-gltf-import/).

## 4. Mongols versus Marines: what we actually need

The comparison is a strong **integration stress case** because it exercises very different mobility, information, protection, organization and weapons in the same world. It cannot establish predictive historical accuracy: the battle did not occur, and some decisive human/animal responses are not calibrated by the consulted evidence.

Use a versioned scenario manifest: dated forces and equipment; explicit counts and attachments; mission; terrain and exits; initial readiness/knowledge; carried resources; duration; permitted withdrawal and completion conditions. A dismounted Marine element with specified carried equipment is one experiment. The full supported capabilities of a modern military are another. Do not silently include or exclude aircraft, vehicles, artillery or resupply.

Primary historical accounts support treating Mongol forces as organized, variably equipped and constrained by information and mounts. They do not justify an endless stream of identical riders or a fixed light/heavy ratio. Official Marine doctrine supports coordinated groups, imperfect information, resource discipline and the distinction between concealment and protection; it does not prove flawless execution or verify a current equipment roster. The [model/evidence memo](model-evidence.md) gives bounded source summaries, exact locators and uncertainties.

### Minimum useful representation

| Needed distinction | Adequate first model | Excess detail to defer |
|---|---|---|
| What a group knows | Group contacts with observed position, age, uncertainty and communicated reports; local observations can update them. | Individual visual cortex or full acoustic simulation. |
| How groups coordinate | Intent, role assignments, delayed order receipt, local fallback, interruption and regrouping. | A strategic command bureaucracy for a short encounter. |
| How bodies move | Bounded speed, acceleration/braking/turning, footprint, terrain costs, stamina and group spacing. | Joint-level physics and exact muscle dynamics. |
| Mounted versus foot | One horse/rider agent with different movement capabilities and a mobility-loss/dismounted state where required. | Veterinary detail and separately simulated limbs. |
| How weapons interact with movement | Facing/arc, readiness, coarse aiming opportunity, movement/posture constraints, consistent shot timing and collision. | Full internal weapon mechanics or cartridge chamber simulation. |
| Why fire changes behavior | Explicit temporary disruption/suppression and recovery, separate from injury, cohesion and decision to withdraw. | A speculative detailed psychology model. |
| Why resources matter | Remaining ammunition, magazine/reload availability where relevant, mount condition and finite endurance. | Whole supply chains unless the scenario spans them. |
| Why protection works | Coarse coverage/exposure coupled to direction and authoritative posture, with threat-specific applicability. | Detailed wound anatomy and photorealistic injury. |
| Why the battle ends | Objective completion, organized departure, inability to continue, disengagement or unresolved horizon. | An enforced fight to the last agent. |

This is achievable without overwhelming the player. The model should hide implementation complexity while exposing meaningful reasons for action. “Regrouping,” “lost contact,” “reloading,” “protecting against observed missiles,” and “order received” are understandable states. Hundreds of adjustable coefficients are not a useful default interface.

### Recognizable roles, conditional behavior

Mounted missile troops need room and suitable motion to reposition and use their weapons; mounted shock troops need a different preparation, commitment and recovery cycle. Modern teams need distinct spacing, posture, coordinated activity and resource decisions. Shield-bearing infantry needs supported carried/protective poses tied to actual coverage and mobility.

These are equipment/training/context policies, not nation-name bonuses. “Arrows nearby → shields up” must depend on a perceived threat and an eligible shield/posture. It should not grant protection to an unobserved attack from any direction. Conversely, running with a shield in a carried position should affect both its visible placement and the protection calculation. Overhead group protection is an additional supported formation, not a default for every shield user.

The governing architecture can be shared: observe, select a group intent, execute local movement/weapon/protection actions, update consequences, explain transitions. Distinct policies and capabilities then make units recognizable. Generic unconditional nearest-enemy pursuit does not.

### Avoid designing a predetermined result

The spectacle need not be a fair fight. If a declared setup yields an overwhelming advantage, keep that result visible. Interesting experiments come from missions and changed assumptions, not hidden buffs chosen to create a close finish.

The most uncertain inputs deserve alternative model settings: recognition of unfamiliar threats, disruption/recovery, willingness to continue, mount condition, prior information and environmental effects. Repeated random seeds estimate variation **within** one model. They do not capture uncertainty about the model's assumptions. A useful result therefore includes both repeated runs and sensitivity to a few consequential assumptions.

Do not report a precise exchange rate, casualty ratio or winning force size as an established real-world answer. The present investigation has not run a Mongols-versus-Marines battle at all.

## 5. Decision gates for the next session

1. **Freeze the model contract.** Define agent meaning, units of measurement, simulation time, knowledge boundaries, order ownership, capability schema and event trace. Preserve documented facts versus reconstruction/abstraction labels.
2. **Run a thin Recoil feasibility slice.** Use ordinary game-level extensions and simple licensed shapes. Demonstrate a mounted/foot policy distinction, contextual protection, observed-state decisions, finite resources and one complete objective. Record where engine facilities are used or bypassed. Exercise basic human/horse poses before committing to the asset pipeline.
3. **Compare against the browser implementation burden.** Use the existing BattleLab and audited donor seams; do not build a second full product. Identify which mechanisms require new foundational code, which can be reused, and where integration is difficult.
4. **Record the foundation decision.** Choose a platform with the evidence and the failed cases attached. Update architecture/roadmap instructions explicitly if the decision changes the old browser-only or GPU/SoA assumptions. Do not quietly violate those production invariants during research.
5. **Build four small behavior families.** Shield infantry, mounted missiles, mounted shock and modern dismounted teams. Complete interruption/depletion/regroup/withdraw cycles before roster expansion.
6. **Stage the counterfactual.** Freeze the scenario assumptions and show the explanation/sensitivity views. Do not calibrate by forcing a winner.
7. **Then scale and conduct owner playtests.** Run complete encounters and extended sessions, with performance optimization checked against behavior invariants. Keep manual visual playtesting with the owner; agents use headless/scripted checks.

The older V3 “100k GPU compute” objective should become a later performance milestone. Aligning every early design around it can lock in the wrong semantics. One simulated person should initially mean one person; if later aggregation is introduced, ammunition, frontage, exposure, losses and information must scale consistently.

## 6. Acceptance tests worth requiring

The [model/evidence memo](model-evidence.md) contains eighteen proposed tests. The highest-value release gates are:

- **Temporal/geometry invariants:** fast shots cannot skip an eligible intervening target or wall; emitted shots/resources are consistent across supported simulation speeds; protection uses the same pose/direction visible to the user.
- **Knowledge invariants:** a hidden live target's exact state is unavailable to tactical decisions; old contacts become uncertain; reports and orders have declared delays.
- **Behavioral contrasts:** mounted missile and shock groups respond differently to the same situation for stated reasons; different shield infantry profiles select supported states; a modern team coordinates actions instead of acting as unrelated identical shooters.
- **Resource and recovery invariants:** depletion changes available actions, reloading consumes time, interrupted orders can resume or be explicitly replaced, broken cohesion can recover, and a withdrawing group can exit.
- **Whole-encounter closure:** no NaN goals, dead-target pursuit, indefinite boundary pinning, ghost attacks or unresolved loops hidden by a timer; a horizon outcome is labeled unresolved when appropriate.
- **Explainability and sensitivity:** important state changes have a recorded cause; changing a declared assumption changes only the systems it should; stochastic variation and assumption uncertainty are reported separately.

These are proposed gates unless a linked result explicitly reports execution. A build pass or deterministic repeat is useful verification, not a substitute for the behavior and validity gates. The distinction follows general simulation practice, including intended use and validation domain in [NASA-STD-7009B](https://standards.nasa.gov/standard/nasa/nasa-std-7009); no NASA compliance process is proposed.

## Evidence pack and scope

- [Current-core gap audit and projectile/baseline tests](battlelab/README.md).
- [Legiomachia measured findings, scripts, definition experiment and source integrity](legiomachia/FINDINGS.md).
- [FLANKS source, build and longer contact review](flanks/FLANKS_REVIEW.md).
- [Recoil real native execution, fixture and qualifications](recoil/README.md).
- [Historical/modern model and primary-source evidence](model-evidence.md).
- [Independent skeptical review](skeptical-review.md).
- [Next-session brief](next-session-brief.md), a planning input for tomorrow's implementation prompt.

No upstream project was changed or contacted. No production branch was merged or deployed. This research branch preserves results and reproducible fixtures; binaries, dependency trees, upstream source archives and unapproved art/map files are excluded.
