# Browser foundation for BattleLab V3

**Owner escalation, 15 December 2026:** this document selects supporting infrastructure; it does not establish that the required rules or AI engines are complete. The [integrated-engine checkpoint](../plans/v3-behavior-priorities.md#blocking-checkpoint-deliver-the-integrated-rules-and-ai-engines) now governs the next session. Preserve the component evidence below, but demonstrate meaningful capability-dependent combat and hierarchical decisions through one working loop. Generic marker games remain engineering controls. The owner identified further symptom-by-symptom tuning as a major product blocker.

**Decision on 15 December 2026.** Retain BattleLab’s browser application, 20 Hz TypeScript world and dedicated Worker. Use Yuka for bounded utility selection. Keep movement, resources, scoring and replay authoritative in the local world. The product needs an explicit objective and one recoverable order per group. Changing an engine cannot decide what counts as a successful defense.

[Owner’s launch and AI contract](https://github.com/edvaisman/BattleLab/blob/c6c76a2d9188042d693836294bd70a8aec138c07/docs/architecture/v3-browser-ai-direction.md) · [Acceptance suite](https://github.com/edvaisman/BattleLab/blob/c6c76a2d9188042d693836294bd70a8aec138c07/docs/research/v3-scenario-suite.md) · [Handoff](https://github.com/edvaisman/BattleLab/blob/c6c76a2d9188042d693836294bd70a8aec138c07/docs/prompts/v3-implementation.md)

The [15 December release policy](https://github.com/edvaisman/BattleLab/blob/c6c76a2d9188042d693836294bd70a8aec138c07/docs/architecture/v3-cloud-assist-and-release-policy.md) permits optional off-device jobs with the same core. GitHub remains authoritative for development and ordinary releases. The separate [private capability experiment](https://github.com/edvaisman/BattleLab/tree/c6c76a2d9188042d693836294bd70a8aec138c07/docs/research/sites-capability-probe) produced matching 12 + 12 and 24 tick results in its own runtime, and a different full digest in local Node. Consequently, separate observations for display, dated commands for rerunning an encounter, and full checkpoints for compatible builds. An observation player must never imply authority to resume. A live backend and cross-runtime continuation require their own qualification. Continue normal releases on GitHub Pages until a qualified release delivers actual backend assistance.

## What changed the decision

The [first study](https://github.com/edvaisman/BattleLab/tree/57b10ea47bf7810ea1d4722e1eb690e4f1fea909/docs/research/v3-open-engine-evaluation) asked for one matched Recoil game. Its 24 native movers established a useful starting point. Its BattleLab checkout preceded the enclosed fortress release. The independent study froze [V2.1.0](https://github.com/edvaisman/BattleLab/tree/99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d). A fresh worktree at that release passed frozen install, typecheck, 122 tests and a production build before these component checks.

- [Lantern Court](https://github.com/edvaisman/BattleLab/blob/54954a6/benchmarks/behavior/court.json) used one game rulebook in two languages, 512 paired-design trials and eight repeats. It includes limited observations, moving pieces, contact, recall, finite tokens and an end condition. The 32 timed openings produced 26 garrison wins here and 14 in native Recoil. Twenty pairs had different winners. All 384 recalled visitors rejoined in Recoil versus 336 here. Recoil’s better regrouping is a useful target. Its separate visibility mask and local movement also change what the rules observe.
- Sending the native move command in the same frame as opening the gate admitted 178 of 768 visitors. Waiting one simulation frame admitted all 768. Both the desired behavior and failure are in the [record](https://github.com/edvaisman/BattleLab/blob/54954a6/docs/research/fortress/protocol.md). Test physical outcomes in addition to the winner. A nominal order acknowledgement is insufficient.
- Both passes of the 10,000-person timed passage agreed in each runtime. Of 5,000 movers, 4,423 arrived within three units on the general BattleLab route versus 3,838 in Recoil. Recoil admitted 4,915 into the enclosure. BattleLab's separate existing front-specific approach got 5,000 to their places. These are externally ordered exercises. They do not qualify an autonomous contested crossing. Keep separate measures of entry, dispersion, place recovery and obstruction.
- V2.1 can return a draw for inactivity with an occupied courtyard. The two supplied Grand Siege starts also ended differently with their original settings. This motivates explicit hold, capture and unresolved conditions. The large, separately seeded release sweep and diagnostic runs remain separate from component selection. Preserve the [frozen study branch](https://github.com/edvaisman/BattleLab/tree/feat/astra-foundation-benchmarks). Do not use its public seed as a target to tune a winner.

Native Recoil 2026.09.03, GPL-2.0-or-later, [pinned Linux archive](https://github.com/edvaisman/BattleLab/blob/54954a6/tools/behavior/recoil/setup.py), supplied QTPFS, physics, local movement, units, a clock, model pieces and rendering through normal extensions. We supplied the rules, group intent, interruptions, memory, maps, art, test oracle, launcher and spectator interface. The native prototype has no ordinary-browser delivery, compatible editor or branching history. The owner's subsequent requirement for a single local browser game settles the delivery choice. No native code or executable is linked into the application.

## What to reuse

[Run the probes](../../tools/v3-components/README.md) · [Raw records and exact inputs](../../benchmarks/v3/components.json)

| Need | Candidate, license and pinned source | Evidence and integration decision |
| --- | --- | --- |
| Browser application and physical state | [BattleLab 99b0f9d](https://github.com/edvaisman/BattleLab/tree/99b0f9d), MIT | Keep the typed arrays, identity packing, seeded streams, collision grid, terrain, formation layout, Worker, camera, animation, editor and history seams. Isolate the new rules by scenario version. Preserve V1 and V2 semantics on legacy imports. The earlier endpoint and direction tests warrant a swept contact check for moving game pieces. |
| Group decisions | [Yuka 0.7.8](https://github.com/Mugen87/yuka/tree/e6250dc7f5899fa9a752d817cfa4b0d37e7fd983), MIT | Adopt Think.arbitrate and GoalEvaluator. Supply a narrow observation object and ordered evaluators. Last equal score wins. Reuse scratch state outside checkpoints. No second actor graph, renderer or autonomous steering loop. Zero diagnostic random reads in this path. Isolated exports cost 1,413 gzip bytes. |
| Alternative controller | [Mistreevous 4.3.1](https://github.com/nikkorn/mistreevous/tree/cba815f7b3f6c197670994fbe5b6bef5cc6871e7), MIT, plus lotto-draw 1.0.2 MIT | The synchronous tree passed all action comparisons with explicit random and time hooks. Constructing 80 trees still read the global RNG 3,840 times for IDs. Capturing pending private tree state or promises adds an unnecessary restore surface. Leave it in the comparison only. |
| Navigation | [recast-navigation-js 0.44.0](https://github.com/isaac-mason/recast-navigation-js/tree/8a2ece9f8b4947fcb328e17c7ac76c41744021b3), MIT, with its [Recast fork](https://github.com/isaac-mason/recastnavigation/tree/599fd0f023181c0a484df2a18cf1d75a3553852e), Zlib | The embedded Wasm ran in both Workers. It found all open destinations and returned partial paths as success on every closed request. Enforce endpoints in any adapter. Keep the existing clearance grid for these height fields. It already handles terrain changes and needs no tessellation, second mesh, Wasm initialization or additional 227,202 gzip bytes. Revisit for measured multi-level navigation needs. |
| Task ownership and scheduling | [CircuitAI](https://github.com/rlcevg/CircuitAI/tree/e3bebd34e312cebb91cb9fccceba7f9d6aaa9c41/src/circuit), GPL-2.0, and [Quake III Arena](https://github.com/id-Software/Quake-III-Arena/blob/dbe4ddb10315479fc00086f08e25d968b4b43c49/code/game/ai_main.c), GPL source with file notices | Source review only. Circuit’s Scheduler::ProcessJobs and MilitaryManager::Init use separate intervals and frame offsets. BotScheduleBotThink spreads work across frames. Adopt those principles with a simulation-tick quota. Keep asynchronous completion outside the ordering contract. No copied source or assets. |
| Mounted roles | [Legiomachia](https://github.com/reki2000/legiomachia/tree/b03eb764c77991b7cc7e63038979d9191e849647), MIT | Twenty-one earlier tests found distinct mounted controllers and missing stock wiring. Reuse the behavioral distinction and test through actual roster definitions. The separate object world, retreat failures and hidden state assumptions make it unsuitable as the host. |
| Formation and contact checks | [FLANKS](https://github.com/ggand0/flanks/tree/7250037cb8321078dfc39bc71cc45d460f772406), MIT OR Apache-2.0 for code | Six upstream checks and a 4,000-actor contact run in the earlier research. Keep the regression ideas and shared geometric tests. Rust/Bevy integration and four foot roles provide no demonstrated browser path for the full roster. No audio or source imported. |

Use the existing 0 A.D. conversion and attribution boundary for historical art. Licensed art stays in its own packs. The separate [mounted pack](https://github.com/edvaisman/BattleLab/issues/13) includes skins, scale, axes, gaits and measured motion. An adapter can sample the actual articulated poses once per kit and detail level for instanced playback. Avoid maintaining a skeleton or animation mixer per person.

## Implementation and acceptance boundaries

1. The renderer reads the world. A group decision reads its own state, explicit orders, allowed map data and dated observations. It proposes an order. A common validator owns acceptance, interruption and failure. A suggestion cannot directly change a member's state or score.
2. Reserve explicit space for commands. Coalesce only routine review requests. A pending group keeps its oldest due time and receives current observations at service. Record response delays, work and backlog. The diagnostic with 96 groups reduced worst delay from 68 ticks to 11. Frame rate and task completion time never choose orders.
3. Keep snapshots or deterministic reconstruction of pending work, local streams, resources, cohort state, map changes and mission progress. A launch link selects the same scenario in the regular browser. A lost graphics context pauses presentation. Real hardware, app suspension and embedded launch require owner checks.
4. Use the existing WebGL2 and CPU Worker path without shared memory, required WebGPU, paid inference or remote game state. A diagnostic Worker run is evidence for that adapter only. Physical phones, iPads, large contested scenes, and long-play checks require separate records.
5. Keep the system a historical sandbox with fictional scoring and interaction rules. Results only describe the declared game. Historical notes and uncertain assumptions travel with the scenario. No claim of historically calibrated outcomes follows from the software tests.

## Saving in an embedded browser

The [owner's probe](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/research/sites-capability-probe/README.md#owner-device-report--15-december-2026) succeeded in Chrome after the download inside ChatGPT failed. The probe does not establish whether a game session survives a switch between browsers. A browser can also silently ignore an anchor click, so a request for a file is never evidence of delivery.

Open **Mission → Save** to pause. **Save JSON** and **Export report** request a file and show the same text. **Copy text** selects the text for manual copying if the clipboard API fails. **Select all** works independently. A separate **Share file** button appears only for a file the browser reports it can share. It never opens the system sheet without a tap. A report contains the spectator view, both teams and device measurements. Only share it deliberately.

To continue in a normal browser, copy the scenario link into Chrome or Safari. For a long setup, copy the JSON, open the same game in the other browser, then use **Mission → Save → Paste JSON → Check setup**. Verify the name, people and order count before selecting **Load this setup**. Editing the text cancels validation. The parser enforces the same 256 KiB and schema limits as the file importer. A report, a local checkpoint and an offline movement recording each serve a different purpose and cannot be pasted as a scenario.

The scenario transports setup and dated orders and starts at tick zero. Checkpoints use private browser storage. Rule 6 keeps earlier local records in their existing slots, offers their validated setup for export, and refuses to restore an incompatible simulation snapshot. Changing rule versions can change results. To carry the exact observed positions into another player, keep the offline movement recording from that session.

The scripted browser checks in `tools/v3-smoke.mjs` compare downloaded JSON with visible text, simulate blocked downloads and clipboard refusal, cancel a simulated share, test selection and restore a validated paste. They cannot certify a specific app's native file handling. On an owner device, check copying and pasting across apps with an edited group and an order. Verify a real downloaded file in the Files app and separately return to the original tab to test the local resume point.

## Review of group and individual behavior, 15 December

The eight-minute public siege on 0485c90 reproduces the owner's two count
pairs at ticks 8358 and 9590. Both defending relays still hold all 12,600
tokens combined. Visiting relay and support pieces have recorded 145 close
actions. A guard pose selects the same historical clip as an action. A guide
may abandon its own space for a banner centroid even though that centroid
has no occupant. The longer commander game recorded zero of 32 returns
remaining assembled through the next five seconds.

Apply the [owner's updated research, sections 2–6](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/architecture/v3-browser-ai-direction.md#2-separate-mechanics-from-decisions)
to these failures. Retain the pinned Yuka evaluators, existing terrain,
tick scheduler, action validator, actor grid, and snapshots in the table
above. We need stable assignments, roles, local evidence and a handoff
from a pause to walking. A new path mesh, second world or remote planner
cannot give a seated person, an empty banner or a formation a valid next
action. The alternatives and their browser costs above still apply.
Use the separation of responsibilities in the Killzone presentation,
persistent goals from Halo 2, and F.E.A.R.'s principle that a reported
action must have an implemented cause. Use the earlier FLANKS contact
checks and Legiomachia role separation as test ideas. No external game code
or assets imported. The [diagnostic](../../benchmarks/v3/diagnostics/intent/README.md)
measures behavior separately from a victory or loss.
