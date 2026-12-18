# Reproducing the archer tests

Start with [the Ridge replay](ridge.md) and the [four-rule comparison plan](protocol.md). Gemini Neon supplied the first change on `e454ef0` and the separate withdrawal alternative on `24165c6`. The common baseline for the two teams is [db46c03](https://github.com/edvaisman/BattleLab/commit/db46c034a302789571fb5d578d6a41ea703573b8). Its default game is the ordinary `profiles-v8` simulation. A study setting belongs to a single simulation and has to be selected at tick zero, including before restoring a checkpoint. Browser options, missions and saved games cannot switch it on.

For the [first 80 completed starts](evening.md), run `python3 -B tools/profiles/archer_evening.py /tmp/battlelab-evening`. This verifies the checked-in data and writes a replay and two tables. The remaining instructions describe the full planned study.

## Scope and unit of comparison

The main schedule contains 320 different starts. One start specifies map, seed, first General and second General. Use ten different pairs from the five profiles, both sides, on each of four seeds per map. In order, the maps are Ridge (18100000–03), Crossing (18110000–03), Valley (18120000–03) and Steppe (18130000–03). A map's terrain stays fixed. Each army has 1,500 soldiers including two foot archer formations. Movement is resolved in the existing simulation at 20 ticks per second. All games specify the field rules explicitly.

One line per start in each map file combines four games from tick zero.

| Record | Who gets protection against unintended advances? |
| --- | --- |
| `ordinary` | Neither army |
| `revised` | Both |
| `only0` | First army only |
| `only1` | Second army only |

Those last two games provide a direct comparison between the new and old behavior. Count one win when the army using the change wins. Count each side once per start. Compare both allocations before attributing a different result to one side. In a bilateral winner change, “eventual winner only” means giving the change to the new winner alone sufficed. “Eventual loser only” means giving it to the original winner alone sufficed. “Either” and “both required” cover the other decisive cases. Draws are separate.

The paired games use their earlier finish for `common`. Surviving people are a stock and control is cumulative. At the end of each actual game record the time, control ticks, survivors, ending reason and digest. The `without` count removes archers who have spent their arrows from both sides of each placement tally without changing positions, minimum headcounts or orders. It cannot predict what the Generals would do under different scoring rules. `emptyPresence` counts people inside per tick. `insideTicks` and `outsideTicks` count formation ticks with a live clear-space leg and at least one or zero people inside. These are different measurements. `emptyLoss` counts casualties after the formation had no arrows on the preceding tick.

## Two order tests

1. **Isolate one order.** Replay the revised game. Look for the first newly accepted secure and push order under a press directive given to an unlocked, non-routing foot archer group out of arrows and below the entry threshold. Check eligibility before observing whether an exemption changes movement. Break simultaneous ties by formation ID. Restore the preceding tick. Only the selected group can ignore the correction, only while the same order remains active in both runs, and for at most 400 ticks. Restore the usual rule before another assignment. Later commands can respond freely. Compare the untreated final digest with the independently simulated revised game. A missing `order` means no qualifying opportunity occurred.
2. **Compare whole rules.** Apply each of the [four alternatives](protocol.md) to both armies from tick zero. Count survivors using the first finish among all four. Track the first different push between Hold and Press entry, including assignments already underway. This sample is selected by a movement difference. It can cover a different order to the first test. If several groups change at once, log all IDs and follow the first in stable ID order.

For both tests, fix the target at 62% of the initial active strength, rounded up. This prevents losing soldiers from creating a successful entry on paper. The live planner uses its normal current headcount. The control calculation counts each eligible soldier inside. For the short windows `peopleTicks` sums individuals inside at each tick. The margin is the selected formation's army's cumulative control ticks minus its opponent's. Deltas use the same observation interval for both arms. An entry time of zero means the target was never reached.

Do not count replays, repeated endpoints, shared prefixes, scorer checks, arm assignments or the 160 four-rule starts as extra independent starting conditions. These deterministic schedules describe the scenarios tested. They do not estimate a universal win probability.

## Run the simulations

Use the project's pinned Node and pnpm versions, run `pnpm install --frozen-lockfile` and start at the repository root. The following shell commands are sequential so they can run on a modest machine. Workers and tasks can also run separately with distinct output files. The loops produce the same indices either way. Allow enough time to simulate complete battles.

```sh
root=$PWD
d=$(mktemp -d)
for worker in 0 1 2 3
do
  node --import tsx tools/profiles/archer-battles.ts "$worker" 4 320 > "$d/run$worker.jsonl"
  node --import tsx tools/profiles/archer-sides.ts "$worker" 4 320 > "$d/side$worker.jsonl"
  node --import tsx tools/profiles/archer-entry.ts "$worker" 4 320 > "$d/entry$worker.jsonl"
  node --import tsx tools/profiles/archer-variants.ts "$worker" 4 160 > "$d/variant$worker.jsonl"
  node --import tsx tools/profiles/archer-renewal.ts "$worker" 4 160 > "$d/renewal$worker.jsonl"
done
node --import tsx tools/profiles/archer-subsets.ts "$d/run2.jsonl" 14 > "$d/ridge.jsonl"
for m in 0 3 7 11 12 13 14 15
do
  node --import tsx tools/profiles/archer-exchange.ts "$d/ridge.jsonl" "$m" > "$d/exchange-$m.json"
done
node --import tsx tools/profiles/archer-order.ts "$d/positions.json" > "$d/order.json"
node --import tsx tools/profiles/archer-depth.ts > "$d/depth.json"
node --import tsx tools/profiles/archer-episodes.ts > "$d/episodes.jsonl"
node --import tsx tools/profiles/archer-replication.ts > "$d/independent.jsonl"
for i in 46 38 69
do
  node --import tsx tools/profiles/archer-subsets.ts "$d/run$((i%4)).jsonl" "$i" > "$d/reversal-$i.jsonl"
done
for i in 94 174 254
do
  node --import tsx tools/profiles/archer-subsets.ts "$d/run2.jsonl" "$i" > "$d/pair-$i.jsonl"
done
```

For the independent withdrawal check use a clean detached checkout of the pinned base. The [runtime delta](gemini-outside.diff) reproduces Gemini's two source files byte for byte. The original zip `neon-empty-quiver-outside-ring-24165c6.zip` has SHA-256 `2a42b0e4ad19aa6313c96037547c237309bf83a0d73667d69324d570b861dd3c`. The integrated switch is tested against this independent implementation. For each start we require both state digests and all recorded final counters to match.

```sh
git worktree add --detach "$d/outside" db46c034a302789571fb5d578d6a41ea703573b8
(
  cd "$d/outside" || exit 1
  git apply --check --unidiff-zero "$root/benchmarks/v3/profiles/archer-study/gemini-outside.diff"
  git apply --unidiff-zero "$root/benchmarks/v3/profiles/archer-study/gemini-outside.diff"
  pnpm install --frozen-lockfile
  cp "$root/tools/profiles/archer-battles.ts" tools/profiles/
  for worker in 0 1
  do
    node --import tsx tools/profiles/archer-battles.ts "$worker" 2 80 > "$d/outside$worker.jsonl"
  done
)
```

The evidence builder uses Python 3.10 or newer and only the standard library. Use `--collect` to regenerate the evidence in this directory. Omit it to verify a completed set and build local reports without modifying the evidence. The browser check uses Playwright with Chromium and WebKit. It accepts preinstalled executables through `CHROMIUM_PATH` and `WEBKIT_PATH`.

```sh
python3 -B tools/profiles/archer_report.py --collect "$d"
python3 -B tools/profiles/archer_controls.py --collect "$d"
python3 -B tools/profiles/archer_controls.py
python3 -B tools/profiles/archer_report.py --html "$d/study.html" --csv "$d/battles.csv" --variants-csv "$d/orders.csv"
REPORT_PDF="$d/study.pdf" node tools/profiles/archer-view-check.mjs "$d/study.html"
```

## Additional checks

The runs numbered 94, 174 and 254 use the same two Generals and starting sides as the Ridge example on the other three seeds. We separately chose 46, 38 and 69 after seeing winner changes on Ridge, Steppe and Valley. Those are case studies, including an adverse survival result. Each uses all 16 formation selections. In the control file, winning selections mean those giving the same result as protection for both armies. If the unchanged game already has that result, an empty set suffices. A smaller successful selection need not remain successful after another group is added.

The three-way window comparison requires the same formation, newly issued push, starting tick, ending tick, initial state and untreated trace. It excludes simultaneous changes on other groups at the first movement decision. Later responses can differ. The full-order branch exempts one group. The entry branch changes the rule for the whole game. This is why we separately report how often the initial instructions and observation windows match.

The renewal experiment compares two versions of a direct push. One may repeat the advance whenever its formation drops below the normal local threshold. The other remembers that the current order already reached that threshold. A genuinely new order can advance again. The small record of completed orders belongs to one forward-only study and is never written to player saves. The two detailed episodes compare a third intervention that restores protection for both armies after the selected group reaches its target once. That reset has a different scope from the per-order rule.

## Independent sample

Gemini's 182-series uses separate seeds. To check for setup differences, select Balanced versus Disciplined on the first seed and Daring versus Economical on the eighth, both seat assignments on all four maps. This subset was selected before opening any of those results. Use `node --import tsx tools/profiles/archer-replication.ts` to produce the 16 duplicate pairs. Never add those to the number of unique starts.
