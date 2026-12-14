# Legiomachia: executable behavior review and architecture implications

## Decision

**Use Legiomachia as a source of specific, tested behavior implementations. Do not replace BattleLab wholesale with this snapshot on the strength of its advertised repertoire.** Its base mounted archer and heavy cavalry execute visibly different policies. Two missing definition properties disable that distinction for the Mongol bow units, and restoring those properties is easy. However, separate advertised regiment retreat and phalanx behavior have interface defects, and the projectile model needs substantial work before representing modern firearms.

This is not an argument for keeping BattleLab's existing simulation by default. It shows why either a donor or an engine must earn adoption with the intended scenarios. If native delivery is acceptable, Recoil deserves preference as the next **simulation-foundation candidate** because it already provides movement, targeting, projectile and command infrastructure. Its human/horse animation integration and historical formation behavior remain real work. A browser requirement would favor retaining BattleLab's interface and renderer while replacing the tactical model behind explicit interfaces; it would not make a complete Legiomachia fork reliable by association.

## What was actually run

The source is pinned to [`b03eb764c77991b7cc7e63038979d9191e849647`](https://github.com/reki2000/legiomachia/tree/b03eb764c77991b7cc7e63038979d9191e849647). The upstream license is [MIT](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/LICENSE). All 106 tracked archive files match their original bytes; generated dependencies and build outputs are additional files. See `source-provenance.json`, `environment.json`, and `results/source-integrity.json`.

The normal smoke test (`npm test`), three upstream unit-test files, and production build all passed. The unit-test files cover personality, spatial grid, and equipment appearance. These passes establish that the checkout installs and runs its existing checks. They do not cover the role-specific failures below. Evidence: `results/upstream-validation.json` and the corresponding logs.

The independent harness uses actual upstream `World.update`, individual AI, regiment movement, contact, animation firing events, projectiles and damage. It records actual projectile creation rather than merely counting requests to shoot. Seven variants ran for 90 simulated seconds over seeds 7, 19 and 41: 21 controlled arenas. Each arena contains eight mounted subjects and 32 sword infantry, with initial regiment anchors 50 world metres apart. Army-level command updates are disabled in these arenas to prevent the general AI from replacing the comparison orders; real unit and regiment AI still execute.

Two full scenario runs use the normal army AI, engineering and objective systems. Two further 120-second arenas issue move, hold, charge, and another move during combat. The time step is fixed at 1/60 second. The experiments are headless Node tests, not browser playtests or a rendering benchmark. The scenarios, command schedules, command logs, summaries and selected-state hashes are preserved in this GitHub package. Large per-agent trajectory/event files referenced below are reproducible outputs; `results/trace-manifest.json` records their original checksums and selected results.

## 1. Working mounted archery exists, but the Mongol definitions do not activate it

The base `hcav` definition contains `skirm: true` and `range: 70`. Its controller dispatches to `thinkHorseArcher` through `T.skirm`. The Mongol `mg_harcher` and `mg_lightcav` definitions provide a bow rider and `hcav: true`, but omit both the dispatch flag and range. The `hcav` flag is not the dispatch condition. [Definitions](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/defs.js), [Mongol pack](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/eras/mongol.js), [mounted controller](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/ai/mounted.js).

| Variant | Actual arrows in 90 s, seeds 7 / 19 / 41 | Mounted melee-resolution calls, same seeds | Observed result |
|---|---:|---:|---|
| Base horse archer | 152 / 132 / 154 | 0 / 0 / 0 | Moves and shoots |
| Mongol horse archer, stock | 0 / 0 / 0 | 12 / 12 / 5 | Uses charge/melee/withdraw policy |
| Mongol horse archer, flag only | 0 / 0 / 0 | 0 / 0 / 0 | Archery movement policy activates, range remains missing |
| Mongol horse archer, flag plus range | 154 / 152 / 158 | 0 / 0 / 0 | Moves and shoots |
| Light horse archer, stock | 0 / 0 / 0 | 11 / 8 / 6 | Uses charge/melee/withdraw policy |
| Light horse archer, flag plus range | 143 / 139 / 143 | 0 / 0 / 0 | Moves and shoots |
| Heavy cataphract | 0 / 0 / 0 | 28 / 41 / 38 | Exercises form, charge, melee and withdraw states |

Evidence: `results/behavior/index.json`, with detailed scenarios under `results/behavior/`. The “flag plus range” experiments modify unit definition objects only in memory. The minimal unapplied change is included as `patches/mounted-archer-definition-experiment.patch`. Range 70 is copied from the functioning base unit; it is not a historical calibration.

All base arrows were launched while rider speed exceeded 1 world metre/second. All but one corrected Mongol-horse-archer arrow met that threshold; all corrected light-unit arrows did. Many launches occurred while the shooter's velocity had an outward component relative to its target. That demonstrates shooting while moving, including while moving away. It does **not** establish a coordinated feigned retreat, formation integrity, sensible ammunition use, or a tactically correct decision to disengage.

The units' `mode` field remains `form` while the dedicated horse-archer function controls movement. Therefore, the instrumented mode string alone is not a sufficient behavior classifier. The actual projectile events and trajectories matter.

## 2. Full-scenario integration confirms the repair and exposes a separate group failure

The normal Mongol-versus-base-era scenario was run for 90 seconds at size S and seed 7. It starts with 123 agents on the Mongol side and 343 on the other side. This is an integration fixture, **not an equal-force balance test**.

Stock Mongol mounted bow types launched zero arrows. With both definition repairs, horse archers launched 651 and light horse archers 305: 956 combined, of which 935 occurred while moving above the threshold. Dismounted soldiers are separate actor types; the stock Mongol side did launch eight foot-archer arrows after dismounting. Therefore “no mounted Mongol arrows” is the accurate claim, not “the entire Mongol army cannot shoot.” Evidence: `results/integration/mongol-vs-eastern-stock.json` and `mongol-vs-eastern-patched.json`.

Both full runs also recorded ten distinct non-finite regiment-goal fields: `tx` and `tz` for each of the five mounted-bow regiments. The stock case first records these at approximately 3.92 simulated seconds. Actor position, velocity, heading, health, morale and stamina remained finite in these runs; that does not make the invalid goals harmless.

The advertised feigned-retreat routine has three distinct contract problems, reproduced directly using genuine upstream agents and regiments:

1. It tests `m.alive` to identify living enemies, but a normal `Agent` has no such property. Four active archers are counted as zero living ranged enemies. The intended “do not kite a missile-heavy enemy” condition therefore fails.
2. It clamps destinations with `stage.extent`, which the actual stage lacks. The calculated destinations become NaN.
3. Even with experimental aliases for those two properties, it writes `tx`, `tz`, and `hold = false` while leaving the regiment's active order as `charge`. The next regiment update continues towards its enemy target rather than the retreat destination. In the isolated probe, the retreat goal is z = −86 while the anchor advances from −40 to −39.82 towards the enemy at +10.

The mounted definition repair does not repair any of those three issues. Evidence: `results/characterization/report.json`, sections `feignedRetreat`; [command routine](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/command.js) and [regiment update](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/ai/regiment.js).

## 3. The special phalanx modifier is disconnected from the actor's facing

The special phalanx damage function reads `t.face`; a genuine phalanx agent uses `heading` and does not provide `face`. A direct, isolated 100-damage probe produced 100 damage from the front, side, and rear. Adding a **test-only** property alias from `face` to `heading` produced 60, 115, and 135 respectively, matching the code's intended multiplier.

This isolates the phalanx-specific modifier. Other upstream melee and shield calculations have their own directional effects; the result must not be inflated into “all directional combat is broken.” Evidence: `results/characterization/report.json`, section `phalanx`; [combat implementation](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/combat.js).

The broader shield repertoire also needs interpretation. There are directional block probabilities and animation states for combat, blocking and bracing. A tight formation can add a protection modifier. These mechanisms do not by themselves establish the requested coordinated, incoming-arrow-triggered shield roof, with changes in coverage, movement and attack capability. That behavior needs an explicit state and coherent mechanical/visual transitions.

## 4. Modern firearms require a different projectile contract

The launch routine nominally assigns a higher low-arc speed to bullets but applies a global speed cap near 85 before small random variation. Collision checks begin only after projectile age exceeds 0.12 seconds. In an isolated fixture with one stationary, unshielded target on flat ground, bullets launched at 5 metres caused zero damage in all eight seeds; otherwise identical 15-metre shots hit in all eight. At close range the projectile passes the target before collision checks are enabled. Evidence: `closeRangeBullets` in `results/characterization/report.json`; [launch code](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/world.js), [projectile stepping](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/sim/projectiles.js).

A second, explicitly synthetic probe bypasses the launch-age filter and submits 85, 300 and 900 metres/second through the projectile API. Each of 64 starting phases has a continuous centerline segment crossing the full target width. At the fixed 1/60-second step, the sampled collision routine hits 64/64, 22/64 and 6/64 respectively. The faster values are not stock unit settings; they expose why simply increasing a “bullet speed” field would be insufficient. A swept intersection, ray method, or another verified equivalent is required.

These are numerical capability tests. They do not estimate real firearm lethality, accuracy, armor penetration or the outcome of a Mongol-versus-modern-infantry battle. The selected mounted controller also lacks an explicit ammunition inventory feeding its fire/withdraw decisions. Adding a gun unit is much smaller work than building the perception, cover, suppression, ammunition, command and casualty model needed for that comparison.

## 5. Determinism has a useful but narrow demonstrated scope

Four scenarios were repeated from the same seed and command schedule on the same host: base mounted archers, corrected Mongol archers, heavy cavalry, and the 120-second interrupted-order mounted-archer scenario. Every one-second checkpoint matched, as did every shot record and mode transition. The three 90-second repeats compare 91 checkpoints each; the 120-second repeat compares 121.

The hashes cover explicit actor, regiment and animation fields plus every projectile typed-array buffer. They do not serialize every world subsystem or PRNG state. This is **selected-state, same-host, fixed-step reproducibility**, not complete save/load replay, cross-platform determinism, or browser-frame-rate invariance. Evidence: `results/integration/replays.json` and the `fingerprint` function in `scripts/behavior-harness.mjs`.

The browser loop uses variable step sizes for smaller battles. Therefore the README's broad same-seed statement should not be substituted for the narrower result demonstrated here. This browser-loop observation is source analysis; this package did not run differing browser frame-rate schedules. [Main loop](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/src/main.js).

## Reuse cost and the browser/native decision

| Route | What the evidence supports inheriting | Work and uncertainty that remain |
|---|---|---|
| Whole Legiomachia fork | Working browser deployment, procedural humans/animals, base mounted archery, charge/melee/withdraw policy, seeded headless execution | Fix disconnected era behaviors; retest command interactions; replace or extend projectile, perception and resource models; adopt its complete actor/regiment/animation contracts |
| BattleLab browser shell with selected donors | Existing product interface plus adapted mounted policy and kinematic ideas that passed the arenas | Define a new tactical model; bridge representations explicitly; supply movement/obstacle reliability and modern-combat primitives; maintain the integrated subsystem yourselves |
| Recoil native foundation | Engine-level pathfinding, targeting, commands, projectile physics, networking and replay facilities, documented by the engine; a separate native fixture was run in the wider review | Build historical melee formations, shield postures, horse behavior, suppression and doctrine; establish the human/horse art pipeline; rebuild or bridge the interface and packaging |

Recoil's [official rationale](https://recoilengine.org/articles/choose-recoil/) enumerates its RTS facilities. Its [current GLTF import guide](https://recoilengine.org/docs/guides/getting-started/blender-gltf-import/) calls the importer experimental, says skinning was not retested after initial implementation, and says embedded animations are unsupported. This does not mean animated humans are impossible; it means importing existing animated BattleLab assets is not an established drop-in route. The native fixture in the wider review tested stock robot movement and visibility, not mounted combat or humanoid graphics.

The current browser renderer is not a sunk-cost justification for keeping its simulation. Conversely, Recoil's maturity does not confer historical doctrine automatically. If native delivery is acceptable, I would fund a narrow Recoil historical-unit slice before committing further to an entirely custom browser simulation: one mounted archer, one shock cavalry unit, one shield unit, and one modern ranged team on a small obstructed map. It must demonstrate coherent commands, visible state transitions, working line of sight/cover, finite ammunition, and a verified fast-projectile path. This is a concrete test of the unknown integration work, not another engine catalog.

For a mandatory browser product, I would retain the shell, replace the capability/doctrine abstraction, and adopt only audited Legiomachia mechanisms. The donor port should expose intent, movement constraints, actions and observable state; copying its whole world into BattleLab would introduce two competing actor and formation models. Its AI is coupled to its own agents, regiments, target references, spatial queries, projectile events and procedural animation timing. The code is reusable, but the subsystem boundary must be designed.

## Limits and corrections to the earlier selection rationale

No run here measures browser FPS or maximum capacity. The pinned README advertises sizes up to roughly 20,000 agents and an experimental Node step cost near 30 ms. Those are author-reported claims, not our measurements. The earlier claim that JavaScript object agents impose a 2,000–4,000 ceiling is not established by this evidence and should not be repeated as a reason to reject the project. [Pinned README](https://github.com/reki2000/legiomachia/blob/b03eb764c77991b7cc7e63038979d9191e849647/README.md).

The longest independent scenarios here are two simulated minutes, with small arenas and one larger deployment seed. There is no long-session stability proof, crowded choke-point qualification, historical calibration, asset review, or capacity bakeoff. The source's default smoke test and successful build coexist with documented behavior defects. The defensible lesson is to select a foundation by executable behavior contracts and the amount of verified infrastructure it supplies, while treating both new code and borrowed code as unproven until those contracts run.
