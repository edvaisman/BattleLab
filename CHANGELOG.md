# Changelog

All notable changes to BattleLab will be documented in this file.

## V4 private playtest · Command Room

- Lead ten formations on Ridge, Crossing and Supply. Give one unit a separate assignment, delegate it back or try the [timed Ridge comparison](benchmarks/v4/command-room/README.md).
- Preserve saved armies and pinned deployments through compatible setup changes. Preview conflicts and cancel without losing edits.
- Restore strategy changes, validate scores and withdrawals, and keep the original replay rules available. Check the learned opponent at mission end as well as 80 seconds.

## V4 private playtest · Spears or cavalry?

- Choose who answers the center in [two 3,000-person battles](benchmarks/v3/neon/helpers.md). Follow your chosen unit, compare winners and check the survivors of both formations even if you leave the decision to the commander.
- See how many people were already at the post when the call arrived. The first count after orders no longer appears as evidence that an order moved the group.
- Compare 16 paired assignments and 36 alternatives from four saved positions. The field report checks 48 replays at a shared time and again at each finish.

## V4 private playtest · Help at the center

- In Supply Lines, give a formation one order to reinforce the west, center or east on friendly losses. Leave it with its commander until the call. See dispatch, arrival, interruption or refusal in the order review.
- Play [two starts](benchmarks/v3/neon/standing.md) with the same teams and opposite consequences. Compare control of the west and center through the earlier finish. The new choices use the existing combat and scoring rules.
- A clean repeat of the 656-game self-play study reproduced all three model files and four records. The optional team and the default remain unchanged.

## V4 experiments · Larger teams and relief

- Compare the two-million-parameter models, separately trained roles, opening decisions, memory and public scoring rules on matched boards. [Results](benchmarks/v3/neon/learning-updates.md).
- Compare the cost of holding, handing back and sending relief in Supply Lines. Include failed handovers and the post that loses support. [Results](benchmarks/v3/neon/relief.md).

## V4 private playtest · The Long Orchard

- Try the first extended [Neon self-play team](tools/v4-s3-t10/README.md) in the live game or Field command. The saved team identifies the new weights. The current trained team stays in place.
- [Replay one decision](benchmarks/v3/neon/orchard.md) with either command team. Compare a second start where the same instruction backfires. The map shows the order and the current action separately and numbers your formations.
- The offline schedule contains 656 training and evaluation games plus 134 orchard games, with checks for refused orders, replay and movement.

## V4 experiments · Live self-play

- Reproduce the [General and commander learning experiment](tools/v4-s3-t10/README.md), add optional training that matches exploratory choices, and verify 728 games against a fixed opponent. The player defaults stay the same.

## V4 private playtest · The western post

- Play four [live Supply Lines decisions](benchmarks/v3/neon/west.md). Send the cavalry and spears independently, compare an immediate charge to a delayed one, or take the spears back to the depot. Keep control or return the formation to its commander at the second pause.
- Focus on all five public posts during these exercises. Use **Full field** to see the whole map. Preserve the normal headquarters information limits, order queue and export format.
- Integrate Neon's 15 counterplay comparisons and verify 94 additional games through the player controls.

## V4 movement recovery

- Restore offline crossing experiments with their own route settings and reject invalid queue entries before changing the battle. Keep player saves bound to the selected map's rules.

## V4 private playtest · A second request

- Play a [fourth field decision](benchmarks/v3/neon/decisions.md#a-second-request). When the center commander declines, decide whether to ask again. Compare scores and the remaining spears. Both requests are ordinary recorded player orders.
- Explain recent orders, existing cover and new assignments in the Command panel and decision guide from the player's own command records. Avoid attributing an old refusal to a later review.

## V4 recovery checks

- Verify the shape and contents of simulation buffers before restoring a saved battle. Reject corrupt formation data, impossible time steps and control characters in setup names and identifiers.
- Reuse collision result storage for each simulation while preserving the original movement calculations.

## V4 experiments · Handing command back

- Compare the [Commander School model](benchmarks/v3/neon/school.md) with the live team and scripted officers after a real player hold.
- Recheck each field decision on eight new starts from both sides. Record why the commander could decline, and the outcomes after a new request.
- Check the rear guard's withdrawal signal on six more starts and replay two standing orders with player override controls.

## V4 private playtest · One decision, two endings

- [Choose one field order](benchmarks/v3/neon/decisions.md) in three real battles. Compare both scores and the surviving soldiers in the selected formation after a second run.
- Ask an active commander to hold closer, press, combine, spread, arrange relief or continue at the next review. Direct player orders have priority. The request and response survive replay and recovery.
- Pair the original General with Neon's 113K commanders or give the 113K General the original commanders. Both are experimental choices.
- Fix the large black triangle that could cover the field on returning from Supply Lines. The renderer now has space for all five flags.

## V4 private playtest · The Last Crossing

- Choose an army headquarters on the expanded map. See where the last enemy contact was reported, how long it took to arrive and which orders the troops accepted.
- Give the rear guard a [route to take after cover ends](benchmarks/v3/neon/crossing.md#give-the-order-yourself). Try the same crossing at a fixed time, change the order while waiting, or hand the formation back.
- Set both Compact Town armies clear of buildings and one another. Old links still replay their original deployments.

- [Guide the supplies across a defended river](benchmarks/v3/neon/crossing.md), cover the near bank and get the survivors out. Try an alternate ford from the same opening with 300 or 3,000 people.
- Give a crossing, hold or handback order directly on the map. The player can follow individual routes and replay what actually happened.
- Compare three [Neon command teams](tools/neon/README.md), rotate the value of linked positions in Supply Lines and compare matched terrain.

## V3 browser playtest · Unreleased

- [Try a different tactic](benchmarks/v3/standing-orders/receiver/README.md) after a commander receives reinforcements. Follow the actual formation and compare both endings with the General's transfer held fixed. Return to the previous comparison or the live turn.

- [Crossed both legal archer posts with the two General decisions](benchmarks/v3/standing-orders/local/archers.md) in the new owner example and traced the first changes in individual motion, ammunition and health. Offline only.

- Kept the Field command screen's comparison of accepted orders independent of the policy loader. An automated browser check now flags a second policy download.

- Added **Use local troops if help is unavailable** to standing reinforcement orders in Field command. Compare a single legal local decision with the original plan. Check whether the destination, formation movement or another command's orders actually changed. Includes [three replayable examples](benchmarks/v3/standing-orders/local/examples.md).

- Registered a 64-start test of optional local action when the General cannot transfer a formation in response to a report.

- Traced a 96 cm change of archer post through physical movement, shot timing and both endings, including a control with identical play. Added headless checks of the private replay against Daring and Balanced.

- Registered a field test for the same 96 cm shift of an archer post on four different maps.

- Added **What did memory change?** after a finished battle. Rebuild an automatic decision from that leader's earlier observations, test a single legal alternative, compare both endings and return to the original result. Includes independent Ridge and Valley traces.

- Compare what each formation did with and without a standing order over the same seconds. Follow the two replays from the same point and save both measurements in the battle notes.

* [Set a standing order](tools/field-lessons/desk/standing.md) in Field command. Tell the General how to respond to the next report, compare both endings and inspect whether each formation followed through.

* Added **Test a reply** after two field command endings. Revisit a later decision, inspect which reports or memories changed assignments, replay one legal choice and return to the two originals. The same trained pair and five rival profiles remain available. [Try two Ridge examples](tools/field-lessons/desk/replies.md).

- Take over a real General decision on four 3,000-person fields. Delegate to three commanders or choose their tactics. Undo a decision and compare two complete outcomes, including delayed reports, accepted orders, movement, casualties and withdrawals.

- Try seven decisions across the Ridge, Wooded Valley and Open Steppe. Inspect friendly troops and a delivered report, choose an order, then compare both completed battles and follow actual assignments. Six cases link to the ordinary game. One is a labeled experiment.

- Follow orders from the Mission timeline or Command history. Step around a decision, see the first observed change when known and return to the prior moment. Helium contributed #152.
- Fixed an early rewind crash, incorrect confirmations and movement credited to a rejected or superseded instruction. Removed abandoned future observations and kept the order list bounded. Narrow screens wrap long explanations and keep the buttons in reach.

- Bring a saved custom army to either side of the current board. Preview or cancel before applying, then choose either General. Integrates Helium #148.
- Compare four [recorded commander choices](tools/field-lessons/README.md), including every available alternative, with individual movement and score changes. Open each original battle in the game. The deployed neural policies stay the same.

- Select several friendly formations before Go, then move or rotate them together. Undo restores the whole selection in one step. Helium implemented the deployment controls and the live archer inspector in #145 and #146.
- [Compare one push with repeated pushes](benchmarks/v3/profiles/archer-study/neon/README.md) in 160 matched starts from Gemini Neon. The optional one-push trial remembers a completed order across reloads. Standard play keeps the existing rules.

- Add a [playable comparison](benchmarks/v3/profiles/archer-study/evening.md) for foot archers ordered to clear space after spending their arrows. [Trace the Ridge reversal](benchmarks/v3/profiles/archer-study/ridge.md) through all four formations, replay the advance at 296 seconds, and test whether they take ground when ordered. The comparison uses its own save slot. Standard games and existing replays keep their rules.
- Add The Wooded Valley and The Open Steppe. Each starts two equal 1,500-person armies, including reserves. Watch the command map, move into 3D or take command of either side.
- Carry Gemini’s moving shield lines, close combat decisions, reserve relief, cavalry recovery and flank turns through the regular command chain. Keep retreating shields on the bridge in `profiles-v8`. Store the rule version with each new game so earlier games replay as originally played.
- Fix a WebKit crash when switching from setup to local playback. Check the final score in the browser and keep troop counts, motion and arrow trails together across a rewind.
- Check the new maps and crossing from recorded positions. Reproduce the delegation and withdrawal studies independently. Track movement for the same surviving soldiers and compare army losses at the same elapsed time.

- Compare two recorded 40-on-40 defences at the same instant. The 40 paired results include 13 cases where sending both squads forward cost a win. Verify recovery timing on all four controller combinations. Existing game builds and saves are unchanged.

- Reproduce an order dependence when two groups recover simultaneously. Add an opt-in field where both sides see a re-forming threat on the following recovery step. Preserve the five-profile release and its replays.

- Replayed the three affected hold missions in both army orders, including one former winner reversal. Verified the six corrected player links and the riders’ unchanged attack orders.

- Added two synchronized comparisons of the trained team's first chance to move a deployed formation. Inspect the actual reports, commander orders, paths and final scores. Verified the three independent browser save slots and replay after the relevant orders.

- Combined the frozen General and its commanders with all five styles in an optional matchup build. Keep the same Ridge start when changing sides. Watch a reserve receive orders on the live map or take command. Each playtest retains its saves.

- Added a comparison of orders and movement when only one General changes. Follow all 80 Ridge games and six transfer battles through the replay viewer. The records now separate direct transfers, returns through reserve and arrivals under a later order.

- Restored v4 for new profile battles. A shield line keeps withdrawing at range. The v5 experiment and earlier replays retain their recorded behavior. Added two isolated checks of response range and duration.

- Follow the delayed counter-response on the Ridge. The field book now compares a single screen order and a later archer order in separate copies, with a link to the affected formation in the live game.

- Traced replacement orders through arrival and engagement. Added fixed-duration withdrawal comparisons with the new response enabled for both armies or just one formation. Kept the stationary shield response in review after it exposed moving infantry to extra losses at range.

- Shield troops still under attack during a failed withdrawal can fight back, seek cover or defend their rally post. The new behavior applies to new profile games and respects player orders and exhaustion. Older battles keep their original rules.

- Watch the selected formation on the live map, read its current order and pause or change speed. The 3D view stops drawing while covered, then resumes from the same battle.

- Added a guided relief review and measured recovery under attack through checkpoint restarts on the Ridge and Crossing. The earlier complete comparison stays on its own field version.

- In new profile games a fresh unit approaches its tired partner, who covers until support arrives and recovers locally when safe. Shield troops can finish close fighting and recovery. Retired partners leave the order immediately. Commanders check real movement and actions before declaring a route blocked. Earlier field IDs retain their own behavior.

- Added an offline review of all 80 General matchups and six transfer trials, including replay setup, legal contacts, actual dispatches and measured movement. Added uniform sampling of the five frozen profiles to the existing offline learner.

- Added opt-in [formation progress reports](docs/reviews/v3-formation-progress.md) for command games. Groups that are actively fighting or waiting in a queue no longer spend that time reporting a blocked path. Genuine stalls reach the General and trigger another route check. Saved games keep their field version.

- Kept a fresh formation from reversing early on a neighbor's fatigue alone. The command panel now shows recipients, order age, release status, failed progress and the separation between an incumbent and its relief.

- Fixed army-order-dependent starting offsets, review slots and route timing for continuous missions on field revision `profiles-v2`. The earlier profile rules remain readable. Staff time incoming support against the public capture or denial clock.

- Added five optional General profiles, separate choices for both armies, a swap button and a mixed-force review field. Preferences rank permitted plans based on friendly capabilities, delivered reports and the public objective clock. Integrated Gemini's Contested Ridge and crossing, with separate behavior for braced shield ranks, bow support, mounted skirmishing and heavy cavalry. The front waits for a fit replacement in position before giving up a scoring post. Versioned the changes to mixed-cell observation and exact overlap resolution.

- Added **Neural v1 · Reports only** as an optional General for either side. Mission shows the preferred plan, alternative and accepted changes. Neural play runs locally and retains player locks, replay and checkpoint recovery. Existing games keep their selected controllers.
- Added CPU self-play training, versioned actor export and paired comparisons against Fair and Full board with untrained, memory and opening controls. Played the learned policy directly against the reserve-opening rule and against active Fair from an identical opening on separate sets of 200 seed pairs. Tested a deterministic release followed by Fair against the unchanged Fair opponent. Rechecked the selected training run after a resume and compared two additional initializations. The offline inspector replays each candidate assignment from the same review. See the [evaluation](benchmarks/v3/neural/README.md).

- Adjust starting positions with **Deploy**, then save, compare and export custom setups in **More battles**. A rejected placement preserves the previous draft.
- Open **Map** to follow or inspect a group on a phone. Use **Review timeline** at the result to visit recorded events and return to the finish.
- Fixed a WebKit crash copying the terrain into the small map. Reopening the large map and changing screen size keep the terrain and group markers aligned.
- Replay checks now require an accepted player order and compare the state restored in the actual browser, including the local fallback.

- Earn a point per second for each controlled square or circle. Both sides keep earned points through ties. The live panel, results, saves and recordings show the same score. A permanent departure stops delaying a win once the objective is secure. Recoverable groups still have time to come back.
- Start Market District with 1,000 people per side, matched street widths and shared access to route planning. Generals compare the score, time left and commitments before sending another group. New starts correct four team assignments in the collection. Existing links and imports retain their original rules.

- Start from a map and two sides. Choose an optional scenario, customize the setup or go straight to last side standing. Search the collection from the shorter menu.
- Lead either side or watch. Give one or several groups orders, hand them back to the general, review decisions and save earlier branches. Continue a compatible session after reload. Imported setups keep their rules unless the player makes a current-rules copy.
- Select reports-only or full-board generals independently. New menu games, shared setups and comparison links now carry the chosen controllers. Single-objective decisions now use delivered requests, observed progress and time remaining. Groups that break can recover and return. Permanent withdrawals and elimination remain distinct.
- The nine map defaults and their menu entries use the same rosters and starting space. New links retain those positions, including the corrected Lantern Relay street starts.
- Fatigued groups can rest in place in timed games. Mounted groups now regroup toward their assigned area after each run. The browser's battle picker uses the dark palette in WebKit.
- Integrated the mobile gesture corrections, cover and group inspection tools, historical presentation kits and paired boards from the Neon queue. Withdrawal exits match the visible map and replay.

- Bellstone Watch now scores sustained occupation of four streets with a six-minute deadline. Integrated the Mongol host, Bellstone town, spectator trails and Stonebridge Fair. Added a menu for the supplied scenario packs and preserved the earlier comparisons.

- Added [Bellstone Watch](content/scenarios/bellstone/README.md), nine importable crossover games for comparing the stock command trial's finite projectiles, building obstruction, woodland cover and four-squad movement.

- Added the two #32 transport kits, five #34 building variants, gate trim and the selectable #39 Marine platoon. Squad marks track interpolated centers and keep their identities as groups leave play.

- Staged Gemini Neon's bridge and ford art, woodland silhouettes and field standards on the V3 ground-art review branch. V3-only terrain selection shares one switch. Added [four playable era games and twelve reusable company designs](content/scenarios/neon/README.md).

- The separate ground art review for #29 adds Gemini Neon’s courtyard paving, worn earth roads and grass textures to V3 missions. Earlier game modes keep their existing materials.

- Published the private 3.11 command playtest. Groups now coordinate entrance coverage, handovers and outward turns using actual occupants and delayed reports. Support groups seek usable positions behind partners and stay out of the transit queue. Mission → Groups shows progress.
- Added the [owner replay comparison and transfer checks](benchmarks/v3/diagnostics/coordination/README.md). Both visiting columns now contribute. The full garrison still denies entry to the inner half, and movement remains uneven across the two wings.

- Integrated Antigravity’s medieval foot guard kit and reusable design, including automatic selection for High Medieval melee/polearm infantry alongside the medieval archer, three levels of detail, license records, untouched Norse `medieval` variant, and procedural fallback.

- Integrated Antigravity’s medieval archer kit and reusable design, including automatic selection for High Medieval archers, three levels of detail, license records and a procedural fallback.

- Integrated Gemini Neon’s procedural market halls and tiled workshops into Market district, Village relay and Expanded district. Building silhouettes follow the occupied rectangles and require no external downloads.

- Added an opt-in command trial for the browser Worker. Groups react to local fronts, delayed reports, supply, formation readiness and linked assignments. Individuals share eligibility and equipment rules across AI and player control. Distant reserves stage before commitment.
- Added protection and drill comparisons to the existing group editor, saved the engine choice in setups and links, and retained the marker fixture. The browser identifies rules 3.10 and the candidate source when supplied at build time.
- Recorded the [first integrated review](benchmarks/v3/diagnostics/command/README.md), including the mixed ridge, fixed forty, peer control and the owner's Siege roster. Ridge losses remain highly asymmetric. Device recognition and wider qualification are still open.

- Escalated the owner's rules/AI concern to a P0 product blocker. The next checkpoint is a playable integrated rules and command loop using the same interfaces for mixed-force and fixed-40 configurations. Reclassified the detailed task list as supporting acceptance and restricted further courtyard tuning to defects that block that milestone. Development remains paused.

- Recorded the owner's next-session priorities for movement, meaningful combat capabilities, distinct doctrine, reusable tactical interactions, coordinated command and cross-scenario qualification. Linked the plan from AGENTS, HANDOVER and ROADMAP.
- Preserved the supplied Grand Siege setup and a qualified record of eight owner screenshots. The input revision does not identify the pictured executable. This documentation update changes no runtime rules and keeps development paused for today.

- Rule 9 gives each wing room to narrow on the approach to the courtyard. Following groups leave room for extra rows. Groups already inside can continue to their posts when another friendly group needs room. The inspector shows the queue point, entrance lane and changing width.
- Compare assigned places with actual positions at eight times in the offline Grand Siege viewer. Filter the measurements by side and time. The live regression test checks visitor overlap, mixed groups and lasting recovery.

- Wide groups ordered to leave can cross a friendly queue to reach the return lane. Corrected a cross-browser difference in passage waypoints during a withdrawal.
- Added **Find crowding** and a close-up viewer for 34 regroup endings and four approach samples. Preserved four reserved comparisons, the unsuccessful early departure test and the corrected controls.

- Added an offline viewer for individual assignments at 33 visiting regroup endings and four late observations. Preserved the three extra seed pairs, five controls and browser continuation results.

- Rule 8 gives groups persistent courtyard posts, ordered passage and a temporary alternate waypoint after an unsuccessful regroup. Mission inspection reports how many members occupy the objective and which post the group owns.
- Members turn toward a valid neighbor before a close action. Relay and support groups retain their own game roles. Guarding, resupply and stale observations no longer generate repeated action poses. Earlier setups remain exportable.
- Added the eight-minute Grand Siege launch link, live 10,000-person behavior check, synchronized replay with five individual position samples and production Worker continuation test. The recorded scenarios leave visiting recovery and balance open.

- Added optional objective games using ordinary Workers and WebGL2, bounded Yuka decisions, contact history, dated orders and explicit results. Historical titles describe the setting. Group tags, markers, lives and clocks are fictional game rules.
- Added six scenario families with comparison cards, touch inspection, a local resume checkpoint, setup links, text transfer and offline movement recordings.
- Integrated the mounted and fortress packs with the V3 renderer. Kept the public scenario compatibility corpus. V2.1 remains the production entry.
- Added formation recovery tests and a paused view of current people, assignments, heading and displacement through rewind. Preserved the failed pilot observations and the inconclusive balance evidence.
- Added a synchronized comparison of two recorded games with group selection and a shared clock, time-matched measurements and a separate check of occupied places during recovery. Archived 18 engineering cases, nine fresh repeats, the small court regression and browser results.

## [Unreleased] — Portable mounted art pack (V3 preparation)

- Added a self-contained, rigged glTF 2.0 portable mounted pack (`assets/packs/mounted-v3/`: fictional unarmed `outrider.glb` and `warden.glb`, `manifest.json`, `sources.json`, and CC-BY-SA-3.0 `LICENSE.txt`; `2,194,755` bytes total; not registered in runtime rosters).
- Added a deterministic, one-command Python converter and QEM simplifier (`tools/asset-import/mounted-v3/`), local double-build reproducibility check, optional WebGL2 contact-sheet script, and offline animated motion QA tests (`tests/mounted-pack.test.ts`).

## [Unreleased] — Portable fortress art kit (V3 preparation)

- Added an original MIT-licensed modular stone fortress glTF 2.0 kit (`assets/packs/fortress-v3/fortress_kit.glb`, `manifest.json`, `LICENSE.txt`; `466,430` B total) with 10 reusable modules across 3 LOD tiers (`LOD0`/`LOD1`/`LOD2`), a shared `1024×512` RGBA procedural masonry atlas with inverse-alpha team accent mask, a deterministic generator (`tools/asset-import/fortress-v3/build.py`), a pure TypeScript segment assembler (`assemble.ts`), an offline comparison contact sheet, and offline Vitest geometry/opening regression tests (`tests/fortress-art.test.ts`).

## [Unreleased] — Public scenario compatibility corpus (V3 preparation)

- Added an offline save-compatibility corpus (`tests/fixtures/scenario-compat/`) archiving all 21 public release scenarios across `v1.0.0`, `v2.0.0`, and `v2.1.0` (11 deduplicated byte blobs with preserved release provenance), 5 original valid edge fixtures, 10 focused invalid fixtures, and 6 in-memory limit cases.
- Added an engine-agnostic semantic comparator library and CLI (`tools/scenario-compat/{checker,cli,collect,in-memory-cases}.ts`), an optional standalone Playwright subpath re-export check (`tools/scenario-compat/browser-check.mjs`), and offline Vitest coverage (`tests/scenario-compat.test.ts`).

## [2.1.0] - 2026-12-15

- Enclosed Hilltop Fortress on all four sides. Added a 10,000-unit Grand Siege, automatic siege and garrison setup, a keep-armies option and an occupation objective for old armies without siege units. The minimap, Live Stats and replay track the gate and breaches.

- Reworked formation movement across all scenarios. Groups share objectives, preserve their deployed wing, wait for allies at narrow crossings and slow down for lagging ranks. Groups near a map edge make room for their full footprint.
- Replaced individual flight toward the border with group retreats, limited rallies and separate accounting for survivors who withdrew. Inactive positions can reach a stalemate. Live Stats shows the current action and the minimap marks the selected group’s next waypoint.
- Added the opening briefing with headcounts, unit mix, explained health comparison, optional commander styles and adjustable aggression, creativity and discipline. The original opening and manually pinned orders remain available.
- Smoothed motion between Worker frames, corrected camera transitions and strengthened contrast at high zoom levels in the top-down view.
- Added six new unit types and animated models across Bronze Age, Han and fictional modern games. Added three presets and original sound cues. [Credits](ATTRIBUTIONS.md) cover the licensed material.
- Added full battle, replay, withdrawal and stationary-camera checks. [Measurements](benchmarks/v2.1.md) cover formation integrity, performance and automated browser tests.
- Legacy files still load. Movement and battle outcomes intentionally change in this release. Both earlier release tags remain available.

## [2.0.0] - 2026-12-14

- Added Roman, Athenian, Carthaginian and early medieval Norse infantry from licensed sources with instanced animation, distance-based detail, terrain relief and grass.
- Matched walking phase to measured stride, added cached multi-angle views for distant units and simplified smooth ground for high cameras.
- Added fixed-clock Worker playback, two transferable buffers, playback telemetry, local fallback, byte-bounded replay and explicit timeline branches.
- Added a portable design library, mobile controls, cinematic orbit, clean view, CC0 spatial sound effects and a small fictional showcase.
- Unified validation at editor, file and runtime boundaries. Removed live mechanics edits. Preserved V1 content IDs and the v1.0.0 release.
- Added 2 m A* routing and dynamic corridor widths. River and fort scenarios can play differently.
- Added full-state determinism checks, repeatable CPU benchmarks, software WebGL smoke and verification before Pages deployment. See [measurements](benchmarks/v2.md) and [credits](ATTRIBUTIONS.md).

## [1.0.0] - 2026-12-14

### Added
- **Repository & Permanent Infrastructure**: pnpm TypeScript monorepo (`apps/web`, `packages/{scenario-schema,terrain,simulation-core,analytics,renderer}`), GitHub Actions CI (`ci.yml`), automated GitHub Pages deployment (`deploy-pages.yml`), asset registry (`assets/registry.json`) with automated license policy validation, `AGENTS.md`, `HANDOVER.md`, `ROADMAP.md`, `ATTRIBUTIONS.md`, and research audit report (`docs/research/engine-and-asset-audit.md`).
- **Decoupled Deterministic SoA Simulation Core (`@battlelab/simulation-core`)**:
  - WGSL-aligned `vec4f` / `u32` Structure-of-Arrays buffers (`kinematicsA`, `kinematicsB`, `prevPose`, `steeringMeta`, `identityPacked`, `animLive`).
  - Sparse dirty-cell counting-sort uniform spatial grid with per-cell army bitmasks and stable agent indexing.
  - Per-world seeded PRNG (`mulberry32`), fixed `20 Hz` simulation timestep, state hashing, and full typed-array keyframe snapshot rewind/replay.
  - 7 historical unit archetypes (Light Infantry, Heavy Infantry, Spear Phalanx, Sword Cohort, Archers, Heavy Cavalry, Siege Onager) and 6 factions.
  - 7 formation shapes (`line`, `shieldwall`, `phalanx`, `wedge`, `loose`, `square`, `column`), 7 tactical stances, rank-closing file replacement, scalar crowd-density braking, bounded turn rates, stamina/fatigue, recomputed morale with 8-sector flanking/encirclement detection, discipline-weighted rout contagion, rallying, cavalry charges, braced anti-cavalry spears, and 3D ballistic arrows/boulders.
- **Procedural Tactical Terrain (`@battlelab/terrain`)**:
  - 5 presets (`open_plains`, `rolling_hills`, `river_crossing`, `forested_valley`, `hilltop_fortress`) across 3 sizes (`340m`, `520m`, `760m`).
  - Rivers with bridges and shallow fords, clustered forests with movement drag & missile canopy attenuation, and destructible stone fortifications that collapse into passable rubble breaches.
- **3D WebGL2 Renderer (`@battlelab/renderer`, Three.js `0.186.1`)**:
  - Procedural articulated multi-part historical meshes animated on the GPU via custom `onBeforeCompile` vertex shader (`aPartId`, `aAnim`, `aTeamTint`) in `<= 7` instanced draw calls for up to 10,000+ combatants.
  - Golden-hour sky dome, vertex-colored & detail-textured terrain, waving heraldic regiment banners with live morale bars, instanced arrows/boulders, GPU dust/breach particle FX, adaptive shadow guard, and 4 camera modes (Free-Flight, Ground-Level 1.85m, Top-Down, Formation-Follow).
- **Interactive Scenario Editor & Lab UI (`apps/web`)**:
  - Direct 3D terrain drag-and-drop placement & rotation gizmos, formation/army builder, terrain generator, strict JSON save/load with allowlist validation, 5 built-in scenarios (including `Cannae-Inspired Envelopment` default and `10,000-Agent Clash of Empires` benchmark).
  - Playback controls (Play/Pause, Slow-Mo `0.25×`–`4×`, single-tick Frame Step, Reset, interactive Rewind Timeline Scrubber), Soldier Inspector card, interactive 2D Minimap, live Population & Cohesion curves, CSV/JSON telemetry export, and transparent Epistemic Assumptions panel.
- **Automated Verification & Benchmarks**:
  - 15 Vitest automated tests covering determinism, population accounting, NaN/Inf invariants, terrain/river/siege mechanics, serialization/migration, rewind replay, pathological stress tests, 10k stability, and 3D geometry validity.
  - Headless Node.js benchmark runner (`pnpm bench`) across 1k, 2.4k, 5k, and 10k agents.
