# Next-session brief for the V3 implementation prompt

**Historical delivery recommendation — superseded 15 December 2026:** The owner's latest [browser rules and AI direction](../../architecture/v3-browser-ai-direction.md) requires local browser execution and reuse of suitable open-source components. The native-first delivery recommendations below are retained as the original research record. Use the [current implementation handoff](../../prompts/v3-implementation.md) for execution; existing native experiments remain comparative evidence and potential donors.

This is a planning input, not an instruction to merge an engine migration now. Read the research README, model/evidence contract and measured engine results before turning this into an implementation prompt.

## Owner's intended outcome

A free/open-source battle laboratory that can stage credible historical and counterfactual encounters at an understandable level of detail. Different infantry, mounted missile forces, mounted shock forces and modern teams must be recognizable through their conditional behavior, equipment, organization and limitations. AAA rendering and joint-level physics are out of scope. The project and handoffs belong in GitHub. Agent tests are headless/scripted; the owner conducts hands-on visual playtests.

## What the new prompt must change

The older V3 plan leads with 100k GPU compute. The proposed V3 should lead with a complete tactical model and a foundation decision supported by an executed small scene. Scaling follows demonstrated behavior. Free/open-source eligibility replaces the earlier preference for an exclusively MIT browser core as the engine-selection rule; browser access remains a useful product consideration.

Do not silently remove the production Node/headless separation, world-owned RNG, stable indexing or 16-byte SoA layout. They are current browser implementation contracts. If the proof supports a different foundation or representation, record and approve that architecture within the implementation decision, then change the relevant instructions explicitly. Preserve the purpose of determinism, inspectability and reproducibility rather than forcing native data structures to mimic browser storage.

## First deliverable: a bounded foundation decision

Give Recoil the first native proof slice. Use simple licensed original shapes or verified assets, normal game-level Lua/extensions and a small map with known traversable regions and occluders. Record custom components, engine facilities used, overrides, patches, build steps and remaining limitations.

The proof must cover a small set of connected behaviors: different mounted and foot movement; group intent and local execution; an interrupted order and recovery; protection state tied to visible pose; a target that can be seen, lost and remembered; finite firing resources/reload availability; and an encounter with a meaningful end condition. Verify the fast-projectile and temporal invariants separately. Demonstrate a viable human/horse pose pipeline; do not assume animated GLTF import works from the existing BattleLab assets.

Use the same behavior contract to estimate and, where needed, test the browser alternative. Reuse current BattleLab seams and tested donor mechanisms. Do not build two complete games. The decision artifact should say which candidate removes the most foundational work while delivering the required model and inspectable workflow. A successful robot-movement probe alone is not the decision.

Choose Recoil if its ordinary facilities make the connected slice substantially simpler and its content/inspection costs remain acceptable. Choose the browser path if the same compact model is simpler there and native integration fights the intended abstraction. If the proof misses a gate, name the concrete blocker and choose a scope adjustment; do not hide it behind a generic 'engine evaluation complete' claim.

## Portable model contract

Version these independently of the runtime:

- Scenario assumptions, map scale, force composition, mission, support, initial knowledge/readiness/resources, retreat exits and completion conditions.
- Equipment capabilities and dated doctrine/training profiles, with documented/reconstructed/abstract labels and sources.
- Group contacts and orders, local execution, weapon/protection/resource state and explainable transitions.
- Event trace, outcomes, selected diagnostics and reproducibility metadata.

Use one individual per simulated person initially, with one combined mounted agent where suitable. Changing the representation later requires conservation and behavior comparisons. Start with group-level beliefs, coarse protection and reload availability, and a mobility-loss state; detailed physiology and campaign supply chains are unnecessary.

## Behavior and scenario sequence

1. Numerical/geometry scenes: movement bounds, collision, shot cadence, resource conservation, cover versus concealment, and observation boundaries.
2. Four readable behavior families: shield infantry, mounted missiles, mounted shock, modern dismounted teams. Test turns, threats, interruption, losses, depletion, regrouping and exit.
3. A few comparable-period encounters to review whether those roles remain recognizable when combined.
4. The Mongols-versus-Marines scenario, under an explicit manifest and a small uncertainty/sensitivity panel. No chosen winner or forced balance target.
5. Complete-battle, longer-session and owner visual gates, then increased scale.

Modern profiles should use a verified dated equipment manifest. The consulted 2020 public doctrine provides modeling principles but does not verify a December 2026 roster. External support belongs in named scenario attachments; an isolated dismounted element must not be presented as the whole modern military.

## Evidence to carry forward

- V2.1 repairs are real, but main/live is still V2.0 at this research checkpoint. Check current heads before starting.
- The BattleLab baseline passes; controlled projectiles expose endpoint tunneling and descending-only collision. Correct that subsystem before adding direct fire.
- Legiomachia can supply mounted policy ideas after repairs, but stock Mongol definitions, regiment retreat and phalanx-specific wiring have measured defects. Its synthetic fast-projectile probes fail. Do not inherit its whole world uncritically.
- FLANKS builds and passes six integration tests; a 4,000-soldier contact scene reaches ninety seconds. It offers concrete infantry/formation/arrow mechanisms, but currently only four foot roles. Its 200k claim is not our benchmark.
- Recoil runs the local sixty-second mechanics fixture twice with matching sampled state. One intermediate arrival was unresolved, and old example content logs warnings. It has not demonstrated the intended historical content or combat model.
- No full Mongols-versus-Marines battle was simulated by this investigation. Proposed behavior tests are not already-passed release gates.

## Expected user experience

Offer a few understandable scenario controls and useful presets. The default inspector should answer why a group is doing something: observed threat, current order, readiness, ammunition, cohesion, protection state and mission status. Keep advanced assumptions accessible without presenting hundreds of internal constants. An omniscient observer camera is acceptable; tactical AI must still use its declared information.

The eventual result should explain conditional consequences and uncertainty, rather than assert an empirically verified outcome for a battle that never happened.
