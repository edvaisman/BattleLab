# BattleLab: a compact acceptance suite for a reusable battle foundation

**Design status:** Proposed acceptance specification, 15 December 2026. These scenarios and checks have not been implemented or executed by this document. Counts, maps, time limits and pass conditions below are proposed engineering fixtures, not reconstructed historical strengths or measured capabilities.

**Purpose:** Make it straightforward to ask, “What if these forces fought in this situation, with these constraints?” and watch a coherent, inspectable encounter. Qualify the shared foundation across a useful range of land battles; avoid building six unrelated demonstrations.

**Browser and AI direction, 15 December 2026:** Apply [the rules and AI development requirements](../architecture/v3-browser-ai-direction.md). The battle executes locally in the browser, using measured, bounded decision work and suitable open-source reuse. This does not reduce the group-scale acceptance targets below.

**Owner scale refinement, 15 December 2026:** Main acceptance battles now use thousands of people and multiple independently controlled formations. Tiny scenes remain diagnostics, not proof of the desired group dynamics. S5 requires connected-district qualification beyond a small armored-column fixture. S6 fixes a platoon-sized Marine force of 40 people and varies opponents from hundreds into thousands across the existing eras. These requirements supersede the earlier small main-scenario counts.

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

Use one reusable battlefield design per family, with a main group-scale acceptance scene and smaller diagnostic extracts where useful. Counts include every person once, including platform crews. Mounts, guns and vehicles are reported separately. The same person must not be counted again on dismounting or leaving a vehicle.

| ID  | Family                                                          |                                                                                            Main acceptance workload | Primary question                                                                                |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------: | ----------------------------------------------------------------------------------------------- |
| S1  | Pikes versus maniples, around the second century BCE            |                                                                                     About 2,000 versus 2,000 people | Do distinct infantry systems coordinate fronts, wings, gaps and reserves?                       |
| S2  | Shield wall on a ridge, inspired by 11th-century warfare        |                                                                  About 2,000 defenders versus 3,000 mixed attackers | Do protection, several attack groups, cavalry recovery and pursuit interact at formation scale? |
| S3  | Line, square and guns, around 1809–1815                         |                                          About 4,000 people per side, including crews; initially 8–12 guns per side | Can several infantry/cavalry formations and batteries coordinate competing threats?             |
| S4  | Gate, bridge and changing routes                                |                                                   About 3,000 attackers versus 1,500 defenders, reusing S2/S3 units | Do several formations survive simultaneous contested passage, reinforcement and withdrawal?     |
| S5  | Village fixture and connected urban district                    | Main district: 1,200 versus 800 people, plus 60 vehicles total; larger check: 2,400 versus 1,600, plus 120 vehicles | Do local platform mechanics compose into concurrent urban group operations?                     |
| S6  | A Marine platoon-sized detachment versus forces from other eras |               Fixed synthetic 40-person Marine roster versus 100, 250, 500, 1,000, 2,000, 4,000 and 8,000 opponents | Under fixed conditions, how does hold success change with opponent era and force size?          |

The numbers are synthetic workload targets, not historical establishments, balance claims or measured capacity. A roughly 2,000-person Roman force is not labeled a full legion, and a 40-person Marine fixture is not asserted to be an official platoon table. Except for the fixed 40-person Marine roster, exact manifests may use nearby counts to preserve complete, appropriately organized groups; report actual counts and departures from documented organization.

Preserve enough rank depth, frontage, subordinate commands and reserves to exercise the claimed behavior. Reducing a historical formation to a handful of people does not preserve every property of the full formation. Equally, increasing two blobs from 200 to 2,000 people does not establish army-level coordination.

For S1–S4, use at least eight independently orderable maneuver formations per side in the main workload, with appropriate subordinate groups and support elements. Keep the selected organization plausible for its profiles. Record parent commands, independent maneuver groups and constituent teams separately. Require concurrent tasks across a front or several approaches, a separately controlled reserve and a local setback that can affect another group. S5 has its own district criteria; S6 deliberately keeps the Marine side small.

### S1 — Pikes versus maniples

**Scene.** Approximately 2,000 people per side: several Macedonian-style pike blocks face Roman Republican-style sword-and-shield formations across a ridge or passage. Include distinct center and wing tasks, adjacent groups and a separately controlled reserve. Similar headcount makes the organization contrast inspectable without implying equal combat value. A selected 4,000-versus-4,000 repeat checks these contracts across a broader front; the old 256-versus-256 scene can remain a diagnostic extract.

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

**Observe.** Frontage, formation-slot error, engagement by rank, facing at contact, reserve decisions, unsupported sections, time to reform and reason for withdrawal. Also record whether a local breakthrough, retreat or blocked wing changes neighboring orders and reserve allocation through observations or reports. A large headcount with only one active command per army does not satisfy the group gate.

**Acceptance.** The model must expose the claimed mechanism: disrupted alignment changes usable frontage/support; doctrine changes decisions when physical capabilities are held fixed in a diagnostic control. Do not require Romans to win every rough-ground run or pikes to win every level-ground run.

**Historical anchor.** Polybius, Histories 18.28–32, discusses the contrast between the phalanx's concentrated front, suitable ground and Roman subunit flexibility. Use this as an ancient analysis with its own perspective, not as numeric calibration or a universal law of superiority.

### S2 — Shield wall on a ridge

**Scene.** Approximately 2,000 shield-bearing defenders hold a broad slope against an illustrative 3,000-person force: 1,200 archers, 1,200 foot troops and 600 shock cavalry. Divide these into several attack/defense groups, wings and reserves, with room to recover and redeploy. Use sourced 11th-century profiles. This is inspired by the mechanisms of Hastings, not a reconstruction of its strengths, exact tactics or result. A selected 4,000-versus-6,000 repeat is the 10,000-person formation/congestion check; the old 300-versus-300 version is only an optional diagnostic.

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

**Scene.** Approximately 4,000 people per side contest a road junction and adjacent terrain. Each force contains several line-infantry formations, light infantry, cavalry, reserves and initially 8–12 crewed guns. Crews count within the people total. Provide simultaneous local engagements and enough frontage for one formation's choice to affect its neighbors. One square facing one cavalry unit is only a diagnostic. The exact roster is a synthetic workload, not a historical establishment.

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

**Scene.** Reuse existing fortress assets and S2/S3 units. Approximately 3,000 attackers attempt to enter and hold objectives against 1,500 defenders. Several formations use a narrow entrance and a second potential route while reserves, defenders and withdrawal traffic have their own tasks. A selected 6,000-versus-3,000 run checks heavier contested traffic. Preserve the 160-versus-80 extract only for diagnosing local navigation or combat defects.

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

### S5 — A village fixture and a connected urban district

**Local fixture.** Retain the WWII-inspired encounter between approximately 48 and 64 people, with a transport, an armored platform and a crewed weapon. It isolates local movement, cover, observation and crew mechanics. It does not qualify mechanized operations across a city.

**Main acceptance scene.** Use a connected exterior district with approximately **1,200 versus 800 people and 36 versus 24 vehicles**: **2,000 people and 60 vehicles total**. Every crew member/passenger is counted once within the people total. Include approximately **40–60 independently tasked maneuver and support groups**, reporting parent commands and constituent teams separately. These are synthetic engineering workloads, not historical force ratios.

Use streets, exterior cover, vegetation, ridges and opaque building footprints. Room-clearing, stairways and multilevel interiors remain deferred. The supported claim is exterior district maneuver at the tested scale, not a complete model of conquering an inhabited city.

**Why this is necessary.** A peer firearm encounter gives observation, suppression, cover, reload and coordination repeated opportunities to matter. The small platform test establishes local interfaces; the district establishes whether they compose under concurrent demand. Repeating the same column on independent roads would miss competing routes, objectives, reserves and supply movements.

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

**Required district qualification.**

- At least three usable avenues linked by lateral routes, four separated objectives and a constrained shared passage with a usable alternative.
- Concurrent activity on at least two avenues, independent reserves and several contested local situations.
- A route or objective change after groups are moving or queued. Waiting, rerouting and reassignment preserve coherent order ownership.
- A reserve movement and finite supply delivery that overlap other friendly traffic, with explicit stock and transfer actions.
- Local knowledge and reports across parent commands and subordinates. One group's contact does not reveal every opponent to the whole force.
- A later withdrawal, regroup or reassignment that tests stale orders and accumulated congestion.

A required larger check uses approximately **2,400 versus 1,600 people and 72 versus 48 vehicles**: **4,000 people and 120 vehicles**, with more independently tasked groups as well. Run separate variants for more usable district at comparable local density and more demand on the same district. Do not multiply every local diagnostic by every size.

Record independent/concurrent groups, order revisions, report age, route/queue progress, reserve allocation, supplies and withdrawal, alongside vehicle/people counts. Also record usable road length, passage widths and local traffic density; average population per map area is insufficient.

The verified unopposed positive control must complete within predeclared bounds. Queues with available downstream capacity must progress; justified waiting exposes a cause and recovery condition. Under deliberately excessive demand, mission failure can be legitimate. Clipping, teleportation, hidden-information targeting and endless stale-order cycles are failures.

Use the continuous 20-minute simulation-time stress contract on a representative district variant, without resets, including concurrent routes, supply/reserve traffic and late reassignment. Normal battles may terminate earlier.

Passing this district does not automatically qualify an army taking an entire city. That claim needs a connected larger workload, the associated command/sustainment scope and any additional building/civilian/campaign mechanisms admitted into the model. Urban command challenges across echelons are discussed in MCTP 12-10B; the workload counts above are engineering choices, not doctrinal requirements.

**Modern-profile control.** Before S6, substitute the exact Marine profile selected for that encounter into a diagnostic extract against a compatible peer firearm profile. WWII units alone do not validate a later Marine organization, weapon package or doctrine. This is a roster variant, not a seventh family.

**Observe.** Exposure while moving, which contacts are actually known, age of reports, suppression without casualties, group order execution, vehicle/weapon headings, crew dependencies, passenger transitions, objective arrival and withdrawal.

**Acceptance.** Hidden enemies cannot steer AI by their true live position. The vehicle has a distinct physical footprint and capability state. A supply vehicle does not generate ammunition by proximity unless a declared transfer action and stock exist.

### S6 — A fixed Marine detachment versus forces from other eras

**Question.** Under this saved terrain, mission, supply and arrival schedule, how does a fixed platoon-sized Marine force's ability to hold its objective change as the opposing force grows from hundreds into thousands?

**Fixed force.** Freeze a synthetic **40-person Marine roster**, based on a documented period such as a 2010-era package. Specify every person's role, organization, equipment, carried stocks, readiness and permitted support. This is a test fixture, not a claim that every actual Marine platoon has exactly 40 members. The exact profile first passes S5's peer control.

**Opponent eras.** Reuse one preselected qualified roster from each of: classical infantry (S1), medieval mixed forces (S2), the thirteenth-century Mongol mounted profile (S2 control), Napoleonic combined arms (S3), and WWII forces (S5). Declare the selections before examining outcomes. Mongols remain a leading example; extra eras are content selections in the same experiment family.

**Opponent-size ladder.** Proposed targets are **100, 250, 500, 1,000, 2,000, 4,000 and 8,000 people**. Larger rungs require qualified runtime capacity and a declared extension rule. Smaller rungs may be added for peer profiles whose transition occurs below 100.

Use a saved composition/rounding rule that adds complete groups and preserves intended organization, role proportions, doctrine and support entitlements. Report actual manifested headcounts and separately report mounts, guns, vehicles and simulated entity records. Adding more platforms must be visible in the comparison.

Use the existing Marine and opponent definitions already qualified in the other families and peer controls. The counterfactual should mostly require composition. Do not rebalance these profiles to manufacture an appealing mismatch.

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

**Primary hold mission and size controls.** Begin with one objective and a proposed **20-simulated-minute** deadline. Define the capture/breach predicate, any dwell time, required defending presence, withdrawal consequences, any separate casualty condition and priority of simultaneous terminal events. A deadline can produce a hold success because that is the declared mission; a generic timeout cannot become a victory by comparing survivors. Intentional defensive waiting is not automatically a stalemate.

Across a size sweep, freeze Marine roster/stocks/readiness, mission, terrain/cover/exits, defender placement, opponent leading-edge separation and initial frontage/spacing, warning/knowledge, support permissions, uncertain-response assumptions and the opponent expansion rule.

Deploy the assigned opponent force at time zero using reserved rear/depth slots on a map prepared for the largest rung. Do not change world dimensions or individual footprints. More distant groups take real time to reach contact; report that. Widening the deployment front or delivering waves is a separately named variant with explicit entry locations, release times, batch sizes and restrictions. Never turn thousands of opponents into a series of small battles with resets.

**Selected situational variants.** Keep these alongside, rather than multiplying all of them across every era and size:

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

**Observe.** Detection/contact, orders and reasons, movement paths, engagement opportunities, resources, mount/platform state, withdrawal and objective progress.

**Report a response curve, not a universal maximum.** For each tested era/size/condition show hold successes, failures, invalid/unresolved runs, sample size and uncertainty; time to breach/withdrawal; Marine condition and remaining ammunition; and opponent counts assigned, arrived, committed/engaged, incapacitated, dead, withdrawn and never committed. Define those metrics, including arrival at a declared operational/contact area rather than mere presence somewhere on the map. A hold at the deadline is not an observed failure time.

“Held against an assigned force of 4,000 for 20 minutes” does not mean “killed or defeated 4,000.” An opponent that declined contact or had not reached the field must be visible. A verified navigation implementation defect invalidates the trial; legitimate congestion, a real obstruction or opposing pressure can affect a valid outcome. An unrun/unsupported larger rung is not evidence of a military limit.

Preserve nonmonotonic results. More troops can change congestion, command load and the share reaching contact. Do not assume binary search finds one true maximum. Any later summary must say largest **tested** size meeting an explicit criterion, show the underlying curve/gaps, and retain the model's conditional uncertainty.

**Compact run budget.** Start with one hold map and a small frozen seed set, such as four seeds, across the era/size grid. Use fresh predeclared larger samples for cells used to report probabilities or a claimed transition; the suite's 32-seed starting guidance applies there. Label screening-only and untested cells. This full study is not a required regression on every code change.

Apply terrain, ammunition, warning or arrival-schedule comparisons to selected, predeclared cells, changing one relevant input at a time. Passage results stay separate from the hold curve. Identical seed labels alone do not guarantee paired randomness when population changes; use stable local streams where needed and state the comparison method.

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

A seventh historical showcase adds little if it repeats the same interactions. Spend the effort on a boundary condition, causal control or unsupported capability instead. Required scale comparisons remain variants of these six families and must add concurrent group decisions and shared constraints, not merely rendered bodies.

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

Above local movement, support enough force-level coordination to assign fronts/sectors/objectives, preserve a reserve, respond to a reported local setback and resolve shared-route demand. Simple, inspectable policies suffice. Thousands of individuals following one nearest-enemy rule do not. Growing a force must grow its organization and decision workload as well as its population.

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

The product is a group-battle laboratory. Small tests establish mechanics; neither polished duels nor a few dozen attractive actors establish the intended experience. Coarse individual interactions are acceptable when their group consequences remain credible, observable and stable.

| Tier                                 |                                                      Proposed workload | Qualification purpose                                                         |
| ------------------------------------ | ---------------------------------------------------------------------: | ----------------------------------------------------------------------------- |
| Mechanism fixtures                   |                              Usually 2–32 people plus relevant objects | Diagnose interactions; never substitute for group-battle acceptance           |
| Engine and local platform proofs     |                                                  Roughly 48–256 people | Bounded integration and crew/observation controls                             |
| Main field/fortress battles, S1–S4   |          About 4,000, 5,000, 8,000 and 4,500 people total respectively | Required formation, reserve and multi-group behavior                          |
| Selected larger field/passage checks |                          S1: 8,000; S2: 10,000; S4: 9,000 people total | Broader-front and heavier-traffic qualification, using risk-relevant variants |
| Urban district, S5                   | 2,000 people/60 vehicles, then 4,000/120, with more independent groups | Required connected-district coordination                                      |
| Marine mismatch, S6                  |                  Fixed 40 plus the qualified 100–8,000 opponent ladder | Conditional force-size response across existing eras                          |
| Deferred extreme scale               |                          100,000 people and million-person aggregation | Separate later work                                                           |

These are owner-directed qualification targets, not measured performance or historical establishments. Except for the fixed 40-person Marine roster, exact manifests may use nearby counts to preserve whole formations and must report actual values. Selected larger checks qualify scale; visual polish can wait. A smaller prototype is useful progress but cannot silently redefine the main workloads as completed.

### Increase interacting groups as well as people

Report people, mounts/platforms, independent maneuver/support groups, parent commands, constituent teams, concurrent active groups and active weapons. Loaded records or distant visual copies are insufficient. Main scenes must exercise fronts/wings or multiple approaches, reserve decisions, cross-group congestion and recovery after a local setback.

Run two separate scaling questions:

1. **More battlefield:** increase complete formations, decision groups and usable frontage/area while preserving local dimensions and approximate density.
2. **More congestion:** increase demand on the same constrained map and record where capacity saturates.

Do not require identical winners at different force sizes. Require the same mechanisms, correct accounting and intelligible behavior. Geometry, weapon ranges, speed, stock meaning and the meaning of one person cannot change to make a larger scene fit.

For urban/passage workloads, record road length, clear widths, local vehicle/foot traffic and queue throughput. A queue with available downstream capacity must advance; an oversubscribed route may cause legitimate mission failure. A blockage explanation cannot excuse failure of a verified unopposed positive control.

### Playback and long sessions

Measure hardware/build, simulation throughput, long-tail update time, memory growth and rendered frame pacing separately. Report whether each main scene is watchable at the claimed playback rate. Slow headless completion establishes some correctness evidence, not real-time usability.

Run a **continuous 20-minute simulation-time stress variant without resets at a representative group workload**, including concurrent commands, route changes, contact, reserve/supply traffic and late withdrawal/reassignment. The required S5 district stress run can satisfy both this general gate and the urban gate. An S4 passage run supplies additional evidence but cannot replace the district run. Do not substitute a dozen actors or repeated short resets. Ordinary battles may end earlier; reset/load leak tests remain separate.

### Completion and capacity limits

Qualify the main sizes, selected larger variants and group-scale extension holdout before declaring the reusable foundation complete. If a required workload is too slow or fails, report the unmet target, cause and remaining work. A successful small extract cannot close that gate.

For S6, mark larger rungs untested when runtime capacity is unqualified. That is a simulation limit, not a claim about how many opponents the Marine force could hold. Preserve represented, individually simulated, active, present and rendered counts, including the declared horse/rider representation.

Extreme crowd counts, detailed duels and AAA presentation remain deferred. An army taking an entire city also needs a connected test at that claimed scale and whatever additional domain mechanics it requires; S5 is not proof by extrapolation.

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

The exact holdout must be chosen after the development set is fixed. An illustrative category is a new pike-and-shot force conducting a timed withdrawal through a wooded crossing while a mounted opponent pursues. Use several thousand people and multiple interacting groups within the qualified envelope; a tiny skirmish cannot substitute. This example is not itself a secret holdout.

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
4. Qualify S1/S2 at their main group sizes and the peer mounted control before treating S6 as meaningful.
5. Add S3 and S4 through shared actions, equipment dependencies and mission/navigation interfaces.
6. Qualify S5's local platform/Marine-profile controls, connected 2,000-person district and 4,000-person check before claiming the broader land domain complete.
7. Run S6 with the fixed Marine roster and opponent era/size ladder, then the independent group-scale extension test.
8. Complete the selected 8,000–10,000-person field/passage checks and representative continuous long-session tests. Extreme scale and presentation polish follow the group-battle gates.

This is not a requirement to build all six families twice on competing engines. The engine proof remains bounded; most portfolio work follows foundation selection.

An evidence package contains the scenario and variants, exact source/runtime/dependency identifiers, raw trace or replay, metric definitions, failed and unresolved runs, aggregate result and limitations. Hash the implementation and adapters, not only the job list; preserve evidence after corrections instead of mixing pre-fix and post-fix outputs.

Agents use headless tests and scripted graphics/browser checks. The owner performs hands-on visual and hardware review. Do not describe automated pose checks as an owner playtest.

## 12. What the user should see in steady state

1. Ask a natural-language what-if.
2. Receive a short scenario card with sensible, visible defaults and material assumptions.
3. Resolve any missing capability; ordinary supported requests proceed directly.
4. Watch, pause, inspect and replay the battle.
5. See mission success, casualties, incapacitated/withdrawn/present survivors, duration and material events. For S6, also show era, actual opponent size, deadline, supplies, arrival mode and assigned-versus-engaged counts.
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
- [USMC/Army, MCTP 12-10B / ATP 3-06, Urban Operations (July 2022)](https://www.marines.mil/Portals/1/Publications/MCTP%2012-10B%20%28SECURED%29.pdf): context for urban command, terrain and coordination across echelons. S5 counts and pass conditions are engineering proposals, not force requirements from this publication.
- [Farhan et al., Metamorphic Testing for Hybrid Simulation Validation, NIST publication page (2021)](https://www.nist.gov/publications/metamorphic-testing-hybrid-simulation-validation): methodological support for controlled relational tests when direct ground-truth outcomes are unavailable. Its example domain is not warfare.

## 14. Documentation verification record

The unchanged research-branch source at 685305b passed frozen install, typecheck, 108 Vitest tests and build before the first specification. The same baseline checks passed at 9de1b09 before the owner-requested scale refinement. These checks cover the existing runtime only. They do not mean any proposed scenario, mechanism fixture, scale target, engine migration or historical behavior has passed.

The research branch retains an earlier V2.1 checkpoint. Production has subsequently released V2.1.0 at main commit 99b0f9d. Fetch current main and the independent foundation branch before implementation; do not use the older checkpoint notes below the new handover entry as current release status.
