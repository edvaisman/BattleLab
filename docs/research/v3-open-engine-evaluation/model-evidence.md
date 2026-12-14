# BattleLab V3: model and evidence contract for Mongols versus modern Marines

**Research date:** 14 December 2026.  
**Purpose:** a credible educational counterfactual at useful tactical resolution.  
**Scope:** evidence, modeling choices, proposed experiments, and uncertainty. This memo does not implement or claim to have executed the experiments below. Engine benchmarks are a separate workstream.  
**Product constraint:** free and open-source foundations only. Historical sources and public doctrine inform our own model; they do not make a commercial game engine an eligible dependency.

## 1. Recommendation

Use a Mongols-versus-Marines encounter as an **integration stress case**, after independently checking movement, observation, coordination, protection, resource consumption, and combat timing. Do not make a particular winner, casualty ratio, or duration its acceptance criterion.

The useful educational question is: **under these stated assumptions, which mechanisms account for the different behavior, and how does changing those assumptions alter it?** That question is answerable by a transparent simulation. The exact result of a battle that never happened is not empirically verifiable.

An adequate V3 needs more than different speeds and weapon damage. It needs a small number of coupled systems that allow mounted groups, shield-bearing formations, and dispersed modern teams to behave differently for intelligible reasons. Reuse an existing foundation where it supplies those mechanisms and exposes them to inspection. Do not treat an existing game's balance as historical calibration.

Prefer a small complete encounter with defensible states and transitions over a huge encounter whose underlying agents share generic behavior. Retain the option to scale after verifying that aggregation and performance shortcuts preserve the relationships being taught.

## 2. Four claims that must remain separate

| Claim | What would support it | What it does not establish |
|---|---|---|
| **Mechanical correctness** | Reproducible tests showing that code implements the stated rules: collision, timing, resource accounting, orders, state transitions, and termination. Some individual physical submodels can additionally be compared with measurements. | That the rules accurately represent a historical army or that their combined battle outcome is realistic. |
| **Historical or doctrinal plausibility** | Traceable evidence for a capability or practice; review of when it applied; recognizable conditional behavior in comparable situations. | Exact frequencies, casualty rates, universal national behavior, or perfect execution of doctrine. |
| **Gameplay balance** | Deliberate choices about challenge, objectives, usability, and enjoyable decisions, evaluated with playtesting. | Historical validity. Equal chances are not a default requirement for radically different technological eras. |
| **Predictive accuracy** | Out-of-sample comparison with relevant observations, within a specified validation domain. | A validated answer to a thirteenth-century force fighting a contemporary Marine element. That encounter has no empirical outcome dataset. |

NASA-STD-7009B distinguishes verification against a design from validation against the represented system, and emphasizes scope, input provenance, uncertainty, and sensitivity. [V1] We propose adopting those habits without NASA's organizational process: label a passing software rule **verified**, a documented behavior **source-supported**, and the whole counterfactual explicitly exploratory.

In this memo, **evidence statements** summarize sources. **Design proposals** are our choices about how to represent them. Section 3 contains the documentary synopses; the scenario contracts, state designs, schemas, and experiments in sections 4–10 are original proposals for BattleLab, not summaries of prescribed historical or military procedures. The sources motivate mechanisms; they do not supply their numerical tuning values or certify these proposals.

## 3. What the primary evidence actually supports

### 3.1 Mongol forces: bounded historical evidence

| Source and scope | Supported observation | Modeling consequence and limit |
|---|---|---|
| **Carpini, warfare account**, 1245–1247 mission; chapters 15–16 in the accessible translation. | Describes decimal command, varied equipment, coordinated action, induced pursuit, and replacement mounts. | Supports group organization and conditional withdrawal. Nominal unit labels do not establish field strengths or a light/heavy ratio. The text mixes description, advice to European opponents, and hostile language. [H1] |
| **Carpini, travel narrative**, 1245–1247, university-hosted Hakluyt Society translation. | Reports advice that his original horses would not survive the snowy journey because they could not obtain grass in the same manner as local horses; documents successive provision of mounts and escorts. | Mount suitability and access to support can constrain sustained mobility. This specific journey is not a universal performance curve or proof that every army enjoyed the same support. [H2] |
| **William of Rubruck**, journey of 1253–1255, university-hosted translation checked against the later scholarly edition. | Describes seasonal grazing and water constraints, and the travel consequences of carts rather than horses. | Separate a short encounter's initial readiness from campaign logistics. Horses are not an unlimited movement resource. Do not apply a travel itinerary's pace directly to battlefield movement. [H3] |
| **The Secret History of the Mongols**, §§190, 193, 199, 279–280; de Rachewiltz, shorter 2015 edition. | Connects decisions to scouting, mount condition, conserved provisions, and relay support. | Motivates information and endurance constraints. The editorial introduction identifies an epic chronicle blending history and literature; numerical calibration cannot be extracted from its narratives. [H4] |

**Interpretation:** use a dated force profile with explicit organization, equipment variation, and resources. Let capabilities and orders produce behavior. Any selected mix of mounted missile and melee capabilities is a scenario assumption, not a recovered universal roster or an unexplained ethnic combat modifier.

### 3.2 Modern Marines: behavior principles, not a guessed current roster

| Official source | Relevant principle | Modeling consequence and limit |
|---|---|---|
| **MCDP 1, Warfighting** | Treats friction, uncertainty, human responses, and interacting subordinate elements as intrinsic to warfare. | Local reactions, imperfect information, and recovery from disruption belong in the model. A doctrine document is not a measured probability distribution. [M1] |
| **MCDP 2, Intelligence** | Information supports decisions while reducing, never eliminating, uncertainty; knowledge about capability differs from certainty about intent. | Separate world truth from a unit's observations and beliefs. A contact must not expose the enemy's future orders or complete inventory. [M2] |
| **MCDP 6, Command and Control** | Discusses information delay and distortion, local initiative, shared intent, and decentralized decisions. | Command can be delayed without making subordinates inert. A radio-equipped unit is not automatically omniscient or perfectly synchronized. [M3] |
| **MCRP 3-10A.4, Marine Rifle Squad**, 7 August 2020 | Discusses coordinated movement, ammunition discipline, suppression, and cover versus concealment. Its foreword excludes unready anticipated force/equipment changes. | Supports these distinctions, not numerical response coefficients. Catalogue status is current; the scenario's equipment manifest still needs separate verification. [M4, M4a] |
| **MCDP 4, Logistics**, approved 21 March 2023 | The official release describes sustainment as a network affecting endurance, reach, and survivability. | A dismounted element with specified carried resources is one scenario, not the full capabilities of the Marine Corps. External support must be an explicit attachment or scenario system. [M5] |

No source here supplies an empirically validated psychological response of a thirteenth-century rider or horse to unfamiliar modern weapons. Nor does a modern doctrinal instruction prove that every Marine, under every condition, executes it perfectly. Those are central uncertainties rather than details to hide in a damage constant.

## 4. A staged scenario contract

The following is a **proposed baseline for experimentation**, not a claim that these forces ever met. Freeze it in a versioned scenario manifest before interpreting any result.

| Assumption | Initial educational baseline | Deliberate later variations |
|---|---|---|
| Historical period | A thirteenth-century Mongol mounted-force profile, narrowly associated with the period documented above. | A separately researched campaign, region, or successor polity; never silently mix centuries. |
| Modern period | A dated modern dismounted-infantry profile, with doctrine and equipment references recorded separately. | A newly verified equipment/organization manifest. Do not rename an old roster “current” automatically. |
| Force composition | Explicit counts, equipment capabilities, leaders, groups, and initial readiness. Start with enough groups to show coordination while remaining inspectable. | Vary composition and scale independently. Do not embed an unexamined “one Marine equals N riders” exchange rate. |
| Representation | State whether each agent is one person, one horse-and-rider pair, or a declared aggregate. | Change aggregation only with conservation and behavioral comparison tests. |
| Mission | A bounded objective, a time horizon, and a permitted withdrawal condition. | Hold an area, traverse an area, disengage, or survive for a stated period. Different missions answer different questions. |
| Support | **No air power, artillery, naval fires, or off-map assistance by default.** Only explicitly listed on-map equipment exists. | Add a named support model as a separate experiment; preserve its costs, availability, and information assumptions. |
| Knowledge | Units act on observations and communicated reports. Both sides know only the scenario's declared initial information. | Symmetric prior knowledge, asymmetric prior knowledge, or uncertain recognition of unfamiliar capabilities. |
| Commander/player | AI with stated doctrine, or a human commander with the same declared information restrictions. | An explicitly labeled omniscient observer/debug mode; never mix its results with restricted-information trials. |
| Terrain | A synthetic map with readable elevation, obstacles, cover, concealment, and enough space to maneuver or leave. | Broken ground, differing vegetation, restricted routes, and maps with different densities of cover. |
| Weather and light | Fixed daylight and stated ground conditions for the first comparisons. | Visibility and footing changes; night sensing only where equipment supports it. |
| Start | Declared locations, formation readiness, awareness, fatigue, and resource state. | Prepared versus unprepared starts, different initial fatigue, or differing observation opportunities. |
| Supplies | Finite ammunition and declared initial reserves; no automatic resupply. Mount condition is initialized explicitly. | Accessible replenishment, remounts, or longer-duration logistics. Resupply requires a location, time, and interaction. |
| Psychology/adaptation | A visibly labeled family of plausible behavioral assumptions, not an asserted historical value. | Alternative threat recognition, suppression response, willingness to disengage, and adaptation rules. |
| Boundaries | Exits and retreat are real outcomes. The edge of the map cannot invisibly pin a mobile force in place. | Larger maps or explicit strategic boundaries with stated consequences. |
| Completion | Objective achieved, organized withdrawal, loss of ability to continue, mutual disengagement, or unresolved at the horizon. | Different mission-specific end conditions. A timeout is not automatically a draw or a kill-all victory. |

This contract prevents several misleading comparisons. A fully supplied force with perfect information fighting until annihilation is a different experiment from an isolated group trying to disengage. Increasing army size while leaving map frontage and supplies fixed also changes density and resource conditions, not just numerical strength.

### Staging

1. **Mechanism scenes:** inert obstacles and scripted agents; check geometry, timing, accounting, and state transitions without an adversarial AI.
2. **Role scenes:** a few groups; check mounted versus foot locomotion, formations, protection, team coordination, perception, and resource responses.
3. **Same-domain scenes:** plausible comparable-period encounters reviewed for recognizable behavior, without tuning to a preselected historical winner.
4. **Counterfactual scenes:** introduce the cross-era pairing and vary one declared assumption family at a time.
5. **Scale scenes:** repeat selected cases at the intended V3 population and duration; test whether conclusions and recognizable behavior survive performance optimizations.

The first three stages establish useful foundations. Stage four explores consequences conditional on the model. It cannot retroactively validate them.

## 5. Minimum sufficient fidelity

This section is a **design proposal**. Its test is whether removing a mechanism would change the explanation the simulation is supposed to teach.

### 5.1 Two levels of agency

Use group intent and individual/local execution. A group owns its mission, preferred shape or spacing, role assignments, readiness, and a recoverable order state. Members handle nearby obstacles, attainable positions, their own equipment state, and local reactions. Leaders and reports connect the two levels.

Separate three inputs:

- **Capabilities:** what equipment and physical circumstances permit, including mounted movement, a shield, a bow, a firearm, optics, communications, and resource availability.
- **Doctrine and training:** preferred ways to combine those capabilities and coordinate members; these are dated and source-linked profiles.
- **Current situation:** orders, perceived threats, terrain, cohesion, fatigue, ammunition, and mission progress.

The common software machinery can be shared. Its policies and available transitions should differ. Shared code is compatible with distinctive units; a shared unconditional “move to nearest enemy and attack” policy is not.

### 5.2 What to represent

| System | Sufficient first representation | Reason it affects the lesson |
|---|---|---|
| Spatial world | A height-aware ground surface, collision volumes, traversability, visibility occluders, and separate protection/cover properties. | Being hidden, being unreachable, and being protected must not collapse into one terrain flag. |
| Perception | Per-unit contacts with observation time, position uncertainty, classification confidence, and report origin. | Behavior can depend on what the group knows without reading the simulation's full state. |
| Command | Orders with intent, issue/receipt times, acknowledgement/status, and a fallback local policy. | Delayed or lost coordination has consequences while allowing trained local action. |
| Locomotion | Bounded speed, acceleration, braking, and turn ability; footprint, ground suitability, fatigue, and group separation. | A horse cannot turn like a stationary infantry sprite or sustain maximum speed indefinitely. |
| Groups | Formation/spacing targets, role slots, cohesion, route width, and explicit regroup/reform states. | A group can become disordered, recover, and continue; formations are not only opening layouts. |
| Weapon use | Readiness, facing/arc, aiming opportunity, relevant movement/posture constraints, finite cadence, reload/recovery, and eligible lines of fire. | Equipment changes the interaction between movement and combat, not only damage per second. |
| Protection | Coarse coverage and exposure tied to current posture and direction, with equipment-specific applicability. | A shield displayed in one place cannot grant unrelated all-direction protection. Different threats need separately justified protection assumptions. |
| Short-term threat response | Suppression or disruption distinct from injury; contextual onset, persistence, and recovery. | A unit can change activity without suffering a casualty. The strength of this response remains a sensitivity parameter where evidence is weak. |
| Continuing willingness/organization | Group cohesion and willingness to continue, influenced by observed events and mission context. | Temporary suppression, disorganization, and withdrawal are different states. Avoid a single opaque “morale” bar doing all three jobs. |
| Resources and mounts | Ammunition, carried/reserve distinction, fatigue and initial mount condition; separate loss of riding capability from loss of the person. | Depletion or loss of mobility changes available actions. It cannot merely lower a hidden attack score. |
| Consequences and end states | Capable, temporarily ineffective, incapacitated, withdrawing, regrouping, and out of the encounter. | A battle can resolve coherently without forcing every survivor into a final melee or infinite pursuit. |
| Explanation | A short reason for important transitions and an event trace linking observations, orders, resources, and outcomes. | A player can understand why a unit behaved differently and detect an unsupported rule. |

A simple hierarchy plus finite states, utility scores, or a combination can implement this. The requirement is not a particular AI framework. It is consistent transitions, observable preconditions, appropriate persistence, interruption handling, and recovery. Prevent state oscillation with explicit completion conditions and transition persistence, not with arbitrary pauses that conceal a faulty policy.

### 5.3 Distinctive behavior that should be visible

These are proposed behavior contracts, not guaranteed historical scripts:

| Profile | Recognizable conditional behavior | Required costs/limitations |
|---|---|---|
| Mounted missile group | Can retain distance, reposition, fire within its supported orientation and movement conditions, withdraw, and regroup when its mission and perceived situation call for it. | Space, turning, readiness, ammunition, mount condition, and cohesion constrain repeated action. Circling is one possible trajectory, not a compulsory national animation. |
| Mounted melee/shock group | Has distinct preparation, approach, commitment, contact, and recovery/disengagement states where the chosen equipment and doctrine support them. | Contact does not reset speed or readiness. Disrupted members must recover before reproducing a coherent group action. |
| Modern dismounted team | Changes spacing/posture with terrain and perceived threat; coordinates member or subgroup activity; controls resource expenditure; can maintain an objective or disengage. | It does not possess perfect knowledge, unlimited accurate fire, universal awareness, or permanently synchronized members. |
| Shield-bearing infantry in the wider V3 roster | Moves between carried, threat-facing, and other supported protection states according to equipment, orders, and perceived threat. | Coverage, mobility, weapon availability, and formation depend on the same authoritative state. Do not give every shield user an overhead group formation. |

Different historical infantry profiles can then be introduced by changing equipment, supported formations, training, and contextual priorities. A faction name alone should not change physical mechanics. Conversely, changing only color and weapon damage should not masquerade as a new doctrine.

### 5.4 What to omit initially

Joint-by-joint bodies, detailed muscle or horse biomechanics, photorealistic injury, individual emotions, full acoustic wave simulation, and exact historical personalities are unnecessary for these lessons. Abstract them into clearly documented states where needed.

A short battle does not need a complete pastoral economy, a strategic communications network, a naval logistics simulation, or every supporting arm. It does need initial resource assumptions and the resulting constraints. Move campaign-scale supply into a separate layer when the chosen lesson covers days or repeated engagements.

Use coarse protective geometry and non-graphic capability loss before detailed wound anatomy. Use ordinary state animation before procedural joint physics. Those simplifications are acceptable only when they preserve the intended distinctions—for example, visible facing must still match protection and shooting orientation.

## 6. Couplings that matter more than a damage rebalance

| Coupling | Misleading result if absent | Priority |
|---|---|---|
| **Observation → belief → action** | Units react to unseen enemies, perfectly identify unfamiliar equipment, or track targets through obstacles. | Required before educational cross-era comparisons. |
| **Terrain → visibility / protection / movement** | A terrain tile becomes simultaneously invisible, bulletproof, and slow regardless of its actual meaning. | Required. |
| **Incoming threat → activity → recovery** | A unit either ignores incoming fire until death or becomes permanently disabled by any nearby event. | Required, with uncertain effect strength exposed. |
| **Movement and facing → weapon opportunity** | A rider or running infantry unit fires as an unconstrained turret; changing movement has no meaningful combat cost. | Required. |
| **Resources → action selection** | Units continue shooting while empty, or automatically choose suicidal close combat when their ammunition runs out. | Required. |
| **Mount condition → mobility → group coherence** | A mounted army retains perfect maneuverability despite fatigue, disrupted mounts, or lost members. | Required for the Mongol profile. |
| **Group intent → local execution → regrouping** | Members abandon formations at first contact, endlessly chase individual targets, or cannot resume an interrupted order. | Required. |
| **Protection state → exposure → visual pose** | Shields and cover appear protective while damage ignores their orientation, or damage grants protection the image does not show. | Required wherever such protection is enabled. |
| **Continuous motion → collision and fire cadence** | Fast projectiles skip targets/obstacles; simulated fire rate changes with update frequency. | Required before comparing weapon eras. |
| **Outcome → mission and boundaries** | Mobile forces are trapped by the map, withdrawal is counted as death, or exhausted opponents chase forever. | Required for whole-encounter credibility. |
| **Agent scale → all conservation rules** | Increasing represented soldiers multiplies firepower while leaving ammunition, frontage, cover capacity, and losses inconsistent. | Required before claiming large-scale fidelity. |

These couplings explain why raising the modern profile's damage cannot repair an unsuitable model. It may make a result look intuitively familiar while leaving the causal explanation wrong.

## 7. Proposed validation and verification experiments

**Status:** test specification only. Record actual implementations and results in the engine-test workstream. Use known synthetic cases before stochastic combat. Declare tolerances and acceptance criteria before looking at a preferred winner.

### 7.1 Mechanical verification

| ID | Experiment | Appropriate result/check |
|---|---|---|
| V-M01 | A moving projectile crosses a target or thin obstacle between successive simulation updates. Repeat at several phase offsets and time steps. | The chosen continuous/swept or equivalent resolution detects the interaction consistently; an endpoint-only check must not silently miss it. Compare with an analytically known path. |
| V-M02 | A weapon with a declared abstract cadence operates for a fixed simulated interval at different update frequencies. | Shot count, readiness timing, and ammunition consumption match the specification within declared boundary tolerance. Cadence is based on simulation time, not one shot per tick or frame. |
| V-M03 | Move mounted and foot agents along known paths, through turns and constrictions, and into a stop command. | No teleportation, invalid overlap, instantaneous unsupported reversal, or acceleration outside the configured bounds. All members can recover after an interrupted route. |
| V-M04 | Rotate and translate a synthetic scene, preserving all relative geometry. Swap names/colors for otherwise identical forces. | Results respect the corresponding geometry and identifiers do not alter behavior. Directional protection rotates with the unit. Do not demand symmetry from genuinely different doctrines. |
| V-M05 | Exhaust, transfer, and replenish resources through explicit events. Remove members and mounts. | No negative stock, unexplained replenishment, duplicated agents, or mismatch between fired events and accounting. A rider and mount cannot both count as the same casualty twice. |
| V-M06 | Save/reload and replay an encounter, including orders, contacts, resource states, and random streams. | Equivalent state under the supported deterministic conditions. If cross-platform bitwise identity is unsupported, document and test the narrower guarantee. |
| V-M07 | Repeat selected mechanism scenes with time steps h, h/2, and h/4. | Numerical behavior approaches a stable reference. For stochastic runs, compare distributions or suitably controlled streams, not an arbitrary demand for identical seed consumption. |
| V-M08 | Force route failure, lost targets, depleted ammunition, missing leaders, and disconnected groups during a prolonged run. | Each case produces a recorded transition, recovery, withdrawal, or explicit unresolved state; no hidden infinite loop or false victory. |

For the 20 Hz workstream, the general issue is that displacement during one update is **speed × time step**. A low update rate is not automatically wrong; it is wrong if the collision and event algorithms cannot account for what happens between updates. Raising the tick rate alone does not prove correctness.

### 7.2 Mechanism and relational checks

| ID | Controlled change | Relationship to examine |
|---|---|---|
| V-R01 | Put an unchanged actor behind an observation blocker. | Direct observation is lost; old information ages rather than becoming exact live tracking. Any area-directed behavior must use an explicitly supported policy. |
| V-R02 | Compare a concealment-only object with an object also configured as protective cover. | Detection and projectile interaction change through separate mechanisms. Use fixed geometry and trajectories for this check. |
| V-R03 | Delay or remove an order/report. | The group cannot act on the information before receipt; local behavior can still follow its existing intent. Measure information age and coordination, not only casualties. |
| V-R04 | Perturb formation membership, route width, and cohesion. | Regroup/reform behavior responds and eventually returns control or declares failure. A large formation does not remain geometrically rigid through an impassable gap. |
| V-R05 | Compare the same mounted profile with differing initial mount condition. | Available motion and recovery change according to the declared model; visual gait and capability agree. No unsupported universal historical exhaustion threshold is implied. |
| V-R06 | Remove ammunition while holding other state fixed. | Projectile production stops; subsequent action follows mission, available alternatives, and resources. Empty ammunition is not a universal charge command. |
| V-R07 | Apply a declared non-injuring perceived-threat event, then remove it. | If the profile has a suppression response, activity changes and can recover without inventing a wound. Vary the uncertain response model separately. |
| V-R08 | Change shield/protective orientation in a fixed geometric scene. | Any change in protection agrees with the coverage model and rendered state. Apply only to equipment and threats for which that model is enabled. |
| V-R09 | Enable versus remove a coordination mechanism in a scene designed to use it. | Member/subgroup activity and event traces show a meaningful difference. A controller that merely emits different state labels fails this check. |
| V-R10 | Replace an arena boundary with an allowed exit while preserving the mission. | Withdrawal can complete and is reported honestly. Avoid interpreting forced entrapment as intrinsic unit behavior. |

These are mostly **mechanism tests**, not proofs that one side must win more often. In a closed-loop battle, apparently monotonic changes can alter decisions and produce indirect effects. Restrict simple monotonic assertions to isolated conditions that genuinely warrant them.

### 7.3 Plausibility review and the counterfactual ensemble

Show reviewers trajectories, group relationships, resource traces, and reasons for transitions with faction labels temporarily hidden. Ask whether they can distinguish mounted missile behavior, mounted contact behavior, and modern team behavior—and explain why. Visual recognition alone is insufficient: the corresponding mechanical costs and limitations must also be present.

For the cross-era scene, vary uncertainty in two layers:

- **Within one declared model/configuration:** repeated random seeds estimate the variation generated by that model.
- **Across plausible assumptions/models:** vary prior knowledge, threat response, doctrine execution, equipment manifest, initial fatigue, and supply access. This exposes lack of knowledge about the counterfactual itself.

Do not merge these layers into a single precise-looking “chance of winning.” A narrow statistical interval after many repeated runs can coexist with a large uncertainty about whether the chosen model is appropriate.

Use mechanism ablations: remove perception limits, suppression, fatigue, ammunition limits, or command coordination one at a time. Observe whether the behaviors and explanations change as intended. An ablation is a diagnostic, not a new recommended gameplay rule.

Report objective completion, organized withdrawal, time in relevant states, contact age, resource use, cohesion recovery, exposure, and implementation failures. Casualties and encounter duration can be included, but should not be the only outputs. Store the full scenario and model version beside every chart.

## 8. Small data contract for credibility

The following schema is a **proposed BattleLab implementation**, not a NASA-prescribed format. It can be plain JSON/YAML plus a compact source registry.

| Record | Required information |
|---|---|
| **Model version** | Rule version; engine commit/build; module versions; intended educational use; supported scale/time domain; known unsupported mechanisms. |
| **Capability/profile** | Stable ID; equipment and locomotion capabilities; organization; doctrine rules; relevant era; source IDs; explicit assumptions; role/state definitions. |
| **Parameter** | ID; units and coordinate convention; value or deliberately unresolved status; conditions in which it applies; origin category; source and exact locator; transformation from source to model; uncertainty and rationale. |
| **Evidence origin** | Distinguish measured data, a contemporary report, prescribed doctrine, scholarly reconstruction, an engineering inference, and a gameplay choice. A weapon specification and observed performance are different origins. |
| **Scenario** | Composition, representation scale, map/hash, mission, time horizon, support, initial knowledge, resource state, allowed exits, completion rules, and random seed/stream setup. |
| **Observation/contact** | Who observed/reported; what was observable; timestamp; confidence; location estimate; age; recipients and delivery time. The true position remains a separate field inaccessible to ordinary unit AI. |
| **Behavior event** | Actor/group, previous state, new state, deciding information, order, resources/constraints, and a short reason. |
| **Experiment** | Hypothesis, controlled change, output metrics, predeclared tolerance, test category, number and purpose of repetitions, actual results, and unresolved defects. |
| **Result** | Complete model/scenario identity; achieved objective/end state; numerical error checks; relevant uncertainty; explanation of limitations; link to event trace. |

An unresolved parameter should remain unresolved or be marked as an explicit exploratory assumption. Do not convert an evocative historical phrase into a precise numerical coefficient without recording the inference. Likewise, importing values from an open-source game's unit file makes their provenance **game design**, unless a separate evidential chain establishes something stronger.

Give the user concise labels such as **verified rule**, **source-supported behavior**, **exploratory assumption**, and **outside tested scope**. Keep the detailed ledger available behind those labels. This offers an honest educational interface without placing a standards checklist in the play flow.

## 9. Uncertainty ledger

| Issue | What is known / unknown | Impact and next step |
|---|---|---|
| Mongol force composition | Equipment variation is documented; a universal mix or deployed strength is not. | Use dated presets with visible assumptions; research a selected campaign before claiming reconstruction. |
| Historical accounts | Eyewitness travel observations coexist with reported information, polemics, literary narrative, and prescriptive advice. | Link each claim to its passage and type. Do not treat every assertion as a measured fact. |
| Modern roster | Doctrine and an equipment manifest answer different questions. | Freeze and separately verify the equipment/organization manifest used by each scenario. |
| Bow/firearm performance in this encounter | No relevant combined calibration dataset was established here. Nominal equipment specifications do not supply battlefield hit or casualty probabilities. | Use independently checked component models and wide, justified scenario sensitivity. Do not publish exact casualty forecasts as historical conclusions. |
| Protection across eras | Direction, coverage, material, ammunition, and posture all matter; this research does not establish exact cross-era penetration or injury values. | Start with transparent coarse classes; mark unsupported pairings. A medieval shield is not granted arbitrary protection against every threat. |
| Horse fatigue and mobility | Historical sources establish relevance, not quantitative tactical curves for the specific animals and conditions. | Calibrate against suitable locomotion data if available; otherwise use visible bounded assumptions and test whether conclusions depend on them. |
| Horse response to unfamiliar stimuli | No defensible thirteenth-century-to-modern-gunfire response distribution was found. | Treat alternatives as hypothetical. Avoid both universal panic and universal immunity. |
| Human suppression and unfamiliarity | Doctrine establishes the importance of suppression in its own domain, not the exact response of the cross-era opponent. | Separate temporary disruption from injury and willingness to continue. Test model families and expose their influence. |
| Doctrine execution | Manuals prescribe; historical accounts describe selected episodes. Neither guarantees perfect execution. | Model variation, disrupted coordination, and recovery. Avoid encoding one side as flawlessly rational and the other as scripted. |
| Initial understanding of the opponent | The counterfactual provides no empirical prior beliefs or adaptation history. | A scenario-level assumption with multiple variants, not an invisible national trait. |
| Mission and operational support | The phrase “Mongols versus Marines” specifies neither an objective nor the attached support system. | Preserve the scenario contract. Do not silently give one side its wider army's resources while isolating the other. |
| Numerical resolution | Fast projectiles, rate scheduling, collision, and movement can fail independently of historical tuning. | Engine experiments must resolve these before interpretation. Results here are pending, not passed. |
| Aggregation and scale | Rendering more figures does not establish that group coordination, density, resources, and outcome accounting scale correctly. | Run conservation and comparative tests at each supported representation scale. |
| Whole counterfactual outcome | No historical ground truth exists. | Limit the claim to conditional consequences and sensitivity. Validate components where possible; do not label the complete encounter predictively validated. |

## 10. What tomorrow's handoff should require

The next implementation decision should be grounded in a **complete, inspectable vertical slice**:

1. An eligible free/open-source foundation with documented modification points for the required systems.
2. A frozen scenario manifest and an explicit list of implemented versus assumed couplings.
3. Executed geometry/timing/accounting tests, including the fast-projectile and cadence cases.
4. Distinct group behaviors that survive interruption, depletion, and a complete encounter.
5. A replay/event trace showing why the visible actions happened.
6. A small sensitivity experiment that changes an important assumption without changing unrelated settings.
7. A plain statement of what the evidence establishes and what remains exploratory.

A foundation that makes these seven items easy is more valuable for this goal than impressive rendering, very high entity counts, or an inherited roster with finely tuned competitive costs. The desired educational fidelity is attainable without joint-level simulation. It is not attainable by keeping all the causal omissions and adjusting damage until the expected side wins.

## Sources and exact locators

All cited sources were consulted through public web retrieval on 14 December 2026. The historical texts are primary accounts in translation; editorial introductions are identified as such. The military sources are public official publications or their official release/catalogue pages. No restricted material was used. No combat-performance measurements were collected in this research.

**[H1] John of Plano Carpini, warfare excerpts, chapters 15–16.** De Re Militari hosts the older English excerpt and identifies its edition; the passage combines description with advice to European opponents. [Text](https://www.deremilitari.org/RESOURCES/SOURCES/carpini.htm).

**[H2] John of Pian de Carpine, journey of 1245–1247.** W. W. Rockhill translation, Hakluyt Society, 1900; University of Washington Silk Road project. Relevant section IV (horse suitability) and the subsequent itinerary's provision of mounts/escorts. [Text](https://depts.washington.edu/silkroad/texts/carpini.html).

**[H3] William of Rubruck, journey of 1253–1255.** Rockhill translation, 1900; University of Washington edition with corrections/annotation against Peter Jackson and David Morgan's 1990 scholarly translation. Relevant beginning of the travel narrative and the discussion of seasonal pasture/water. [Text](https://depts.washington.edu/silkroad/texts/rubruck.html).

**[H4] The Secret History of the Mongols.** De Rachewiltz; shorter edition edited by John C. Street, 2015; §§190, 193, 199, 279–280 and introduction. The canonical landing page did not retrieve; the university edition was read through its mirror. [Catalogue](https://cedar.wwu.edu/cedarbooks/4/); [consulted PDF](https://altaica.ru/SECRET/lib/Rachewiltz_Secret%20History%20of%20the%20Mongols%20%28popular%29_2015.pdf); [university editorial context](https://libguides.wwu.edu/c.php?g=309045&p=2055927).

**[M1] US Marine Corps, MCDP 1, Warfighting.** Chapter 1, especially friction, uncertainty, complexity, and human dimensions. [Official catalogue](https://www.marines.mil/News/Publications/MCPEL/Electronic-Library-Display/Article/899837/mcdp-1/); [consulted official PDF](https://www.marines.mil/portals/1/Publications/MCDP%201%20Warfighting%20GN.pdf?ver=2019-01-31-).

**[M2] US Marine Corps, MCDP 2, Intelligence.** 7 June 1997, with change 1 dated 4 April 2018. Foreword; chapter 1, “Expectations of Intelligence”; chapter 2, distinctions between capabilities and intentions. [Official catalogue](https://www.marines.mil/News/Publications/MCPEL/Electronic-Library-Display/Article/899838/mcdp-2/); [consulted official PDF](https://www.marines.mil/portals/1/publications/mcdp%202.pdf?ver=2019-07-18-093626-303).

**[M3] US Marine Corps, MCDP 6, Command and Control.** 4 October 1996; relevant sections on information delay/distortion, the command-and-control spectrum, low-level initiative, and commander's intent. [Official catalogue](https://www.marines.mil/News/Publications/MCPEL/Electronic-Library-Display/Article/898678/mcdp-6/); [consulted Training Command PDF](https://www.trngcmd.marines.mil/Portals/207/Docs/TBS/MCDP%206%20Command%20and%20Control.pdf?ver=-r5VKX2JeUh1y6r0w056gA%3D%3D).

**[M4] USMC, MCRP 3-10A.4, Marine Rifle Squad.** 7 August 2020; foreword, pp. 1-9–1-10, 1-16, 1-24–1-25, F-1. [Consulted official PDF](https://www.marines.mil/Portals/1/Publications/MCRP%203-10A.4.pdf?ver=xMp-TvUOgArdOOnzhRRfkQ%3D%3D).

**[M4a] Official current-status catalogue for MCRP 3-10A.4.** Used for catalogue status, not to infer present equipment. [Catalogue](https://www.marines.mil/News/Publications/MCPEL/Electronic-Library-Display/Article/2472229/mcrp-3-10a4/).

**[M5] US Marine Corps, official announcement of MCDP 4, Logistics.** Approval dated 21 March 2023; especially paragraphs 2–2.b describing scope and the conceptual nature of the publication. The official indexed announcement supplied the evidence used here; the full manual was not relied on. [Release announcement](https://www.marines.mil/News/Messages/Messages-Display/Article/3335876/availability-of-marine-corps-doctrinal-publication-4-logistics/); [official catalogue](https://www.marines.mil/News/Publications/MCPEL/Electronic-Library-Display/Article/899840/mcdp-4/).

**[V1] NASA-STD-7009B, Standard for Models and Simulations.** 5 March 2024; §§4.2.3–4.2.7, 4.3.3–4.3.8. [Standard page](https://standards.nasa.gov/standard/nasa/nasa-std-7009); [consulted PDF](https://standards.nasa.gov/sites/default/files/standards/NASA/B/1/NASA-STD-7009B-Final-3-5-2024.pdf).
