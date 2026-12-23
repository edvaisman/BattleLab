# Did the timing fix change what the original team learned?

This study separates two changes to the game. The reward calculation determines what the learner takes away from a battle. The simulation version determines which battle it sees. Replaying the same seeds on a newer simulation changed the ending time in **32 of 48** games and the winner in three, even before a single update. See the [engine comparison](engines.json).

We reconstructed the first 48 games on the [original simulation](https://github.com/edvaisman/BattleLab/tree/148bf0083ca67bfa6da9fb119190dec32c81f16b). Its ordinary, uninstrumented worker reproduced the [original record](original-ledger.jsonl.gz), including the first raw model file. The two-clock worker matched the same games. We compared the two clocks within each game, including actions, legal observations, memory, orders, state and result. These were identical. The clocks differed on the following decisions.

| Role | Decisions | Changed credit | Streams with pre-choice credit |
|---|---:|---:|---:|
| General | 1,271 | 774 | 16 of 96 |
| Commander | 1,163 | 799 | 44 of 226 |

The original clock assigned some events from up to 19 ticks earlier to a new decision. The corrected clock gives that interval to the preceding decision on the same stream. It discards progress before the first decision on that stream. A review with a single choice keeps the existing interval open. The 48 games include 110 forced actions, 9,334 skipped choices and 40 off-cycle endings. Both levels still share the team objective.

These checks establish a difference in feedback. They say nothing by themselves about strength. The [predeclared comparison](plan.md) uses update 100, two teams with roles swapped one at a time, new seeds, both seats and today's simulator. The [separate fresh-world experiment](../plan.md) retains its own training and evaluation starts.

## Verify the opening record

Run from the current study checkout with dependencies installed. The reference run uses Linux, Node 24.22.3, pnpm 11.25.0, Python 3.12.14, PyTorch 2.9.1+cpu and NumPy 2.3.5. Training uses one CPU thread per learner with double precision. Set `python` to the interpreter with the training packages on its path.

```sh
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1
export PYTHONDONTWRITEBYTECODE=1
python tools/command-chain/test_timing_history.py
python tools/command-chain/timing_history_eval.py --stage audit
```

The archive holds the original complete 120-update training ledger. We use its first 100 records. The verifier checks the decompressed file against the registered SHA-256, then requires exact equality of every field in those records except elapsed seconds. This covers each ending and the raw model digest after **every** update. The extra 20 updates play no part in selection. Separate checks cover rounded export bytes, parameter initialization, optimizer steps, moment finiteness, the two clocks and both sides of each pair.

## Reproduce with the archived simulation

Use a fresh directory outside either checkout. The script requires a clean historical revision with its frozen dependencies installed. It creates a separate worker directory in the run and links to the historical application, packages, configuration and dependencies. It never replaces a worker in the original checkout. The unmodified pilot below uses that checkout directly. The diagnostic against the newer simulation deliberately has its own output directory.

```sh
here=$(pwd)
work=$(mktemp -d)
old="$work/archived"
run="$work/rebuilt"
git worktree add --detach "$old" 148bf0083ca67bfa6da9fb119190dec32c81f16b
(cd "$old" && pnpm install --frozen-lockfile)
(cd "$old" && python "$here/tools/command-chain/learn.py" \
  --out "$work/pilot" --workers 3 --first 4000000 --feedback interval --steps 1)
python -c 'from pathlib import Path
import sys
sys.path.insert(0, "tools/command-chain")
from timing_check import audit
audit(Path(sys.argv[1]), 4000000)' "$work/current"
python tools/command-chain/timing_history.py --out "$run" --engine "$old" --stage audit
python tools/command-chain/timing_history_eval.py --stage audit --run "$run" \
  --current "$work/current" --pilot "$work/pilot"
python tools/command-chain/timing_history.py --out "$run" --engine "$old" --workers 2 --stage fit check
python tools/command-chain/timing_history_eval.py --stage fit --run "$run"
```

The first two controls use different order recorders. In the archived simulator, the worker hashes orders passively after each review. In today's simulator the ordinary order digest is available. Use these digests only within a version. Across versions compare the paired outcomes by seed, field and opening.

## Evaluate frozen models

Record the two verified update-100 export hashes before requesting games. Leave all training output in place. The released pair must match the historical export byte for byte. The tests below use the current engine and no special field rules.

```sh
python tools/command-chain/timing_history_eval.py --stage primary transfer --run "$run" --workers 3
python tools/command-chain/timing_history_eval.py
```

Evidence writers refuse to replace conflicting records. To regenerate an already published fit with different run times, use a disposable copy with the generated fit and game evidence paths empty. Retain this directory's plan, original ledger and opening evidence. The last command checks the complete published results once those records exist.
