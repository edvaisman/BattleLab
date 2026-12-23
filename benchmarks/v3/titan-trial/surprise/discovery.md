# Why the fifth choice disappeared

[Try the right wing on the Ridge](https://battlelab-v3-playtest.edvaisman.chatgpt.site/challenge.html#flank) · [Neon's 20 discovery records](reported.json) · [Fresh field test plan](plan.md)

Gemini Neon's Team 5 found a move the neural General ranked fifth out of nine. At 46 seconds in Wooded Valley, Press right changed a loss by 85.40 seconds of control into a win by 25.85. We recovered **all 20 submitted endings**, including their chosen moves, menu descriptions, state digests and the oracle search times.

The harness had injected the learned networks into a scripted seat. That seat gets a different set of legal choices and follows a different path to 46 seconds. On a regular neural seat using the same weights and real profile rules, the Valley menu has six options, Press right ranks third and the usual plan already wins. Switching still saves 18 lives in that battle while reducing our control lead by 3.05 seconds. We therefore keep two separate series and intervene by **intent and command** instead of copying menu indices.

## All six starts

Numbers are signed control leads in seconds, from the controlled army's viewpoint at its own official ending. Each pair compares the untouched plan to Press right at 0:46. Rows are deliberately selected examples. The seed is 51,300,000 plus the index.

| Index | Field, seat, opponent | Submitted setup | Regular neural seat | Regular rank |
|---:|---|---:|---:|---:|
| 0 | Ridge A, Balanced | +7.65 → +10.05 | +7.40 → −93.05 | 3 of 5 |
| 1 | Ridge B, Daring | +120 → −83.45 | −89.95 → +5.05 | 2 of 3 |
| 2 | Valley A, Disciplined | −85.40 → +25.85 | +33.25 → +30.20 | 3 of 6 |
| 3 | Valley B, neural | +103.05 → +100.35 | +120 → +109 | 2 of 3 |
| 4 | Steppe A, Daring | +23.90 → +54.35 | −90.10 → +39.15 | 3 of 6 |
| 5 | Steppe B, Balanced | +36 → +2.65 | −120 → −85.35 | 3 of 5 |

On [Ridge B](current-1.json) a sighting of 44 people at 0:43.85 arrived at 0:45. At 0:46 the ordinary right commander issued a brace to the Right Spears. With the General's alternative it sent the Reserve Wardens on a linked sweep. Both armies saw the same information at this decision, the same formations remained under each commander and the opposing orders were identical. Positions first differed at 0:46.25, control at 0:51 and casualties at 0:52.50. The opponent's first different assignments arrived at 1:21, shifting from covering on its left to screening on its right. The ordinary run lost 30.05 to 120. The sweep won **92.95 to 87.90 at the time limit** with 14 more friendly casualties. Both sides still had people on the field.

On [Ridge A](current-0.json), Press right prompted a drive. It cost 84 extra casualties and a win. On [Steppe A](current-4.json), the sweep gained a win and saved 64 lives. A move can help one army and hurt another with exactly the same rules. For a fair estimate use the separate 64-start test. These discovery cases do not enter it.

## What was held fixed

* Each of six regular-seat games has a duplicate with the usual choice explicitly forced. All six trials match exactly. One extra test changes the central command on Ridge A, for 19 regular-seat endings. For an intervention the state up to the review, legal menu, ordinary choice, recurrent update and opposing work must agree.
* The oracle is a reproduction of an offline experiment. It evaluates three choices from an actual saved world for approximately ten seconds at each of the first three eligible reviews. It has access to hidden state and is excluded from all regular-seat games. One prescribed change at 46 seconds and this multi-review search answer different questions.
* Sightings are stored in army order for both seats. The first draft of the measuring code had mixed up the observer and the opponent. We replayed the discovery set with the corrected observer. The only changed fields were the sight records and first difference in the opponent's sight record. These records are separate from the actual orders. We follow opponent reviews for 40 seconds after the substitution and sample motion, control and deaths every five ticks until the shorter battle ends. An empty reply field therefore means no observed difference in assignments during those 40 seconds.

Run `python3 -B tools/titan-trial/surprise/discovery.py` for receipt checks and `python3 -B tools/titan-trial/surprise/test_score.py` for mutation tests. With locked dependencies, `node --import tsx tools/titan-trial/surprise/replay.ts` reruns the 39 complete games and compares the recordings byte for byte. Use `--field=1` to replay just the Daring example. No checkpoint or browser policy is replaced.
