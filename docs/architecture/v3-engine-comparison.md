# Engine comparison for the browser candidate

**Retain the local browser engine.** Use Yuka for bounded group decisions, keep the headless simulation authoritative and preserve Recoil as an independent movement and behavior reference. Recoil performed better in the recall test. Its existing facilities do real work, but adopting it would still leave the product responsible for its objectives, group behavior, calibration and browser delivery. The [V3 integration decision](https://github.com/edvaisman/BattleLab/blob/215c6b8/docs/architecture/v3-foundation-decision.md) gives the browser component measurements. See the [benchmark protocol](../research/fortress/protocol.md) for experimental scope.

## Why start with the result rule

V2.1 can count remaining groups and inactivity without requiring control of the courtyard. In [eight intact Grand Siege starts](../../benchmarks/behavior/occupancy.json), the garrison won seven. In four of the eight starts visitors met the observer's sustained-occupation test. With Hold assigned to the garrison, visitors met the observer test eight times and the released game reported three garrison wins and five draws. The observer reads without changing play. Comparing those two criteria is enough to expose a scoring mismatch. It cannot establish a general probability of winning.

The [ordering control](../../benchmarks/behavior/order.json) changed the outcome on 47 of 64 seeds after the roster order of two otherwise matched groups changed. This checks the sensitivity of individual runs. It does not imply a fixed advantage for the first team, which won 58 of 128 trials.

### Does the existing editor setting explain the outcome?

The [wall-setting check](../../benchmarks/behavior/strength.json) compares each of 12 new seeds under five conditions per preset, with the original commanders. The ordinary wall conditions use the editor endpoints. Two further conditions open the rest of the front immediately after the second section changes. These paired copies match through the change tick, including the world digest. A fifth condition starts open. The unmodified V2.1 game decides every result.

| V2.1 start | Grand Siege, garrison / visitors / draws | Hilltop, garrison / visitors / draws |
| --- | --- | --- |
| Maximum | 11 / 1 / 0 | 0 / 12 / 0 |
| Maximum, later widening | 11 / 0 / 1 | 0 / 12 / 0 |
| Minimum | 9 / 0 / 3 | 0 / 12 / 0 |
| Minimum, later widening | 1 / 0 / 11 | 0 / 12 / 0 |
| Open from the start | 12 / 0 / 0 | 12 / 0 / 0 |

On Hilltop, changing the timing of full access reversed the outcome in all 12 pairs. In Grand Siege at the minimum setting, later widening turned eight garrison wins into draws with no resulting visitor wins. Median peak visitor occupancy increased from 496 to 1,346.5. Those draw-heavy games are inconclusive about competitive balance. The original scoring rules can reward a state that looks quite different from control of the court. Neither a higher editor setting nor a single global advantage multiplier can explain both maps. This supports measuring actual entry, possession and route completion in the replacement rules.

These are auxiliary comparisons with their own seeds. The 975-start V2.1 release sweep is still incomplete. Keep the holdout and the new objective experiments separate.

## Flat movement on a quiet host

The [ordinary run](../../benchmarks/behavior/scale.json) asked 100, 400, 2,500 and 10,000 people to travel the same 32 game units on open ground. Each size ran three times per engine in alternating order, with no competing benchmark process. The [pose control](../../benchmarks/behavior/fixed.json) repeated the 24 trials with native joint updates disabled. Every actor in all 48 runs ended within one unit of its place. Each engine reproduced its own quantized endpoints at every size, including across the change to native joint updates.

For 10,000 people, 12 game seconds required a median 0.909 s in the V2.1 TypeScript loop and 25.022 s in headless Recoil. With the native pose script disabled, the medians were 1.027 s and 12.051 s. The Recoil change reduced median elapsed time by 51.8%. Both engines were unrendered. The browser game normally does presentation work on the GPU, while the native test includes synchronized pose updates in the first run. The two batches ran in sequence with variable host clocks. Timing differences include the adapters, the native clock and other runtime work. The start of the process and loading are excluded. These numbers cover one uniform translation without interaction. They do not measure a rendered game, contested movement, mobile frame rates or V3 throughput.

## Passage behavior at scale

The [moving crowd](../../benchmarks/behavior/passage.json) includes 5,000 travelers in the 10,000-person test. On the changing route 4,423 from the browser adapter and 4,915 from Recoil entered. At the narrower final location tolerance, 4,423 and 3,838 arrived respectively. Recoil reached halfway earlier. The [existing specialized route](../../benchmarks/behavior/front.json) brought all 5,000 through. The measured ceilings belong to this geometry and workload. The [spacing observations](../../benchmarks/behavior/spacing.json) and [per-step checks](../../benchmarks/behavior/crossings.json) separate crowding from wall crossings. Apparently invalid chords between one-second samples disappeared on replay at the actual step cadence.

## What the native prototype established

**Recoil is viable.** The unmodified Linux release ran an original game through ordinary extension points. QTPFS handled pathfinding. Recoil handled local movement, collision, occupancy of blocking objects, a coarse visibility mask, model pieces, a simulation clock and a spectator camera. There is no engine fork, forced actor relocation or second pathfinder in Lua. The prototype has working start files, a validated recipe format and frame data. A separately installed engine and compiler are needed to launch it.

**The rules that matter most here still belonged to BattleLab.** Our code supplied group goals, their distinction from individual destinations, order interruption, memory expiry, the common geometric sight check, contact and recovery, token availability, contextual protection, eligibility, scoring and all observer tests. Our code also built a map, a pair of animated character models and a small spectator interface. Recoil provides real infrastructure savings for a desktop RTS. This exercise found little reduction in the work of defining what a formation should do or when a fortress has been held.

**The browser side also required adaptation.** The release has no clean interface for external group orders. For the synthetic exercises, the adapter replaces the strategic planner and opponent search on a private simulation instance, configures the matched field and supplies group goals. The engine continues to step formation motion, local steering, terrain, separation and fatigue. BattleLab lacks a built-in sight query equivalent to the native one. Recoil receives individual destinations and has an additional visibility mask. Shape, steering, contact, rotation and integration differ. The released fortress trials use neither adapter.

### Paired Lantern Court trials

A portable TypeScript rulebook runs in Node and compiles to Lua for Recoil. Each trial has 24 visitors and 24 garrison members in eight groups. There are separate foot and mounted roles, a recall, a time-limited objective and a temporary tag that changes scoring eligibility. This is a fictional behavior fixture. It does not attempt to reproduce the V2.1 battle in Lua.

| Timed opening, 32 paired seeds | BattleLab | Recoil |
| --- | ---: | ---: |
| Garrison wins | 26 | 14 |
| Garrison wins with front absent from the start | 23 | 18 |
| Runs with all 24 visitors inside at least once | 32 | 32 |
| Median first entry | 14.2 s | 14.6 s |
| Visitors still waiting 20 seconds after opening | 0 / 768 | 0 / 768 |
| Observed early or out-of-aperture crossings | 0 | 0 |
| Physically recalled and rejoined | 336 / 384 | 384 / 384 |
| Dispersed group observations | 0% | 1.55% |
| Runs showing contact loss, expiry and refill | 32 | 32 |
| Panel blocks | 219 | 241 |

The two engines returned **different winners on 20 of 32 matched timed openings**. The garrison won only in BattleLab on 16 seeds and only in Recoil on four. The paired difference was 37.5 percentage points, with a descriptive two-sided sign test of p = 0.0118. With the gate available from the start, both engines returned 16 garrison wins yet they still disagreed on 18 individual winners. Balance can shift during a port even if an overall win rate happens to match.

All visitors stayed out in both sealed controls. Disabling the panel removed every block. Removing the recall yielded 30 garrison wins in BattleLab and 12 in Recoil. The full set of 512 trials and eight fresh repeat launches is in [court.json](../../benchmarks/behavior/court.json). All eight repeats matched within their runtime. The recorded samples reproduced all 113,285 observation frames, including 61,995 from 292 native games. The independent execution of the same rules verifies the translation under recorded inputs. A common defect could still pass both paths. The [pilot correction](../research/fortress/protocol.md#run-log-and-corrections) documents just such an error caught by a separate test.

### A convincing false positive

Sending the move commands on the exact native frame that removed the gate yielded **32 garrison wins in 32 trials**. Only 178 of 768 visitors entered. With one native frame of delay, about 33 milliseconds, 768 entered and the garrison won 14 times. With six frames, all 768 entered and the garrison won 13 times. We use the one-frame version in the comparison and retain every variant. This demonstrates an integration hazard in the prototype. The underlying engine cause has not been isolated. A test for the winner alone would have rewarded the broken handoff.

## Delivery and remaining risks

- **Inspection.** Existing BattleLab has an editor, scenario files, a Worker, history, branching and a formation inspector. The native game can restart an arena recipe and expose a trace. A native product still needs equivalents for the editor, historical content, save compatibility, branching, replay controls and distribution. The portable policy and verified capture formats can survive either decision.
- **Art and licensing.** The native experiment uses generated, articulated S3O characters and original environments. All 32 standard timed native runs moved the five measured joint components, covering foot and mounted motion, the two panel states and a hand gesture. The automated graphical run checks a full-information spectator view, both character types, wall pieces, captures and a decision. Readability, natural motion and device performance remain for owner review. The ten licensed GLB kits already in V2.1 use a different animation pipeline. A production-scale native conversion has yet to be demonstrated. [Antigravity’s pack](https://github.com/edvaisman/BattleLab/issues/13) is deliberately independent of the engine.
- **Platform.** Recoil's official 2026.09.03 Linux x86-64 archive and a clean local reinstallation produced identical executable hashes. The archive is 33,025,734 bytes and the extracted release contains 120,434,745 bytes of files. These installation sizes differ from per-scenario downloads. The runner keeps the GPL engine separate and preserves notices. A bundled product would need a distribution and source compliance review. Native mobile and browser delivery remain unproved.
- **Reproducibility.** The shareable records include successful and failed cases. The headless logs reported a ground effects texture atlas initialization error in all 292 native court launches, along with filesystem detection warnings on this host. The runner tolerates those known messages only in the applicable modes. The graphical check requires completion and rejects the atlas error. No manual visual evaluation or physical phone measurement was conducted. Reproducibility claims are limited to the pinned implementations and tested environment.

## Work transferred to the browser candidate

1. Express the fortress objective explicitly in game state. Publish each side’s active occupants, the objective clock and the reason a result became final. Define how contested, abandoned and unresolved courtyards behave. Check those cases separately from combat outcomes.
2. Give each formation one authoritative order with a destination, progress measured across members and an explicit blocked or complete state. Preserve a valid route for trailing actors as openings change. Separate a declared Hold from a failed movement order. Keep the current front-specific route as a measured reference.
3. Re-run the intact, two-gap, open, smaller-map, roster-order and group-recovery controls on fresh paired seeds. Track crossing validity, crowding, unfinished groups and outcome explanations alongside garrison wins. Decide on balance changes after the result measures the intended objective.

Revisit native delivery if the product becomes desktop-first, or if equivalent group behavior proves too expensive on the browser path. A stronger case for a move would include a complete scored encounter with the same roster and goals, comparable animation work, end-user inspection and measurements on target devices.
