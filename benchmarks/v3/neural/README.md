# Neural General v1 against Fair

In **Market District**, the prespecified primary test, Neural won **162 of 200** games. The score was **81.0%** with a paired 95% interval of **76–86%**. It won from both starting sides. It also won 171 of 200 on the unseen wooded Long Orchard. On Salt Plain the interval includes 50%. On both Four Bells layouts neither General issued an accepted change. These results depend on the game and opening. Keep Fair as the default.

**A single opening explains most of the District advantage.** Sending all four eligible reserves immediately and then leaving the plan alone won 157 of 200. Against Fair the additional advantage from later decisions is uncertain. In a separate [direct match](#can-neural-beat-the-opening-rule-directly), Neural beat the fixed opening rule 112–88. In a further [equal-opening comparison](#what-if-fair-takes-over-after-the-same-opening), active Fair beat Neural 113–87. Giving [only the challenger that opening](#what-if-an-opening-rule-helps-only-one-side) and letting Fair plan afterward won 164 of 200 against ordinary Fair. There is no clear advantage for the trained policy over that rule.

**Training sensitivity.** The selected checkpoint won 39 of 48 on fresh District games. Two more 40-update starts won 28 and 25 against the same opponent. Only the original run opened by releasing the reserves. See [the additional starts](replication.md#results-on-the-two-additional-starts) for the initial actors, per-map results and limitations.

## Main comparison

Each row uses 100 seeds and two starting sides per seed. Scores count draws as half. A sweep wins both seats, a split wins one and loses one, and a reverse sweep loses both. Pairs with a draw belong to none of these three counts. Seat A and B show wins, draws and losses from the perspective of Neural. Asterisks mark layouts excluded from both training and selection.

| Game | W–D–L | Score | 95% interval | Seat A | Seat B | Sweeps / splits / reverse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Market District | 162–0–38 | 81% | 76–86% | 86–0–14 | 76–0–24 | 63 / 36 / 1 |
| Four Bells | 100–0–100 | 50% | 50–50% | 53–0–47 | 47–0–53 | 0 / 100 / 0 |
| Four Bells, mirrored * | 100–0–100 | 50% | 50–50% | 51–0–49 | 49–0–51 | 0 / 100 / 0 |
| Salt Plain | 108–2–90 | 54.5% | 48.75–60.25% | 54–0–46 | 54–2–44 | 22 / 63 / 13 |
| Long Orchard, wooded * | 171–0–29 | 85.5% | 81–90% | 90–0–10 | 81–0–19 | 71 / 29 / 0 |

The two controllers see the same type of reports, public objectives and friendly status. Each uses its own legal plan selection. Neural also has extra allocation options. In every Market District and wooded Long Orchard game Neural opened by sending reserves. It kept the opening plan on the other three boards. All 200 wooded games ended with only one side remaining. Of the 200 Market District games, 172 reached the control target and 28 ended with one side remaining. The game engine supplies the official outcome.

## Did the plans reach the ground?

Each entry gives Neural / Fair totals in the same games. A review with an accepted change can send multiple orders. The final two columns track newly assigned secure and relieve jobs outside the objective on points games. An arrival needs the prescribed number inside for 20 consecutive ticks. Credit also requires the team's lead there for 20 consecutive ticks during that presence. Reassignment or routing ends that attempt. These are diagnostics, never the win criterion.

| Game | Reviews with a choice for Neural | Reviews with changes | Accepted orders | New jobs | Sustained arrivals | Sustained with lead |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Market District | 6,340 | 638 / 1,170 | 1,238 / 1,170 | 1,233 / 1,169 | 756 / 242 | 733 / 235 |
| Four Bells | 311 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Four Bells, mirrored | 316 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Salt Plain | 2,601 | 1,129 / 1,268 | 1,406 / 1,450 | 447 / 692 | 218 / 253 | 177 / 197 |
| Long Orchard, wooded | 2,148 | 1,422 / 1,230 | 1,717 / 1,274 | 368 / 977 | 303 / 348 | 289 / 111 |

## What did training change?

The [initial network](initial.json) had the same legal choices, metadata, clock and opponent. It chose the concentrated opening in every game. Each difference is the trained score minus the initial score, in percentage points, resampling both arms together by seed. Changed winners include transitions to and from a draw. The [raw control](initial/pairs.jsonl) uses the same seeds and seats as the main test. The accepted order sequence changed in all 200 games on each map.

| Game | Initial W–D–L | Initial score | Trained minus initial | 95% interval in points | Changed winners |
| --- | ---: | ---: | ---: | ---: | ---: |
| Market District | 97–0–103 | 48.5% | +32.5 | +24.5 to +40 | 97 |
| Four Bells | 104–0–96 | 52% | −2 | −8.5 to +4.5 | 92 |
| Four Bells, mirrored | 79–0–121 | 39.5% | +10.5 | +4.5 to +16.5 | 85 |
| Salt Plain | 21–0–179 | 10.5% | +44 | +37.75 to +50.25 | 109 |
| Long Orchard, wooded | 57–0–143 | 28.5% | +57 | +49.5 to +64 | 124 |

## How much did later decisions contribute?

The [release-only control](opening/pairs.jsonl) used the same reserve proposal through the usual assignment checks, then kept the current orders at every later review. It won 84 games on side A and 73 on B. Its 78.5% score has a paired 95% interval of 73.5–83.5%. It issued exactly 800 orders. Of those, 663 reached the sustained presence threshold and 639 did so with their side in the lead.

The trained General changed its order sequence relative to release-only in 159 of 200 games. Of these games 19 had a different winner. The trained policy turned 12 losses into wins and 7 wins into losses. Its net gain was **2.5 percentage points** with a paired 95% interval of **−2 to +7 points**. The data support the opening's usefulness. They leave room for a small benefit or cost from later choices.

The [wooded follow-up](replication.md#wooded-opening-and-memory-checks) found similar results against Fair. Releasing one reserve and keeping the plan won 170 of 200. The trained policy won 171. The difference was +0.5 points with a paired interval from −4 to +5. Resetting memory changed two order sequences and no winners on that game.

Two examples show the limits of that opening. On side A of seed 20000000, Neural dispatched four reserves at tick 20 and issued its next accepted order at tick 2120 with an 85–45 lead. It won 480–59. On the same side of seed 20000088 it sent the same four groups, issued its next order at 2220 while trailing 54–55 and lost 408–480. These are selected illustrations.

## Can Neural beat the opening rule directly?

In [400 fresh games](direct/pairs.jsonl), the two players used the same reserve opening for each side. After that opening only Neural could change its assignments. They faced each other directly on the [two selected maps](replication.md#can-neural-beat-the-opening-rule-directly). Each row uses 100 new seeds, starting at 22000000, and both seats. The intervals resample whole seed pairs.

| Game | Neural W–D–L | Score | 95% interval | Seat A | Seat B | Sweeps / splits / reverse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Market District | 112–0–88 | 56% | 52.5–59.5% | 50–0–50 | 62–0–38 | 13 / 86 / 1 |
| Long Orchard, wooded | 102–1–97 | 51.25% | 46–56.25% | 56–0–44 | 46–1–53 | 15 / 72 / 12 |

On Market District, Neural issued 439 additional orders across 151 games. The 12 more sweeps than reverse sweeps account for its advantage. On wooded Long Orchard, it issued 1,277 additional orders across all 200 games and the score interval includes parity. One pair there includes a draw. These exploratory results show a benefit from later decisions against the fixed opening on District. Against Fair the additional benefit remains uncertain.

The [opening check](../../../tools/neural/direct.ts) replayed the first 20 ticks of all 200 seed pairs in both controller arrangements and with two ordinary Neural players. The assignments, goals and simulation state outside the controller records matched in every case. The simple player's complete order digest contained only the opening. This isolates later decisions while preserving movement, combat and scoring. Keep the ordinary listing fixed when reproducing these results. [The separate roster study](https://github.com/edvaisman/BattleLab/pull/110) found that reversing the team blocks can change the outcome on a development seed.

## What if Fair takes over after the same opening?

**Fair won 113–87 on District once both sides started with the reserve release.** On wooded Long Orchard the interval includes 50%. These [400 games](continuation/pairs.jsonl) use [100 fresh pairs per map](replication.md#after-the-same-opening-how-does-neural-compare-with-active-fair) starting at 23000000. Reported outcomes are from Neural’s perspective.

| Game | Neural W–D–L | Score | 95% interval | Seat A | Seat B | Sweeps / splits / reverse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Market District | 87–0–113 | 43.5% | 39.5–47.5% | 42–0–58 | 45–0–55 | 3 / 81 / 16 |
| Long Orchard, wooded | 94–1–105 | 47.25% | 42.25–52.25% | 50–0–50 | 44–1–55 | 10 / 73 / 16 |

Both sides used the ordinary deployed actor through tick 20. Every starting digest matched an independent self-match including positions, orders and recurrent states. After that review one side switched to Fair without clearing the field or shared decision history. The next review was at tick 120. Both players continued with their own proposals using reports only. This was an offline experiment. An ordinary replay cannot encode the switch.

| Game | Opening orders each | Total orders Neural / Fair | Later orders Neural / Fair | Games with later orders Neural / Fair |
| --- | ---: | ---: | ---: | ---: |
| Market District | 800 | 1,264 / 1,498 | 464 / 698 | 151 / 152 |
| Long Orchard, wooded | 200 | 1,423 / 1,477 | 1,223 / 1,277 | 199 / 200 |

The District advantage in the original comparison depends on who can send reserves at the start. The later decisions beat a player that stopped issuing orders but lost to active Fair on these fresh pairs. The tests have different opponents and world seeds. They compare whole controllers and cannot attribute the difference to ranking, proposal generation or a particular order. The model and game rules were held fixed throughout.

[Four example pairs](continuation/README.md) trace the first command difference through movement and public scores. On Market District 23000006, the first differing order occurred at tick 4320. Positions or velocities already differed on that tick. Scores first differed at 5028. Fair won both games. On 23000029, Neural won both.

## What if an opening rule helps only one side?

On the same worlds as the original benchmark, a deterministic rule that releases reserves once and then lets Fair plan scored **82% on Market District**. Neural scored 81%. The difference is small and the paired interval includes zero. The comparison does not show a benefit from neural ranking over this simple alternative. It also cannot establish exact equivalence.

The [new arm](assisted/pairs.jsonl) uses an unmodified Fair opponent from the start. At tick 20 only the candidate takes the reserve plan by its ID. That choice uses no learned scores. Starting at tick 120 the real Fair planner chooses for both sides. This differs from the previous comparison, in which both teams released reserves before playing each other. This [exploratory test](replication.md#how-much-does-a-fixed-release-followed-by-fair-achieve-against-ordinary-fair) deliberately reuses the original 100 seed pairs per layout for matched differences.

| Game | Release then Fair W–D–L | Score (95% interval) | Seat A | Seat B | Neural minus this rule in percentage points (95% interval) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Market District | 164–0–36 | 82% (77–87%) | 88–0–12 | 76–0–24 | −1 (−4.5 to +2.5) |
| Long Orchard, wooded | 173–1–26 | 86.75% (82.5–91%) | 91–0–9 | 82–1–17 | −1.25 (−5 to +2.5) |

On District the rule sent 800 opening orders and 676 later orders. The trained player’s order sequence differed from the rule’s in 128 games. In six of those games Neural won where the rule lost. In eight the rule won where Neural lost. On wooded Long Orchard, the rule sent 200 opening orders and 1,445 later orders. Neural changed the order sequence in all 200 games, with 20 different outcomes including one draw for the rule.

The [opening check](../../../tools/neural/direct.ts) pairs the rule with an independent run of ordinary Neural against Fair. It verifies the unchanged opponent’s entire first decision, the candidate’s assignments and goals, and the rest of the field. Only the acting side’s private policy state, scores, alternative and score explanation may differ. Both the rule and the controller switch are offline diagnostics. Neither was added to the game.

## Did carrying memory forward help?

The [reset-memory control](memory/pairs.jsonl) fed a zero vector into the trained GRU at each decision. The deployed controller used its actual previous memory. All 400 initial choices and final winners agreed. The paired score difference was zero on both boards. The changed orders show that the recurrence affected play. These games provide no evidence of a win-rate benefit from memory.

| Game | Reset W–D–L | Accepted orders with reset | Games with different orders | Different final points | Different end tick |
| --- | ---: | ---: | ---: | ---: | ---: |
| Market District | 162–0–38 | 1,228 | 13 | 7 | 10 |
| Salt Plain | 108–2–90 | 1,409 | 5 | 4 | 5 |

One change of winner occurred on a **separate development seed** in [#107](https://github.com/edvaisman/BattleLab/pull/107). On Salt Plain 15201003 B, a single reset at tick 820 replaced an accepted change for Squad 3 with a response to Squad 4 that issued no order. It turned a loss into a win. Delaying the reset to 920 restored the loss. This example shows how memory can influence an outcome. It is outside the held-out estimates above.

On side A of Market District seed 20000024, the deployed General won 480–414 at tick 6232. Resetting memory led to a 480–417 win at tick 6615. The [continuation test](https://github.com/edvaisman/BattleLab/pull/101) checks a different question, whether replay and recovery preserve the state needed to reproduce each decision.

## What if the deterministic opponent sees the whole board?

For this [secondary check](replication.md) the frozen Neural General still receives reports. Only its opponent changes from Fair to the existing Full board General. We repeated the same 100 seed pairs on each game. The difference column subtracts Neural's score against Full board from its score against Fair. The last two columns compare each seed and seat directly.

| Map | Neural W–D–L vs Full board | Score | 95% interval | Fair minus Full board in percentage points (95% interval) | Different Neural orders | Different winners |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Market District | 149–0–51 | 74.5% | 69–80% | +6.5 (+3 to +10.5) | 97 | 17 |
| Four Bells | 100–0–100 | 50% | 50–50% | 0 (0 to 0) | 0 | 0 |
| Four Bells, mirrored | 100–0–100 | 50% | 50–50% | 0 (0 to 0) | 0 | 0 |
| Salt Plain | 108–2–90 | 54.5% | 48.75–60.25% | 0 (0 to 0) | 0 | 0 |
| Long Orchard, wooded | 176–0–24 | 88% | 83.5–92% | −2.5 (−8 to +3) | 200 | 27 |

Giving the opponent additional information reduced Neural's District score. It still won 78 games on A and 71 on B there. Results on wooded Long Orchard do not show a clear difference. [Raw games](full/pairs.jsonl) and [summary](full/summary.json) are separate from the equal-information comparison.

## How much transferred to other games?

The [additional comparisons](transfer/pairs.jsonl) did not show an advantage. In Reed Crossing side B won all 24 games. In Forty at the Banner side A won all 24. Swapping seats exposes that dependence. A 50% score on those boards says little about how good the General is. Seals of the Valley and Bellstone Watch both included one pair where Neural lost from both seats. Bellstone appeared during training. Other layouts here use fresh seeds and scenarios outside the five main comparisons.

| Game | People | W–D–L | Score | 95% interval | Seat A | Seat B | Sweeps / splits / reverse | Accepted Neural / Fair |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Reed Crossing | 384 | 12–0–12 | 50% | 50–50% | 0–0–12 | 12–0–0 | 0 / 12 / 0 | 101 / 97 |
| Seals of the Valley | 368 | 11–0–13 | 45.83% | 37.5–50% | 11–0–1 | 0–0–12 | 0 / 11 / 1 | 117 / 120 |
| Forty at the Banner | 290 | 12–0–12 | 50% | 50–50% | 12–0–0 | 0–0–12 | 0 / 12 / 0 | 79 / 68 |
| Bellstone Watch | 290 | 11–0–13 | 45.83% | 37.5–50% | 8–0–4 | 3–0–9 | 0 / 11 / 1 | 143 / 141 |

## What happened at 4,000–10,000 people?

In the [24 large games](large/pairs.jsonl) the result followed the starting side in all 12 pairs. Neural kept its opening orders at tick 20 in every game. Both controllers issued changes later. The same layout and seed gave the same winning seat when the controllers swapped. With only four pairs per layout, this checks that the deployed policy finishes large games and exposes seat dependence. It gives little information about relative strength.

| Game | People | Neural W–D–L | Winning side | End condition | Neural choices / reviews | Accepted Neural / Fair |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| Crossroads | 4,000 | 4–0–4 | A | Control target | 174 / 237 | 116 / 119 |
| The Ridge | 5,000 | 4–0–4 | A | Capture | 66 / 174 | 43 / 47 |
| Hilltop Fortress | 10,000 | 4–0–4 | B | Denied | 596 / 1,152 | 102 / 115 |

## Does roster order matter?

In the separate [development study #102](https://github.com/edvaisman/BattleLab/tree/feat/neon-neural-visibility/tools/neon-visibility), both experimental sight queries eliminated all measured differences between team listings on two small boards. On Valley Seals, listing order had changed ten winners in 48 comparisons across three controller pairings. The experimental queries also changed eight winners with the original listing fixed. This is a potential engine change requiring separate validation. The benchmark here keeps the original engine and original roster in every game.

A [separate District experiment](https://github.com/edvaisman/BattleLab/pull/113) traced a team-listing reversal on 15500001 to the handling of two nearly coincident people at tick 673. The isolated correction preserved the original end digest and accepted orders for six A-first games and removed the disagreement under reversal. Reordering within either team is outside that test. Neither correction is part of the deployed engine.

## Did Fair reproduce itself?

The [Fair vs Fair control](same/pairs.jsonl) repeated 12 worlds on each main layout. The two runs in every pair agreed on the exact end-state digest, accepted orders, game tick, score and result. I also [replayed all 60 worlds in the original #91 checkout](same/README.md). All 60 digests, outcomes, scores and end ticks matched both runs. Counting each seat as the candidate gave 12 wins and 12 losses on each layout by construction. On both Four Bells layouts, substituting the trained General in those same games also preserved both order sequences, end ticks, points and winners.

## Design and evidence

- [Protocol](protocol.md) was committed at `44b9e64` before training. Each pair uses one layout, fixed roster order and world seed, with controllers exchanged in a fresh world. Final seeds start at 20,000,000. The [per-seed results](fair/pairs.jsonl) and [summary](fair/summary.json) include both seats. Each interval resamples whole seed pairs 10,000 times with a fixed RNG. It describes variation across those seeds on that game. The degenerate Four Bells interval follows from every pair splitting evenly.
- [Training](training.json) used 100 updates of 48 complete self-play games on eight layouts. The selected actor learned from the first 1,920 games and 45,437 sampled choices. The [development rule](selection.md) favored Market District. In the [second development round](development.json) update 40 won 83 of 96 games and update 60 won 47 of 96. The chosen actor was frozen in `58c0dff` before the held-out comparisons.
- [Inference profile](profile.json) on the shared Linux CPU with Node 24.22.3 measured 26.4 µs median and 198.0 µs p95 for the Market District forward pass over 20 groups and five plans. These 2,000 calls exclude feature extraction, the rest of the simulation and rendering. There is no phone performance claim. The actor contains 5,251 parameters in 49,470 bytes of JSON or 18,830 bytes gzipped.
- [Separate roster experiment](https://github.com/edvaisman/BattleLab/pull/100) on development seeds found that reversing the order of the team blocks changed 5 of 24 Neural against Fair winners on Valley Seals. It also changed 2 of 12 Fair against Fair winners there. Interpret results only for the listed setups. All comparisons concern the fictional game.
- [Reproduction guide](../../../tools/neural/README.md) covers the inputs, offline training, inference and benchmark commands. [Model](../../../packages/simulation-core/src/v3/neural/weights.json) SHA-256 is `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.
