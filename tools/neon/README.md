# Neon teams in the game

The separate [live self-play study](../v4-s3-t10/README.md) reproduces Neon's 45,830-parameter experiment and checks how the trainer handles exploration. Its weights are experimental.

See also [The Last Crossing](../../benchmarks/v3/neon/crossing.md) for the convoy orders, coverage boundary and alternate replays.

[The Long Orchard](../../benchmarks/v3/neon/orchard.md) lets you compare the first extended self-play round to the original trained team. A single order can reverse a loss. The same order can cost you a win on another start.

The opt-in teams use the same command hierarchy, field rules (profiles-v8), equipment, legal menus and delayed reports as the trained pair. Pick either army in the launcher, or open **Field command → New battle** to set your own command team and rival. A new link records both selections. Old links omit the team and keep the original trained pair.

| Display | Saved ID | Training | Parameters | Memory per role |
|---|---|---|---:|---:|
| Neon 45K | neon-45-v1 | Imitated one 233,525-parameter teacher | 44,595 | 48 |
| Neon 45K II | neon-45-v2 | Expanded dataset, three teachers | 44,595 | 48 |
| Neon 113K | neon-113-v2 | Expanded dataset, three teachers | 112,723 | 80 |
| Neon self-play | neon-selfplay-v1 | Imitation followed by live games | 45,830 | 40 General, 24 commander |

The original trained pair and the self-play pair each use separate networks. The three imitation students each have one set of weights and an input indicating who is deciding. The General and each commander keep separate, side-specific memory. These are models trained by imitation. A win does not by itself demonstrate long planning, self-play improvement or novel tactics.

Neon's R2-T6, R3-T3, R3-T5, R4-T1, R4-T3 and R5-T1 are the sources. See [delivery hashes](../../benchmarks/v3/neon/sources.json). The browser bundles for the first and third models match the delivered R5-T1 and R4-T3 JSON byte for byte. The second was rebuilt the same way. All files record the input checkpoint SHA-256. The models under this tools directory are offline comparison arms.

Read [one order, two endings](../../benchmarks/v3/neon/decisions.md) for the player decisions and 48 comparisons on fresh starts. [Handing command back](../../benchmarks/v3/neon/school.md) compares the original, scripted and Commander School officers in 112 pairs with real player orders.

## Changing who gives the orders

The live launcher and command desk also offer **Original HQ · 113K field** (`mix-pair-113-v1`) and **113K HQ · original field** (`mix-113-pair-v1`). The first pairs a 40-value recurrent General state with an independent 80-value state for each commander. The second uses 80 and 24 respectively. These are assignments of the existing frozen networks. No retraining or extra actions are involved. Every legal review is still computed locally. Recovery verifies the assignment, both model identifiers and the correct state width per officer.

We replayed four games from the earlier controlled swap using these player settings and verified the same orders and outcomes. On eight new Supply Lines starts (68640000–68640007, both sides against Balanced), the first assignment won 15 of 16 and the second won one. Two seats on the same start are related. The map, opponent and sample are limited. The original trained pair stays available unchanged.

Reproduce the [36 full games](../../benchmarks/v3/neon/staff-runs.jsonl.gz) with `node --import tsx tools/neon/responsibility.ts --teams`. Audit the archived rows with `python3 -B tools/neon/qualify.py staff`. For commander-level experiments, see [one decision, two endings](../../benchmarks/v3/neon/decisions.md).

## Reproduce

Use the repository root, frozen pnpm dependencies and NumPy. Integration checks ran with Node 24.22.3. Neon used Node 22.14.0. The simulation changes in this PR preserve previous rules. Reference games use the historical injected council labels from commit 42adf20 to make final digests comparable.

```sh
python3 tools/neon/pack.py path/to/distilled_from_233k_46k_int8.npz /tmp/first.json
cmp /tmp/first.json packages/simulation-core/src/v3/chain/models/small.json
OPENBLAS_NUM_THREADS=1 python3 tools/neon/parity.py
pnpm exec vitest run tests/neon-models.test.ts
VITE_COMMAND_DESK=1 VITE_BATTLELAB_TRIAL=field pnpm v3:build
node tools/neon/smoke.mjs
node --import tsx tools/neon/league.ts reference > /tmp/reference.jsonl
node --import tsx tools/neon/report.ts reference /tmp/reference.jsonl
node --import tsx tools/neon/league.ts fresh > /tmp/fresh.jsonl
node --import tsx tools/neon/report.ts fresh /tmp/fresh.jsonl
```

To split work, append a zero-based start index and stride to the league command, and give every resulting file to the report command. The optional final argument is an exclusive end index. The report rejects partial runs, missing or duplicate seats, modified references, and inconsistent identical-policy controls. To check the stored evidence directly, pass the matching `benchmarks/v3/neon/*-runs.jsonl.gz` file. Wall time and latency depend on load and are excluded from the frozen game logs.

The live inference path uses the original R4 arithmetic, including a full-precision recurrent state. The optimized standalone wrappers store a rounded float32 copy. A wrong-size prior fails instead of restarting. The shipped paths consume only the rows produced by the legal menu builder. No training or teacher outputs enter a live game. Neon's 16 masked R5-T1 Python steps were checked separately after filtering out padding and illegal rows. The largest absolute logit error was 0.00000110, the largest memory error was 0.00000027, and all choices agreed. The committed NumPy checks also vary roster and menu length across 24 recurrent steps.

## What the comparisons establish

All [160 reference games](../../benchmarks/v3/neon/reference-results.json) matched the independently replayed scores, decisions counted at both levels, survivors on the field, winners, ending ticks and final digests. The 64 games from R4 use **four** distinct starts, once on each mixed field. Neon 45K won 11 of its 16 games there, matching its earlier 11 of 16 on the same four maps with different seeds. The R3 schedule also contains 32 asymmetric banner games. Keep those separate.

The fresh schedule fixes eight starts per map (67,000,000 through 67,000,031), four candidates, three opponents and both seats before comparing results. It uses the normal simulation without an injected council. The old command-rules opponent uses its own earlier menu. Balanced adds a scripted control with the students' neutral menu. The released trained pair is the neural control. Two self-play rows on one start represent the same game from opposite seats. Count paired starts and inspect the map and seat splits before drawing conclusions.

[768 new games](../../benchmarks/v3/neon/fresh-runs.jsonl.gz) · [Results by opponent, map and seat](../../benchmarks/v3/neon/fresh-results.json)

| Team | W–D–L | Mean point margin | Ridge wins | Crossing | Valley | Steppe | Wins by side |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original trained pair | 106–0–86 | +3.79 | 26 | 23 | 31 | 26 | 45 / 61 |
| Neon 45K | 105–0–87 | −0.31 | 21 | 23 | 26 | 35 | 45 / 60 |
| Neon 45K II | 106–0–86 | +1.83 | 20 | 23 | 30 | 33 | 41 / 65 |
| Neon 113K | 108–1–83 | +1.16 | 28 | 24 | 29 | 27 | 43 / 65 |

Each map contributes 48 games per team. Against the same rivals from the same positions, 113K earned a better result than the original in 25 games and a worse one in 23. Across entire starts it was ahead on 12, behind on eight and level on 12. Its small lead in wins, smaller mean margin and the advantage of the second seat across all four teams give us little reason to change the default.

[Training data comparison](../../benchmarks/v3/neon/filtered-runs.jsonl.gz) · `python3 -B tools/neon/qualify.py filtered`

After 24 exact reproductions, the three equal-size students faced the scripted command team over 64 new games each. The full dataset produced 38 wins, omitting the asymmetric banner games produced 33, and weighting victories after that omission produced 21. Reweighting lost ground to the original 45K team on 14 of 32 starts and gained on five. This is evidence about these particular training runs. It does not isolate the effect of sampling across training seeds.

## Matched battlefields

The four matched variants adapt Neon's R4-T2 and R5-T4. A half-turn exchanges the deployment, sampled heights, river crossings, vegetation and cover. The three-sector order splits use the actual center line and rotate the lateral offsets with the formation. Each saved scenario includes the deployment and `terrain.layout = "rotation-v1"`. Original fields keep their original terrain and order assignments. No process flag changes replay geometry.

Run `node --import tsx tools/neon/paired.ts` for 32 original and 32 matched Balanced mirrors plus 64 matched Neon 45K versus the trained pair, with the same seeds and sides as the fresh schedule. This changes the starting formation assignment and terrain together. Equal ground does not imply equal outcomes. Neither unit iteration order nor the random stream was paired across sides.

[128 matched games](../../benchmarks/v3/neon/paired-runs.jsonl.gz) · `python3 -B tools/neon/qualify.py paired`

Changing the layout matters. Against the original pair, Neon 45K went from 35 wins in 64 games to 17 in 64 on the paired layouts. It lost ground on 18 of 32 starts, improved on three and tied on 11. Both seats lost wins. In Balanced mirrors the first seat went from 14 wins in 32 to 19 in 32. These data caution against carrying a result between map versions.

## Supply Lines and the command challenge

The five-post mission adapts Neon R2-T8 and R3-T2 to the actual engine. It counts each person in a circle instead of assigning an entire group by its center. The side needs at least 20% of the smaller remaining army divided by five, rounded up, and strictly more than 110% of the other side inside. Hold your home depot plus any forward post for a 50% bonus. One second is 20 ticks. Fractional earnings carry across ticks and changed ownership. At 60 s the flanks pay most, at 120 s the center again. First to 460 points or the higher whole score at 180 s wins. Equal visible points at time are a draw. The bonus represents a connection, with no traveling cargo.

Open `?mission=v4_supply_lines&seed=67110000&field=profiles-v8&generals=daring-v1.disciplined-v1&view=map` for the live game or `supply.html#2420-1` for a recorded choice. Play either army or watch both. A player can send formations to each post, cancel, or delegate. The live map is an observer view of positions. Taking command hides opposing orders and destinations. AI receives its usual restricted reports, public claims and schedule. Only the human player may inspect both sides by switching views.

The replay has two reviews for both sides. At 2:01 Disciplined, trailing 304 to 327, receives the opportunity to change the western advance after a report of losses. A protective order changes the mounted screen and braces the reserve spears. In the alternate run the General leaves the previous orders in force. The spears advance before bracing later. By tick 2703, 130 rather than 119 spears are inside West, contested control breaks the red link and the blue army eventually wins 460 to 412. The original red army won 460 to 439 with fewer people on the field. This compares one General choice, including the subsequent reactions of both armies. It does not isolate a single formation or prove a general rule about bracing.

```sh
node --import tsx tools/neon/supply.ts capture > /tmp/choices.jsonl
node --import tsx tools/neon/supply.ts models > /tmp/supply-models.jsonl
node --import tsx tools/neon/responsibility.ts > /tmp/levels.jsonl
node tools/neon/smoke.mjs --supply-only
node tools/neon/smoke.mjs --brief-only
```

Capture regenerates the lightweight [positions](../../benchmarks/v3/neon/supply-frames.json) used by the challenge and emits the [complete decision and outcome evidence](../../benchmarks/v3/neon/supply-decisions.json) as JSON lines. Each intervention resumes the same saved state, checks a second unmodified continuation and changes one legal General choice. Recorded positions use a tenth of a meter. Control and scoring use the engine's full precision. The [initial model comparison](../../benchmarks/v3/neon/supply-models.json) covers four other seeds with each side against Balanced. The larger comparison swaps only the General, only the commanders or both over 16 starts.

## Rebuilding the learning experiment

The R5-T2 observations, teacher choices and split membership can be rebuilt from source. The two open fields had their height noise disabled in that experiment. The wooded field used its original road and tree layout. The reconstruction uses the normal terrain config for each. The R5 synthetic lock perturbation is restricted to the historical reproduction. The mixed transfer panel sends real hold and release orders.

The [replay audit](../../benchmarks/v3/neon/teacher-replay.json) compares 26 columns, including the historical rewards, from all 360 games against Neon's archive. Credit timing changed 8,478 of 15,292 raw rewards, comparing full precision with a tolerance of 1e-10. No sequence changed total reward at that tolerance. The packed comparison counts differences after dropping 25 duplicate sequences and rounding the two columns separately. Values near a rounding boundary can differ even when the unrounded amounts agree within tolerance. Use the raw count for attribution. Only the exact decision-interval rewards enter the reconstructed file. Neither reward nor eventual outcome is an input to the imitation learner.

The teacher panel has 10,816 development decisions, 2,295 validation decisions and 2,156 held-out decisions. Each General and each commander has a separate stream. Quiet periods do not reset memory. Select the checkpoint with the lowest validation negative log likelihood. Keep every choice, including the last one on a crowded board. [Learning curves and hashes](../../benchmarks/v3/neon/learning.json) cover the five independently trained models. These runs used the original teacher file. The rebuilt file gives identical imitation inputs and labels.

| Policy | Parameters | Held-out agreement | With memory reset | After 8-bit packing |
|---|---:|---:|---:|---:|
| Shared 48 | 44,595 | 67.86% | 58.49% | 67.81% |
| Shared 118 | 233,525 | 72.63% | 61.60% | 72.59% |
| Shared 360 | 2,019,243 | 73.42% | 60.90% | 73.42% |
| General only 118 | 233,525 | 65.68% | 55.17% | 65.68% |
| Commander only 118 | 233,525 | 77.40% | 66.95% | 77.40% |

Only 1,218 General decisions and 938 commander decisions contribute to the respective specialist rows. All five used AdamW, a 2-epoch warm-up, cosine decay, and seed 23057. Training ran with NumPy 2.3.5, one BLAS thread, 16 epochs and batch size 32. The three small maps have at most four groups in an observation and nine legal choices. No shared teacher result establishes that a General can handle multiple weighted depots. The old 32/40/56 observations contain the clock and local claims but omit the supply bonus, post weights and next phase. The scripted staff can read all three from public rules.

```sh
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
work=$(mktemp -d)
python3 -B -m unittest discover -s tools/neon
node --import tsx tools/neon/collect.ts reference > "$work/reference.jsonl"
python3 -B tools/neon/pack_traces.py --out "$work/reference.npz" "$work/reference.jsonl"
for spec in 48_both 118_both 360_both 118_general 118_commander
do
  width=${spec%_*}
  python3 -B tools/neon/train.py --data "$work/reference.npz" --out-dir "$work" \
    --name "clean$spec" --role "${spec#*_}" --H "$width" --A "$((width*2))" \
    --epochs 16 --batch-size 32 --lr .0008 --patience 5 --seed 23057 --mem-controls --eval-sealed
done
python3 -B tools/neon/learning.py "$work" --data "$work/reference.npz"
node --import tsx tools/neon/scale.ts "$work" > "$work/capacity.jsonl"
node --import tsx tools/neon/collect.ts transfer > "$work/transfer.jsonl"
python3 -B tools/neon/pack_traces.py --out "$work/transfer.npz" "$work/transfer.jsonl"
python3 -B tools/neon/learning.py "$work" --data "$work/reference.npz" --transfer "$work/transfer.npz"
```

For a byte comparison of the original 26 columns, add `--compare path/to/clean_seq_dataset_v3.npz` to the first pack command. The simulator pins each exported bundle, including its scales, shape and provenance. A numerical library or hardware change may train different parameters. Treat a failed fingerprint check as a different experiment.

[Results from the larger models](../../benchmarks/v3/neon/learning-updates.md) include independent trials with the two-million-parameter teacher and the role and memory controls. [Sending help](../../benchmarks/v3/neon/relief.md) compares transfers, handback and the physical arrival of support.

## Larger out-of-sample battles

Neon's V4-T6 separates single and timed objectives. The local capacity trial uses each real engine outcome. There are six teams, two seats, eight maps and two starts per map, giving 192 games vs Balanced. Save the supply scores separately because the target is 460 there and 120 on the other seven fields. The R5-T3 filtered students, R5-T6 generation 3 and R5-T7 compressed students are offline challengers. Their reference games precede independent comparisons on the fresh four-board schedule. Every reference checks the original decisions counted, termination, score and final digest.

```sh
node --import tsx tools/neon/trust.ts
node --import tsx tools/neon/filtered.ts > "$work/filtered.jsonl"
node --import tsx tools/neon/filtered.ts 0 1 clean > "$work/clean.jsonl"
node --import tsx tools/neon/league.ts finetune > "$work/finetune.jsonl"
node --import tsx tools/neon/league.ts continuation > "$work/continuation.jsonl"
node --import tsx tools/neon/opening.ts > "$work/openings.jsonl"
```

The nine R2-T7 trust cases exercise lock, handback and disruption handling. Some perturbations set a condition directly to test a boundary. The outcomes of these short test cases say nothing about how often that condition occurs naturally. The trust audit also runs a negative control by removing an expected lock.

## Separate the General from the commanders

Run `node --import tsx tools/neon/responsibility.ts` and `python3 -B tools/neon/qualify.py levels` to generate new rows and independently summarize the [archived results](../../benchmarks/v3/neon/levels-runs.jsonl.gz). The Supply Lines schedule has 16 starts, both sides, four assignments against Balanced. The same starters are reused, so total games are not independent samples.

| General | Commanders | Wins out of 32 |
|---|---|---:|
| Original neural pair's General | Original | 28 |
| Original neural pair's General | Neon 113K | 31 |
| Neon 113K | Original | 2 |
| Neon 113K | Neon 113K | 3 |

The army-level policy is a priority for this map. Treat the three extra wins for the mixed team as a hypothesis. Neither neural input explicitly represents all time-varying post values or the connected supply bonus. This comparison cannot establish whether adding those inputs will help. The 48 fine-tuning reference games can be checked with `python3 -B tools/neon/qualify.py finetune`.

### A single replacement at the first review

[Opening experiment](../../benchmarks/v3/neon/openings-runs.jsonl.gz). Run `python3 -B tools/neon/qualify.py openings` to check the paired jobs and summarize them. There are 64 pairs, 128 full games on the same 16 starts as the level swap. Each team's first General choice is replaced with the other team's pick from the same legal list. Its own first recurrent state is retained. Subsequent commander and General decisions remain free. The harness checks the pre-decision state, opposing pick, memory and all final outcomes of the 64 unmodified games against the level swap.

| Team vs Balanced | Own opening | Other opening | Change in mean score margin | Seconds leading center, own → other |
|---|---:|---:|---:|---:|
| Neon 113K | 3/32 | 31/32 | +192.34 | 1.41 → 58.36 |
| Original neural pair | 28/32 | 0/32 | −190.38 | 55.65 → 1.44 |

On 67110001, side 0, Neon normally deploys two reserves to the center and east sectors. The alternative sends them together toward the far depot. Formation 5 moves differently first, at tick 25. The opponent holds the east flag at tick 532 in the baseline. In the alternative it is still unclaimed. The baseline loses 409–460. The alternative wins 460–308. Neither reserve actually occupies the far depot during that victory. One enters the center at 71.5 seconds, the other at 87.2. An order's named goal is a poor proxy for its effect. Changing that one menu choice also changes assignments and commander responses, so these outcomes do not isolate the route or prove that targeting the far depot is generally useful.

### Generalization and credit

The [60-game transfer set](../../benchmarks/v3/neon/transfer-replay.json) contains 9,842 actual choices from 516 separate command streams on five different boards. All 20 manual holds and releases were accepted. Moving the pre-review reward to the preceding decision changes 8,295 raw credits and 8,294 at stored precision. The total of each stream is unchanged to numerical precision. These models learned by imitation. Reevaluating their decisions cannot establish how they would learn from corrected rewards.

| Model | General agreement | With General memory reset | Commander agreement | With commander memory reset |
|---|---:|---:|---:|---:|
| 44,595 shared | 33.32% | 44.82% | 60.37% | 57.73% |
| 233,525 shared | 20.00% | 45.88% | 60.11% | 56.68% |
| 2,019,243 shared | 20.57% | 42.78% | 62.68% | 56.34% |
| Two 233,525 specialists | 44.88% | 48.45% | 56.07% | 49.98% |

The [quantized model comparison](../../benchmarks/v3/neon/learning.json) reuses the real, legally observed decisions from the separate evaluation panel. All 5,096 General and 4,746 commander decisions are included. Here agreement means copying the recorded action. Better agreement with a reset does not prove better play. The repeated pattern in both roles motivates the independent closed-loop memory experiment.
