# Neon teams in the game

The three opt-in teams use the same command hierarchy, field rules (profiles-v8), equipment, legal menus and delayed reports as the trained pair. Pick either army in the launcher, or open **Field command → New battle** to set your own command team and rival. A new link records both selections. Old links omit the team and keep the original trained pair.

| Display | Saved ID | Training | Parameters | Memory per role |
|---|---|---|---:|---:|
| Neon 45K | neon-45-v1 | Imitated one 233,525-parameter teacher | 44,595 | 48 |
| Neon 45K II | neon-45-v2 | Expanded dataset, three teachers | 44,595 | 48 |
| Neon 113K | neon-113-v2 | Expanded dataset, three teachers | 112,723 | 80 |

The original trained pair uses separate networks. The three Neon students each have one set of weights and an input indicating who is deciding. The General and each commander keep separate, side-specific memory. These are models trained by imitation. A win does not by itself demonstrate long planning, self-play improvement or novel tactics.

Neon's R2-T6, R3-T3, R3-T5, R4-T1, R4-T3 and R5-T1 are the sources. See [delivery hashes](../../benchmarks/v3/neon/sources.json). The browser bundles for the first and third models match the delivered R5-T1 and R4-T3 JSON byte for byte. The second was rebuilt the same way. All files record the input checkpoint SHA-256. Only the two comparison models live under this tools directory.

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

## Matched battlefields

The four matched variants adapt Neon's R4-T2 and R5-T4. A half-turn exchanges the deployment, sampled heights, river crossings, vegetation and cover. The three-sector order splits use the actual center line and rotate the lateral offsets with the formation. Each saved scenario includes the deployment and `terrain.layout = "rotation-v1"`. Original fields keep their original terrain and order assignments. No process flag changes replay geometry.

Run `node --import tsx tools/neon/paired.ts` for 32 original and 32 matched Balanced mirrors plus 64 matched Neon 45K versus the trained pair, with the same seeds and sides as the fresh schedule. This changes the starting formation assignment and terrain together. Equal ground does not imply equal outcomes. Neither unit iteration order nor the random stream was paired across sides.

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
