# BattleLab: a compact acceptance suite for a reusable battle foundation

**Design status:** Proposed acceptance specification, 15 December 2026. These scenarios and checks have not been implemented or executed by this document. Counts, maps, time limits and pass conditions below are proposed engineering fixtures, not reconstructed historical strengths or measured capabilities.

**Purpose:** Make it straightforward to ask, “What if these forces fought in this situation, with these constraints?” and watch a coherent, inspectable encounter. Qualify the shared foundation across a useful range of land battles; avoid building six unrelated demonstrations.

This supplements the [V3 implementation prompt](../prompts/v3-implementation.md) for the next handoff. It does not interrupt or replace the independent foundation investigation on the separate foundation-benchmarks branch. Complete and inspect that investigation before reconciling the implementation handoff. The initial playable slice can remain the small infantry/mounted roster already proposed. The broader suite below defines when we may call the land-battle foundation reusable.

## 1. Recommended scope and definition of completion

Use **six scenario families, eight tiny mechanism fixtures, selected controlled variants, and one genuinely new scenario after the core is frozen**.

The supported domain should cover tactical land engagements involving people, formations, horses, crewed weapons, and a minimal set of ground vehicles; melee, direct fire and a coarse area-fire capability; terrain, exterior cover and concealment; finite supplies; and missions that can end without annihilation.

Most new requests within this domain should require research and content definitions. A new tactic should fit a bounded behavior module. Flight, naval movement, sophisticated indoor fighting, electronic warfare and multiday campaigns remain new physical or operational domains. Their eventual addition should be local, but this suite cannot establish that they are already supported.

Free/open-source foundations and required code remain mandatory. Assets need compatible, recorded provenance. No paid or closed-source runtime or required proprietary gameplay service. All project specifications, source, evidence and handoffs belong in GitHub.

### Three kinds of future addition

| Request                                                          | Expected work                                                                       | Architectural acceptance                                                                      |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Existing forces, different terrain, numbers, supplies or mission | Scenario data                                                                       | No changes to the simulation core                                                             |
| A new historical force using implemented mechanisms              | Dated equipment, organization and doctrine profiles; visual kit; focused validation | No army-name or scenario-name branches in movement, targeting, protection or outcome code     |
| A new tactic using existing observations and actions             | Bounded policy/action module and its tests                                          | Existing scheduling, knowledge boundary, replay and resource accounting still work            |
| A new physical interaction or domain                             | Capability module, evidence and acceptance tests                                    | Explicitly declared missing until implemented; never silently represented as generic infantry |

“No further infrastructure changes for any imaginable battle” is not an attainable promise. “New land-battle combinations mostly become content, and new mechanics have stable extension points” is an appropriate completion contract.

### Correct execution, credible behavior and historical inference are different

1. **Execution:** Do movement, collisions, time, inventories, knowledge and replay obey the stated model?
2. **Behavior:** Do forces respond to equipment, organization, orders and circumstances in recognizable ways?
3. **Inference:** Is a reported outcome robust to uncertainty, and supported within the model's stated application?

Passing software tests cannot by itself validate a counterfactual casualty ratio. Historical accounts guide mechanisms and constrain interpretation; they are not a lookup table of mandatory winners. See the [methodology and historical anchors](#13-methodology-and-historical-anchors).

## 2. The six families

Use one compact base scene per family. Counts include every person once, including platform crews. Mounts, guns and vehicles are reported separately. The same person must not be counted again on dismounting or leaving a vehicle.

| ID  | Family                                                   |                                                        Proposed base size | Primary question                                                                                      |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------: | ----------------------------------------------------------------------------------------------------- |
| S1  | Pikes versus maniples, around the second century BCE     |                                                     256 versus 256 people | Do different infantry systems behave differently through formation, reach, facing and local maneuver? |
| S2  | Shield wall on a ridge, inspired by 11th-century warfare |                                  300 defenders versus 300 mixed attackers | Do protection, combined pressure, shock cavalry, cohesion and pursuit discipline interact?            |
| S3  | Line, square and guns, around 1809–1815                  |                 Approximately 600 people per side, plus a few crewed guns | Can units face a real tradeoff among formation, firepower, protection and mobility?                   |
| S4  | Gate, bridge and changing routes                         |     Approximately 160 attackers versus 80 defenders; reuse S2 or S3 units | Can contested movement survive bottlenecks, topology changes, reinforcements and withdrawal?          |
| S5  | A road through a village, WWII-inspired                  | Approximately 48 versus 64 people, one transport and one armored platform | Do peer firearms, information, cover, small teams and crew/platform dependencies work together?       |
| S6  | Mongols versus Marines                                   |        Synthetic 40-person Marine detachment versus 400 mounted opponents | Does the same model remain coherent under severe technological and doctrinal asymmetry?               |

The numbers are deliberately synthetic. A 256-person Roman contingent is not presented as a full legion, and a 40-person Marine fixture is not asserted to be an official platoon table. Each implemented manifest must state its exact roster, date and departures from a documented organization.

Compact fixtures must preserve enough rank depth, frontage and command structure to exercise the claimed behavior. Reducing a historical formation to a handful of people does not preserve every property of the full formation.

### S1 — Pikes versus maniples

**Scene.** A coherent Macedonian-style pike formation and several Roman Republican-style sword-and-shield subunits contest a shallow ridge or passage. Start with the same total headcount so that the organization contrast is easy to inspect, without implying equal combat value.

**Required behavior.**

- Weapon reach and facing constrain which ranks can engage. Several pike ranks may project weapons into the frontage when their reach and spacing permit; ranks beyond effective reach cannot attack through everyone ahead. Do not replace this with a front-rank-only melee rule.
- Pikes require usable alignment and a coherent front. Shorter-weapon groups have their own spacing, local maneuver and engagement conditions.
- Turning, frontage compression, casualty replacement, reserve commitment and formation repair take time and space.
- A flank threat changes actual facing and available support, rather than adding a national bonus to a damage formula.
- A group can withdraw, rally or lose cohesion without every member choosing an unrelated nearest target.

**Minimal variants.**

1. Clear, level approach.
2. The same approach with a shallow depression or obstruction that breaks alignment.
3. The same forces with a lateral threat and an available reserve.

**Observe.** Frontage, formation-slot error, engagement by rank, facing at contact, reserve decisions, unsupported sections, time to reform and reason for withdrawal.

**Acceptance.** The model must expose the claimed mechanism: disrupted alignment changes usable frontage/support; doctrine changes decisions when physical capabilities are held fixed in a diagnostic control. Do not require Romans to win every rough-ground run or pikes to win every level-ground run.

**Historical anchor.** Polybius, Histories 18.28–32, discusses the contrast between the phalanx's concentrated front, suitable ground and Roman subunit flexibility. Use this as an ancient analysis with its own perspective, not as numeric calibration or a universal law of superiority.

### S2 — Shield wall on a ridge

**Scene.** Approximately 300 shield-bearing defenders hold a slope against an illustrative mix of 120 archers, 120 foot troops and 60 shock cavalry. Use a sourced 11th-century equipment and organization profile. This is a mechanism test inspired by Hastings, not a reconstruction of its strengths, exact tactics or result.

**Required behavior.**

- Shields have carried, moving and protective states with appropriate directional coverage and action costs.
- Eligible troops react to perceived missile threats after a modeled perception/action delay. They do not know every arrow's destination at launch.
- Shield facing, weapon use and travel direction are related but distinct. Two-handed attacks and full shield protection cannot occur simultaneously unless the declared equipment/action model permits them.
- Foot groups attempt to keep or recover a coherent frontage under casualties and pressure.
- Shock cavalry needs approach space, preparation, acceleration, commitment and recovery. It can abort an unsuitable approach, disengage or fail to reorganize.
- A withdrawing enemy is an observation. It does not automatically reveal whether the withdrawal is deliberate or a rout.

**Minimal variants.**

1. Frontal missile pressure.
2. Identical forces with oblique pressure.
3. An opponent disengages; compare a hold policy with a permissive pursuit policy while preserving physical statistics.

**Mounted-archer control.** Before running S6, reuse this terrain and a compatible preindustrial opponent from this family with the Mongol mounted profile. Use the open apron or a gentler terrain setting with adequate maneuver space and a threatening but survivable opponent; a tightly enclosed ridge could prevent the very behavior being tested. This is a composition variant, not a seventh elaborate showcase. It gives moving fire, distance management and disengagement enough time to become observable before introducing modern firepower. Label the cross-period combination explicitly if equipment dates differ.

**Observe.** Threat detection, protective-state entry/exit, direction of intercepted attacks, carried-state exposure, speed during protection, group cohesion, cavalry speed and turn history, charge abort/recovery, pursuit boundaries and mount condition.

**Acceptance.** A shield's visual pose agrees with the authoritative protection state. Flank and rear exposure remain meaningful. Cavalry does not reverse instantaneously, charge continuously at full effectiveness, or orbit indefinitely without a mission-based reason. Mounted archers demonstrably fire under supported movement/orientation conditions and can leave contact.

**Historical anchor.** English Heritage and Royal Armouries provide the shield-wall, missile and mounted-force context. The interpretation of particular retreats remains uncertain; do not script a mandatory feigned retreat as historical truth.

### S3 — Line, square and guns

**Scene.** Two Napoleonic-style detachments contest a road junction with a low ridge, a few obstacles and room to maneuver. Each has line infantry, a smaller light-infantry element, cavalry and a few guns. Approximately 600 people per side is a workload proposal; crews count within those totals.

**Required behavior.**

- Line, column, dispersed order and square are different spatial/behavioral states, available only to equipped/trained profiles.
- Changing formation needs space, time, communication and sufficient cohesion; there is no instantaneous perfect transformation under contact.
- Firing frontage, readiness, reload, ammunition, weapon arcs and friendly obstruction matter.
- Dense formations and distributed formations have different consequences under the implemented area-fire model.
- Guns depend on operators, ammunition and a valid deployment state. A crew can leave a gun; an abandoned gun does not continue autonomous fire.
- A coarse high-trajectory/area-fire variant is supported by an explicit weapon profile, with observed or last-known aim points and a declared cover/obstruction model. It is not an arbitrary damage circle that ignores intervening structures.
- Smoke can be a simple visibility field with lifetime and density. Its rendered richness is optional; its effect on knowledge is not optional when enabled.

**Minimal variants.**

1. Cavalry threat without the gun threat.
2. Gun threat without the cavalry threat.
3. Both threats together.

Keep a representative combined-arms base run, then use these controls to establish the tradeoff. One crew-loss/replacement sequence and one delayed reinforcement can be small fixtures on the same scene.

**Observe.** Formation choice and transition time, firing participation, reload/resource logs, useful frontage, protection/exposure, crewed-weapon availability, observation loss in smoke and recovery after the threat changes.

**Acceptance.** No formation gives all benefits simultaneously. A square's advantage must arise from coherent outward facing, frontage and engagement constraints, with corresponding movement/fire/exposure tradeoffs; do not grant it an armor or invulnerability flag. Do not require a predetermined counter-table or a specific winner.

**Historical anchor.** The National Army Museum's Waterloo collection discussion illustrates the cavalry/square/artillery relationship and gun-crew dependence. It supports a qualitative test, not fixed combat odds.

### S4 — Gate, bridge and changing routes

**Scene.** Reuse existing fortress assets and S2/S3 units. An illustrative 160-person attacking force attempts to enter and hold an objective against 80 defenders. Use one narrow entrance, a second potential route and a valid withdrawal exit.

**Required behavior.**

- Closed barriers block movement according to the same geometry presented to the user.
- An actual breach or opened gate changes navigation, line of sight and line of fire consistently.
- Groups queue, compress, pass, expand and regroup while exposed to opposing pressure.
- A route change does not leave half a formation executing an obsolete order.
- Friendly reinforcements and withdrawing units can share constrained space without permanent gridlock.
- Wall height, aperture width, river depth/passability and platform dimensions have explicit meanings.
- The scenario can end in capture, successful denial, withdrawal or an unresolved horizon.

**Minimal variants.**

1. Gate open from the start.
2. Gate becomes usable after a modeled breach/opening.
3. The currently preferred route becomes blocked after entry; an alternate route or meaningful blocked-state response is required.

For pure infrastructure fixtures, an externally timed gate event is legitimate and must be labeled. The battle scenario should normally use a declared action causing the opening, not secretly remove the gate to ensure a desired outcome.

**Crossing overlay.** Replace the gate with a bridge and shallow ford, retaining the same passage/withdrawal questions. Foot, horse and vehicle profiles may have different traversability; the brief must state it. Do not implement a river as a universal speed penalty while allowing every actor through.

**Observe.** Every barrier crossing, queue length, sustained lack of progress, passage throughput, group dispersion, time to act on a topology change, withdrawal completion and objective occupancy.

**Acceptance.** Check all relevant barrier faces, not only the front plane. In an unopposed positive control with a verified traversable route, arrival within the declared fixture-specific time/tolerance is mandatory. An intelligible blocked-state response passes only the deliberately unreachable negative control, or a battle condition with a verified obstruction/opposing pressure. A defensive victory caused by a navigation defect fails this test regardless of the final score.

### S5 — A road through a village

**Scene.** A small WWII-inspired encounter between approximately 48 and 64 people. One side escorts a transport through an exterior village corridor; the other contests passage. Include one armored platform and a crewed weapon using explicitly dated profiles. Start with streets, low walls, vegetation, a ridge and opaque building footprints. Room-clearing, stairways and multilevel interiors are deferred.

**Why this is necessary.** An ancient-versus-modern encounter may end before modern team behavior has been exercised. A peer firearm encounter gives observation, suppression, cover, reload and coordinated movement repeated opportunities to matter. The small platform addition tests an architectural boundary that a future “knights versus a tank” request would otherwise expose late.

**Required behavior.**

- Concealment affects detection; physical cover affects exposure/interception. They are not one generic defense multiplier.
- Team elements share an objective, use available cover and coordinate movement/fire under local knowledge. They do not all independently chase the nearest opponent.
- Incoming threats can cause temporary suppression or movement inhibition without injury. Suppression, cohesion, morale and incapacitation are distinct.
- Crew, passengers, equipment and the platform are separate identities/relationships. Loading, unloading, abandonment and loss preserve person and inventory accounting.
- Vehicle dimensions, acceleration, braking, turning, passability and weapon orientation differ from infantry.
- Protection is threat- and direction-dependent. An incompatible attack does not accumulate arbitrary damage until any target is destroyed.
- An immobilized platform can retain a functioning weapon; an empty crew station can disable a function without erasing the hull. Coarse states suffice.

**Minimal variants.**

1. Infantry-only control using the same exterior map and mission logic.
2. Add the declared platform(s), preserving the other conditions.
3. Occluded contact or smoke; lose contact and reacquire.
4. One controlled crew-loss, unloading or immobilization fixture.

The fourth is a tiny scripted setup for a dependency contract, not an additional large battle.

**Modern-profile control.** Before S6, substitute the exact Marine profile selected for that encounter into this map against a compatible peer firearm profile. Reuse the same objectives and observation/cover checks. WWII units alone do not validate a later Marine organization, weapon package or doctrine. This is a roster variant, not a seventh map or scenario family.

**Observe.** Exposure while moving, which contacts are actually known, age of reports, suppression without casualties, group order execution, vehicle/weapon headings, crew dependencies, passenger transitions, objective arrival and withdrawal.

**Acceptance.** Hidden enemies cannot steer AI by their true live position. The vehicle has a distinct physical footprint and capability state. A supply vehicle does not generate ammunition by proximity unless a declared transfer action and stock exist.

### S6 — Mongols versus Marines

**Scene.** A synthetic 40-person Marine detachment against 400 mounted opponents, as an initial integration workload rather than a balanced match. Select one documented Marine period, such as a 2010-era package, and state the exact chosen personnel, equipment and support. Select a thirteenth-century Mongol profile with a declared mix of mounted missile and other mounted roles. Do not claim either synthetic count is a complete historical establishment.

Use the existing Mongol and Marine definitions already validated in smaller or peer-control scenes. The counterfactual itself should mostly require scenario composition.

**Baseline manifest.**

- Dated force definitions, organization, equipment and training.
- Mission and victory conditions for each side.
- Terrain extent, usable maneuver space, cover and legal exits.
- Starting separation, observation, warning and readiness.
- Carried ammunition, recovery opportunities, endurance and initial fatigue.
- What communication each force has and what it can communicate.
- Duration and allowed reinforcement/resupply.
- Initial knowledge of the opponent and assumptions about unfamiliar threats.
- No off-map support or automatic resupply unless explicitly included. Radios do not conjure supporting forces.

**Three principal variants.**

1. **Hold:** open rolling ground, stated carried stocks, a fixed objective and a declared time limit.
2. **Terrain:** the same forces, mission and resources with meaningful broken ground/occlusion.
3. **Passage:** the same roster must reach an exit or cross a route within a stated time, rather than simply remain in place.

Add an ammunition-only sensitivity comparison to one of these. Do not change terrain, surprise, ammunition, numbers and mission together and attribute the result to a single cause.

**Required behavior.**

- Mounted missile troops preserve their role, use permitted firing arcs while moving, manage resources and attempt to recover or disengage.
- Shock-oriented troops have a different commitment/recovery policy.
- Marines retain their team behavior, observation limitations, exposure management and finite supplies.
- Ranged resolution remains correct despite different projectile speeds and preferred engagement distances.
- Mount loss, dismounting, fatigue and exits work with person accounting intact.
- Both sides can abandon an unfavorable fight within their mission/command constraints. A force is not compelled to charge to extinction for spectacle.

**Observe.** Detection and contact timeline, orders and reasons, movement paths, engagement distances, firing opportunities, protection/exposure, resources, mount state, cohort withdrawals, objective success and the assumptions that change the outcome.

**Acceptance.** No chosen winner or 50/50 balancing target. An uneven encounter can be an informative result. Unfamiliar-weapon response, horse behavior and adaptation must be named uncertain assumptions; no automatic “ancients panic at the first shot” or “horses ignore everything” rule.

**Historical anchor.** Carpini's account supplies evidence about organized mounted forces, reserves, pursuit and dismounted capability, but its hostile perspective and uncertain details prevent literal psychological calibration. USMC doctrine supports treating organization, uncertainty and judgment as relevant; it does not validate an imagined cross-era outcome.

## 3. Coverage: why six families are enough to start

P = a primary acceptance opportunity; R = exercised through reuse. The matrix does not imply a feature is already implemented or validated.

| Capability                                                    | S1  | S2  | S3  | S4  | S5  | S6  |
| ------------------------------------------------------------- | :-: | :-: | :-: | :-: | :-: | :-: |
| Distinct formed-infantry doctrine, reach, ranks and frontage  |  P  |  R  |  R  |  R  |  —  |  R  |
| Shields, directional protection and context-dependent poses   |  R  |  P  |  —  |  R  |  —  |  R  |
| Mounted maneuver, shock, moving fire and disengagement        |  —  |  P  |  R  |  R  |  —  |  P  |
| Threat-dependent formation choice and transitions             |  R  |  R  |  P  |  R  |  R  |  R  |
| Direct/area fire, reload, smoke and crewed weapons            |  —  |  R  |  P  |  R  |  P  |  R  |
| Dynamic topology, congestion and withdrawal under pressure    |  R  |  —  |  R  |  P  |  R  |  R  |
| Small teams, cover, concealment and limited knowledge         |  —  |  R  |  R  |  R  |  P  |  P  |
| Platforms, crews, passengers and functional loss              |  —  |  R  |  P  |  R  |  P  |  R  |
| Resource constraints, morale/cohesion and mission termination |  R  |  R  |  R  |  P  |  P  |  P  |
| Cross-era composition and assumption sensitivity              |  —  |  R  |  —  |  —  |  —  |  P  |

Global checks for replay, accounting, hidden-state leakage, long-run movement and rendering independence apply across the suite.

A seventh historical showcase adds little if it repeats the same interactions. Spend the effort on a boundary condition, causal control or unsupported capability instead.

## 4. Eight tiny mechanism fixtures

These require only a few agents or small groups, usually 2–32 people. They diagnose failures that a plausible-looking battle result could conceal.

| ID  | Fixture                                    | Required evidence                                                                                                                                                                                                                              |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Movement, footprint and changing topology  | A verified accessible unopposed goal must be reached within its bound; an intentionally unreachable goal must report blockage; interruption/recovery works; closed barriers cannot be crossed; foot, horse and platform geometry differ        |
| F2  | Contact, facing and protection             | Reach, engagement frontage and active protection match the interaction; front/rear/side and carried/protective controls behave as specified                                                                                                    |
| F3  | Projectile and area-fire timing            | Fast, close, rising and descending shots, moving targets and intervening obstacles resolve in correct time/order; first valid obstruction and resource/cadence rules are honored                                                               |
| F4  | Knowledge and communication                | Lost contact stops true-position updates; identical observation histories, local random streams and external orders, with different hidden movement, produce identical local decisions until new information arrives                           |
| F5  | Formation, order and recovery              | Turns, casualties, leader/subgroup loss, compression and repeated orders preserve coherent ownership; no stale-slot demands or endless oscillation                                                                                             |
| F6  | Resources, people and platform transitions | Ammunition/fatigue and crew/mount/passenger changes reconcile; suppression need not cause injury; withdrawn people remain distinct from dead                                                                                                   |
| F7  | Clock, replay and presentation             | For the same build/runtime, manifest, seed and commands at matching simulation ticks, authoritative-state digests match across rendering on/off, camera/graphics settings and playback speed; save/load and review preserve the relevant state |
| F8  | Objectives and termination                 | Hold, capture, deny, escort, exit, reinforce and disengage rules work; an unreachable enemy or timeout is handled explicitly                                                                                                                   |

Fixtures are suites of meaningful boundary cases, not a promise that exactly eight assertions suffice. Reuse one harness with parameterized inputs where the mechanism is the same.

Useful analytical or independent reference checks include known projectile intersections, simple resource conservation and known traversable geometry. Comparing two adapters that share a buggy rulebook does not independently validate that rulebook.

## 5. What counts as passing

### Hard invariants

- Finite state, legal references and valid lifecycle transitions.
- No unauthorized movement through intact barriers or combat by absent/incapacitated entities.
- Ammunition, crew, passenger, mount and person accounting reconcile.
- Per-unit decisions respect the knowledge boundary.
- Reported result and visible meaningful state agree with the authoritative simulation.
- Reproduction succeeds within an explicitly declared runtime/build scope; do not promise cross-engine bitwise identity.

Numeric tolerances must be expressed in world units and fixed before the run. A tolerance should not be broadened merely to hide a failure.

### Behavioral checks

Each check requires evidence that its trigger occurred. A run with no incoming arrows cannot pass the shield-reaction test; a group that never loses contact cannot pass the memory-expiry test.

Require an observable response within a documented model interval, accounting for perception, command and action delays. Examples include adopting protection, stopping fire at depletion, changing formation, beginning recovery, acting on a newly available passage or reporting an unreachable order.

Use declared fixture-specific arrival, cohesion and stall definitions. An engine may move groups differently while satisfying the contract; do not impose an arbitrary shared numerical threshold that favors one engine's representation.

### Causal controls

- Same physical capabilities, different doctrine: decisions should change in the intended situation.
- Same doctrine, changed equipment or resource limits: available actions and later choices should change appropriately.
- Directional protection disabled: its controlled protection effect disappears.
- Barrier removed: the barrier-caused delay disappears in a geometry fixture.
- Enemy observation denied: actions requiring that observation stop or depend on memory.
- Formation/role labels renamed or recolored: the simulation does not change.
- Mirrored or side-swapped controls: inspect systematic side/order bias. Exact mirrored outcomes require an appropriately symmetric RNG/input mapping; otherwise compare distributions.

Do not require every whole-battle win rate to be monotonic. More troops may increase congestion; extra ammunition may be irrelevant to a battle already decided; a successful withdrawal may lose the field while achieving the assigned mission.

### Repeated runs and uncertainty

Routine regression uses a small, frozen set of diagnostic seeds. Release decisions use a predeclared larger sample for selected comparisons; 32 seeds is a starting engineering sample, not a claim of precise odds. Report intervals and unresolved runs. If greater precision is needed, specify a fresh additional sample and its purpose before examining it.

Separate stochastic variation at fixed assumptions from sensitivity to uncertain inputs such as unfamiliar-threat response, cohesion loss or armor-effectiveness estimates. Repeated seeds cannot repair a wrong model.

Prefer controlled variants plus a few explicit interactions over the full Cartesian product of all eras, maps, sizes and parameters. Priority combinations include gate opening × queued orders × group width; projectile speed × target motion × update phase; limited ammunition × mission deadline × exit access; and lost contact × communication delay × approach direction.

## 6. The minimum foundation capabilities

### A. Composable actors and equipment

Represent people, groups, equipment, mounts and platforms with explicit relationships. A role is not a single mutually exclusive unit-type number that prevents a fighter from having several usable weapons or changing transport state.

Every action has prerequisites, incompatible simultaneous actions, resources, timing and effects. A character cannot receive every benefit of running, reloading, attacking and full protection simultaneously.

Separate physical capability, training/doctrine, mission/orders and perceived situation. Army names identify content and provenance; they do not act as privileged instructions in the core.

### B. Group intent and local execution

Give orders a clear owner. A group or subgroup chooses a plan; local movement executes it with footprint, terrain and collision constraints. Interruption, cancellation, recovery and obsolete-order invalidation are first-class behavior.

Support organization levels sufficient for formation, subgroup and individual roles. Named groups can differ in autonomy and communication. A leader's loss changes coordination through explicit rules, not automatic universal annihilation.

Travel direction, body/mount facing and weapon orientation must be separable where capabilities permit. This enables moving archery, withdrawal while watching a threat, turret movement and directional protection without joint-level physics.

### C. Information

Separate true world state from what an observer or group knows. Observation, recognition, last-seen age, uncertainty and communicated reports are authoritative state and survive replay.

The spectator may see the whole field. Unit controllers must not. Information and order delays can be coarse but meaningful; complex radio propagation is not required.

### D. Environment and consequences

Terrain exposes traversability, speed/endurance costs, height, concealment, cover and damage-state geometry. These affect their actual systems.

Use a heightfield and simple obstacle/cover volumes initially. Complex building interiors, detailed masonry and fluid simulation are not needed for the six families. Rendered walls, collision walls and navigation barriers must agree.

### E. Weapons, protection and time

Support melee reach; direct projectile fire; coarse area fire; facing/arcs; readiness/reload; finite stocks; and valid firing opportunities. Use swept/continuous or otherwise verified collision treatment so fast shots cannot tunnel between samples.

Friendly actors can obstruct fire. Firing policy and physical interception are separate mechanisms, and the fixtures must test friendly as well as hostile intervening bodies. A no-friendly-fire mode must be an explicit game abstraction.

Protection distinguishes shield, armor, physical cover and concealment. It is directional and threat-sensitive at the chosen abstraction. Detailed human anatomy and finite-element armor simulation are unnecessary.

Changing graphical quality, playback speed or camera visibility must not silently alter physics, AI knowledge or damage. Any later simulation aggregation is a distinct tested model, not a renderer optimization.

### F. Cohesion, endurance and ability to continue

Track fatigue, temporary suppression/disruption, formation cohesion, willingness to continue and capability loss separately enough to explain behavior. Coarse states are acceptable if their effects are consistent.

A unit may be alive but unable or unwilling to carry on. Organized withdrawal, rout, rally, surrender if enabled, incapacity and death need distinct semantics. Not all must have elaborate animation.

### G. Objectives and constraints

Use composable mission predicates: hold, reach, deny, escort, preserve, withdraw, capture, survive and timed reinforcement. Define when each side succeeds, fails or remains unresolved, including simultaneous or conflicting conditions.

Supply is finite inventory with explicit transfers and support availability. A tactical resupply point does not imply a strategic logistics simulation. Map exits must have declared consequences; avoiding contact need not count as a bug if the mission permits it.

### H. Inspection and extensibility

Every meaningful transition records the observation, order or condition that caused it. The user can inspect the decision using the information available at that moment.

Scenario creation can use an agent for research and authoring; the battle runtime should use reproducible code/policies. A live language-model call for every soldier is unnecessary and would complicate latency, cost and replay.

## 7. Visual essentials and work that can wait

The relevant distinction is whether a visual conveys a consequential simulation state.

| Essential to watch and understand the simulation                              | Deferred polish                                                             |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Clear foot/mounted/crew/vehicle silhouettes, orientation and readable scale   | Photoreal models, faces, clothing variety and historical ornament           |
| Visible carried/protective shields, ready/firing/reload states and mount loss | Finger motion, joint-accurate poses, detailed straps and armor articulation |
| Distinct advance, stop, charge, regroup, suppression and retreat              | Large animation libraries and cinematic blending                            |
| Readable cover, obstacles, terrain, objective boundaries and available exits  | Rich vegetation, high-resolution textures, elaborate water and lighting     |
| Effects sufficient to locate fire, impacts and relevant smoke                 | Cinematic particles, gore, decorative debris and camera shake               |
| Useful camera, pause, speed control, replay, overlays and group inspection    | Broadcast presentation, cinematic cameras and elaborate sound design        |

An approximate protective sector is acceptable if its limitations are explicit and the pose communicates it. A beautiful shield that is mechanically active in every direction is a correctness defect.

Simple horses with readable gait, turn and mounted-fire states can qualify. Static cavalry proxies sliding through foot troops cannot establish the intended behavior.

## 8. Scale and long-play stability

| Tier                   |                                 Proposed workload | Purpose                                                   |
| ---------------------- | ------------------------------------------------: | --------------------------------------------------------- |
| Mechanism fixtures     |         Usually 2–32 people plus relevant objects | Isolate interactions and boundary conditions              |
| Inspectable encounters |                             Roughly 48–256 people | Understand group behavior and decision traces             |
| Main scenario suite    |                          Roughly 100–1,500 people | Complete missions with multiple roles and groups          |
| Representative load    | Approximately 4,000 individually simulated people | Test sustained contact, group coordination and congestion |
| Optional later stress  |                    Approximately 10,000 and above | Establish practical capacity after behavior passes        |

Counts are workload proposals, not demonstrated performance. The earlier 100,000/million-agent ambitions are deferred.

Use two different scaling questions:

1. **More battlefield:** repeat formations and expand usable frontage/area while preserving world units and local density.
2. **More congestion:** hold the constrained area fixed and deliberately increase traffic.

They test different risks and need separate reports. Do not change weapon range, individual size, speed, ammunition meaning or one-person-per-agent semantics merely to make a larger scene fit.

Report hardware, build, simulated time per wall-clock second, long-tail update time, memory growth and rendered frame pacing separately. An uncapped headless run, a software renderer and a user's GPU establish different things.

Retain a **continuous 20-minute simulation-time movement/order stress fixture with no resets**, including turns, changed goals, passages, contact, losses and recovery. Ordinary battles may end sooner. Repeated short runs or resets do not replace this long-session check; test reset/load leaks separately.

### Foundation completion versus extra scale

Correct mechanisms and the six families at inspectable/representative small battle sizes are essential. Demonstrate the actual capacity around 4,000 as an engineering measurement, and state the supported envelope honestly. Failure to meet an extreme crowd target is not a reason to fake behavior or suspend the useful sandbox indefinitely.

## 9. Minimum scenario card and capability check

The saved scenario needs:

| Field                  | Required content                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------- |
| Identity               | Name, version, authoring date, engine/model revision                                   |
| Forces                 | Dated profiles; people, groups, mounts, platforms and exact attachments                |
| Equipment and doctrine | Available capabilities, weapon/protection profiles, organization and allowed policies  |
| World                  | Dimensions and units, terrain/obstacles, cover/concealment, environmental conditions   |
| Initial state          | Placement, facing, readiness, fatigue, stocks, awareness and known contacts            |
| Missions               | Goals, time limits, exits, loss/withdrawal rules and priority of simultaneous outcomes |
| Support                | What can arrive, communicate or resupply, with times, capacities and conditions        |
| Evidence               | Sources, reconstructions, disputed quantities and declared abstractions                |
| Experiment             | Seeds, variants and which variables are changed                                        |
| Requirements           | Needed capabilities, version/compatibility and tested operating range                  |

The capability check distinguishes:

- Supported and tested under the relevant conditions.
- Implemented with an explicit approximation or limited evidence.
- Missing content data.
- Missing mechanic or unsupported domain.

A missing ammunition estimate can be a saved assumption. A missing mounted-fire mechanic cannot be replaced silently with stationary infantry shooting. The scenario card should name a consequential limitation before the user interprets its result.

Examples such as night, rain or a damaged bridge must affect declared systems when enabled. Decorative weather does not satisfy a requested constraint. Full weather simulation can wait; simple visibility/surface/readiness inputs are enough when their causal effects are stated and tested.

## 10. The strongest completion test: create a new what-if

After the core mechanisms and six families pass, freeze the core/interfaces. Have a separate author select and build a previously undeveloped combination within the supported capability vocabulary.

The exact holdout must be chosen after the development set is fixed. An illustrative category is a new pike-and-shot force conducting a timed withdrawal through a wooded crossing while a mounted opponent pursues. This example is not itself a secret holdout.

**Pass conditions:**

1. The new scenario uses force, doctrine, terrain, mission and visual definitions, with at most a bounded policy module using existing actions.
2. No simulation-core edits, faction/opponent-name shortcuts or scenario-ID exceptions are introduced to make it run.
3. Capability validation detects missing/incompatible requirements.
4. Existing launch, inspection, replay, resource accounting and outcome export work.
5. A second situation using the new force requires ordinary scenario changes.
6. A meaningful constraint change affects the intended mechanism without retuning the opponent to create a preferred winner.

Record the files touched, missing data, implementation effort and any core changes. If a core change is needed, diagnose whether it exposes a missing contract or a genuinely new physical mechanism. Do not pretend that editing the core “just a little” passed the no-core-change requirement.

## 11. Execution order and evidence

1. Finish the current bounded engine comparison, including corrected results and source/runtime provenance.
2. Select the foundation using real reuse, behavior, content and delivery evidence.
3. Implement F1–F8 as needed alongside the first small infantry/mounted playable slice.
4. Qualify S1/S2 and the peer mounted control before treating S6 as meaningful.
5. Add S3 and S4 through shared actions, equipment dependencies and mission/navigation interfaces.
6. Add S5's small team and narrow platform proof, including the exact Marine-profile substitution, before claiming the broader land domain complete.
7. Run S6 using existing profiles, then the independent extension test.
8. Measure representative load and long sessions; increase scale or presentation detail only after a concrete behavior or usability gate passes.

This is not a requirement to build all six families twice on competing engines. The engine proof remains bounded; most portfolio work follows foundation selection.

An evidence package contains the scenario and variants, exact source/runtime/dependency identifiers, raw trace or replay, metric definitions, failed and unresolved runs, aggregate result and limitations. Hash the implementation and adapters, not only the job list; preserve evidence after corrections instead of mixing pre-fix and post-fix outputs.

Agents use headless tests and scripted graphics/browser checks. The owner performs hands-on visual and hardware review. Do not describe automated pose checks as an owner playtest.

## 12. What the user should see in steady state

1. Ask a natural-language what-if.
2. Receive a short scenario card with sensible, visible defaults and material assumptions.
3. Resolve any missing capability; ordinary supported requests proceed directly.
4. Watch, pause, inspect and replay the battle.
5. See mission success, casualties, incapacitated/withdrawn/present survivors, duration and material events.
6. Ask for one change and replay a versioned variant with the other inputs preserved.
7. Optionally compare repeated runs and a few uncertain assumptions.

The result should explain events from the trace: for example, “The force left after its carried ammunition was exhausted and the passage objective was no longer achievable.” It should not invent a retrospective story from final casualties.

A decisive result may be boring once but still informative. Interesting scenarios come from meaningful missions and constraints, not hidden stat changes to manufacture a close contest.

## 13. Methodology and historical anchors

These sources inform the mechanism choices and validation approach. They do not establish the proposed counts, test thresholds or a winner in any synthetic fixture.

- [Polybius, Histories, Book 18, especially chapters 28–32](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/Polybius/18*.html): primary ancient discussion of phalanx/legion formation and terrain. Treat its comparative argument critically.
- [English Heritage, History of Battle Abbey and Battlefield](https://www.english-heritage.org.uk/visit/places/1066-battle-of-hastings-abbey-and-battlefield/history-and-stories/history): institutional account of the shield wall, slope and mixed attacking force; details of the historical engagement remain uncertain.
- [Royal Armouries, Norman Conquest resources](https://royalarmouries.org/schools/learning-resources/norman-conquest): equipment and visual evidence with source material including the Bayeux Tapestry. A reference source is not automatically an openly licensed asset source.
- [National Army Museum, Attack on the British Squares by French Cavalry](https://collection.nam.ac.uk/detail.php?acc=1975-05-7-2): qualitative combined-arms and gun-crew context.
- [John of Plano Carpini, translated excerpts on Mongol warfare](https://www.deremilitari.org/RESOURCES/SOURCES/carpini.htm): contemporary observations about organization and mounted behavior, filtered through a hostile account and translation.
- [USMC, MCDP 1, Warfighting](https://www.marines.mil/Portals/1/Publications/MCDP%201%20Warfighting.pdf): doctrine emphasizing uncertainty, judgment and unit-level organization. It is not an equipment roster or a quantitative combat-effects model.
- [Farhan et al., Metamorphic Testing for Hybrid Simulation Validation, NIST publication page (2021)](https://www.nist.gov/publications/metamorphic-testing-hybrid-simulation-validation): methodological support for controlled relational tests when direct ground-truth outcomes are unavailable. Its example domain is not warfare.

## 14. Documentation verification record

The unchanged research-branch source at 685305b was checked before this specification was added: frozen-lockfile install, typecheck, 108 Vitest tests and production build passed. This checks the existing branch baseline only. It does not mean any proposed scenario, mechanism fixture, engine migration or historical behavior in this document has passed.

The research branch retains an earlier V2.1 checkpoint. Production has subsequently released V2.1.0 at main commit 99b0f9d. Fetch current main and the independent foundation branch before implementation; do not use the older checkpoint notes below the new handover entry as current release status.
