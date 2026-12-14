# Independent skeptical review: V3 model scope and engine choice

**Date:** 14 December 2026.  
**Question:** an audited browser hybrid retaining BattleLab's shell versus a native Recoil foundation, under a free/open-source-only constraint.  
**Status:** review of the current investigation, not an additional engine benchmark. Later test results can supersede the evidence snapshot below.

## Verdict

The evidence supports **redesigning the tactical model and making the first V3 work item a matched comparative slice**. Recoil is now a serious contender backed by a completed native simulation probe. Neither that probe nor the donor experiments yet delivers the intended educational model.

Preserve useful scenario, inspection, and presentation work behind a clear simulation interface. Do not commit a broad content migration until one candidate demonstrates a complete, inspectable proof slice. That is a bounded gate, not a request to research indefinitely: collision/cadence, mounted versus foot behavior, limited knowledge, resources, and a coherent end state are the discriminating tests.

The central risk is replacing a homegrown, incomplete model with several imported, incomplete models and calling the result mature. The opposite risk is treating a successful native infrastructure probe as sufficient evidence for a complete migration. Existing browser access, inspection, and verified behavior have prospective reuse value; that value must be weighed against future integration cost, independently of money or effort already spent.

## Evidence: what follows and what does not

| Observation | Defensible conclusion | Unsupported conclusion |
|---|---|---|
| BattleLab's unchanged projectile fixture hits endpoint controls but skips a crossed target; rising-shot control also misses. | Its present projectile resolver is unsuitable for a direct-fire extension without correction. | All of its movement code must be discarded; 20 Hz inherently prevents correct direct fire; or merely raising tick rate fixes the complete model. |
| The V2.1 audit reports substantive maneuver improvements and a completed 10,000-agent supplied scenario. | There is reusable work and meaningful verification within that fixture. | Long-play reliability, historical doctrine, cover, or modern infantry are thereby validated. |
| Investigators report zero arrows for stock Mongol riders and restored firing after setting both skirmish behavior and range; the reported full scenario produces 956 arrows in 90 seconds. | The repair restores a disabled behavior path in the tested configuration. | Mounted tactical behavior is historically validated, ammunition is modeled, or the donor is a ready V3 replacement. Shot count is not a measure of judgment or coordination. |
| Legiomachia's characterization records missing field/API assumptions in phalanx/feigned-retreat paths and degraded fast-projectile sampling. | Advertised features need execution tests and adaptation before reuse. | Every other subsystem is faulty, or every targeted repair will be prohibitively expensive. |
| FLANKS built successfully and passed 6/6 upstream headless integration tests. A separate 4,000-soldier contact run completed 2,700 ticks / 90 simulated seconds with exit 0, reached its contact/hold/salient stages, and remained undecided. | Native execution and the specified integration checks work; formation/contact behavior can be inspected in a longer fixture. This strengthens its value as a candidate or donor. | It supplies cavalry or firearms, has demonstrated production-scale performance, or has passed a tactical-quality criterion. The recorded 2.23 m held-regiment drift has no asserted quality threshold. |
| Recoil completed two 60-second runs with 24 moving stock robots and one stationary enemy, firing disabled. Commands included movement, interruption, and return; observed LOS changed from false to true. The 1,464 selected-state rows had identical hashes. | A real headless fixture can exercise movement/orders, inspect LOS, and repeat selected state in this environment without engine-source changes. This materially strengthens its candidacy. | Historical formations, combat, custom assets, BattleLab integration, full-state/cross-platform determinism, or production-scale performance are established. |

Recoil's intermediate sample had **23/24** movers within the fixture's 80-engine-unit arrival threshold; the return sample had **24/24** within it, with a maximum distance of 78.629 engine units. Thus it was not perfect intermediate arrival. Each run logged **31 warning/error lines**, attributed by the investigators to older content; classify them before calling the pipeline clean. Reported run times include startup and an artificial speed cap and are **not a performance comparison**. The LOS transition demonstrates an inspectable engine state; it does not yet prove a proposed tactical controller respects that knowledge boundary.

FLANKS' six integration checks cover repeat hashes, thread-count invariance, CLI behavior, and population guards; they are not its complete source-level test inventory. The longer run used an unoptimized diagnostic build, had no asserted tactical-quality threshold, and supplied no rendered-performance measurement. “Undecided at 90 seconds” is an observation, not automatically success or failure.

Evidence inspected, using the planned archive paths: `battlelab/projectile-result.json`; `battlelab/baseline.json`; `flanks/BATTLELAB_GAP_MEMO.md`; **`flanks/research-result.json`**; `legiomachia/results/characterization/report.json`; `recoil/acquisition.json`; **`recoil/result.json`**; and the [pinned BattleLab architectural instructions](https://github.com/edvaisman/BattleLab/blob/e3e0a6b463c5fd8f059292938c0b971243c4cdd8/AGENTS.md). The extended Mongol shot count remains an investigator-reported observation. This reviewer read the records but did not rerun the fixtures. BattleLab source pin: `e3e0a6b463c5fd8f059292938c0b971243c4cdd8`; Legiomachia characterization pin: `b03eb764c77991b7cc7e63038979d9191e849647`; FLANKS: `7250037cb8321078dfc39bc71cc45d460f772406`; Recoil: `2026.09.03`.

## The fair comparison

| Browser hybrid | Native Recoil |
|---|---|
| Preserves the existing access and inspection flow; potentially enables a deliberately small, transparent model. | Has demonstrated repeatable headless movement/order handling and LOS inspection in a local game fixture. The remaining question is the cost of the required combat and group model. |
| We own the integration between navigation, formation intent, collision, perception, equipment, and rendering. Imported algorithms do not remove that responsibility. | We own the historical/modern doctrine, resource policies, teaching interface, and any adaptations to engine assumptions. A native foundation does not automatically own those for us. |
| Key risk: independently plausible donor modules disagree about time, units, authority, entity lifecycle, or target information. | Key risk: required behavior fights built-in controllers or requires invasive engine changes, undermining the expected reuse advantage. |
| Strong case if the proof slice is robust and understandable without recreating a large general-purpose engine. | Strong case if documented extension points deliver the same slice with materially less custom foundational code and acceptable installation/tooling. |

### Preserve the architectural baseline until the proof warrants changing it

For the browser candidate, retain the repository's existing headless separation, world-owned seeded randomness, absence of global mutable simulation state, stable dense agent indices, and WGSL-aligned 16-byte SoA strides (`kinematicsA`, `kinematicsB`, `steeringMeta`, `animLive`). Preserve honest distinctions between represented, simulated, alive, and rendered populations. An algorithm donor must adapt to that contract rather than silently undermine it.

The comparative experiment is allowed to examine a different runtime; it does not by itself amend those architectural invariants or authorize replacing the current delivery path. Reconsider browser delivery and the particular SoA/backend contract **only after** the matched proof demonstrates a worthwhile benefit and a V3 architecture decision records the consequences. Some goals—reproducibility, inspectability, truthful counts, and clear model/rendering boundaries—should survive either runtime, even if their implementation changes.

Free/open-source alone does not require browser delivery. Equally, prior browser work is not disposable merely because native software is available. Compare the future value of the existing scenario/inspection experience and the cost of retaining it with the native candidate's demonstrated savings. A native runtime need not discard portable scenario data or the model's inspection concepts.

Do not compare debug native builds with optimized browser builds, rendered frame rate with headless simulation throughput, different population representations, or different fidelity. Record equivalent simulated duration, agent meaning, work performed, hardware, build flags, and failures.

## Evidence that should change the recommendation

**Favor Recoil** if one small module uses ordinary supported extension points to demonstrate constrained mounted movement, distinct group policies, observed-state targeting, finite resources/reload availability, protective geometry, reliable fast-fire resolution, replay/event inspection, and a completed encounter—and the browser alternative would require us to implement substantially more foundation code. Count the custom glue and overrides, not just the lines in the scenario script.

**Favor the browser hybrid** if audited components can support that same slice behind a small explicit interface, while Recoil requires bypassing its normal movement/weapon controllers, modifying engine internals, or sacrificing the desired unit/group abstraction. Browser delivery and a simpler inspectable model are real advantages when they are actually demonstrated.

**Favor neither proposed integration yet** if both only demonstrate moving figures and projectile emission. Deliver the proven components and a narrowly scoped V3 specification instead of presenting a prematurely chosen framework as the solution. If a decision is required before the proof slice finishes, label it provisional and state the missing gate.

## Minimum critical unknowns

1. **Source and asset eligibility:** are all components selected for redistribution genuinely under suitable free/open-source terms, including assets and transitive dependencies? A public repository alone does not answer this. Record the exact revisions and licences; no commercial fallback is in scope.
2. **Behavior ownership:** can the intended controller reliably own a group's orders while members execute movement, combat, interruptions, and recovery? The stale feigned-retreat API is a concrete reason to verify the whole command path.
3. **Knowledge boundary:** can tactical code operate on observations instead of global live positions? A cosmetic fog layer is insufficient.
4. **Motion/combat/protection coupling:** do facing, readiness, cover, and movement affect the same authoritative rules that drive visuals? A working arrow emitter does not establish this.
5. **Numerical/time correctness:** continuous or equivalent collision, retained event timing, and conservation must work at the chosen tick rate and acceleration of simulated time.
6. **Whole-encounter closure:** can groups run out of resources, lose targets or members, disengage/regroup, and finish the declared mission without oscillation or unbounded pursuit?
7. **Operating cost:** can the selected approach be built, tested headlessly, debugged, and replayed with a comprehensible workflow? Recoil's real fixture reduces this uncertainty; custom content, warning cleanup, full state inspection, and the intended educational flow still need proof.
8. **Maintained scope:** what minimum features are supported now, what must be written, and what would require changing the engine? Estimate from a real extension, not feature lists.

## Scope correction: enough fidelity, without overbuilding

The minimum mechanisms need not imply maximum granularity. Group-level contact beliefs can be adequate initially. A combined horse-and-rider entity can carry a loss-of-mobility state without simulating a separate animal body. Coarse firing availability and reload intervals can teach resource constraints without modeling individual cartridges in a chamber. Suppression can be a transparent temporary state; it does not require a detailed psychology model.

The minimum is **preserving the causal distinction**, with clear assumptions and tests. Full remount networks, supply economies, exact contemporary equipment allocation, elaborate injury, and joint animation are separate expansions. This keeps the model achievable while preserving recognizable differences.

The [model/evidence memo](model-evidence.md) supplies the source basis and uncertainty ledger; its proposed tests are not already-passed gates. [NASA-STD-7009B](https://standards.nasa.gov/standard/nasa/nasa-std-7009) distinguishes implementation verification from validation against a represented system. The engine comparison and scope recommendations here are this reviewer's analysis of the local evidence, not conclusions supplied by that standard.

**Recommended handoff wording:** “We have identified concrete defects, confirmed useful fixes, and run a repeatable native Recoil simulation. The first V3 work item is the same small completed encounter on the browser and native candidates. We will preserve the current browser/SoA baseline until that comparison supports an explicit architectural change. Recoil is a serious contender; neither candidate inherits historical accuracy automatically.”
