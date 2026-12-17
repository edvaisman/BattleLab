# Neural General v1

In the V3 command game, open **Mission → Setup** and select **Neural v1 · Reports only** for either side. The other side can use the existing **Fair** General, which remains the default. Apply the setup and start. In **Mission** the review lists the preferred plan, an alternative and what actually changed. Locking a group still takes priority.

## Run locally

Use Node 24 and the pinned pnpm. Run `pnpm install --frozen-lockfile`, `pnpm v3:build`, then `pnpm preview`. An example path relative to the candidate root is `?mission=district&engine=command&contest=points&layout=spaced&generals=neural-v1.fair`. No Python, browser training, network downloads or external model service are needed to play.

The first review happens at tick 20, then every 100 ticks (five game seconds). Both sides plan before either dispatches. When there is a choice, the actor takes the highest score with stable ties. The ordinary assignment checks can decline a proposal. A review with only the existing plan leaves memory alone. A command is counted as changed only after acceptance.

The saved setup records the two controller IDs. Portable replay recreates both recurrent states from zero and the dated orders. A local checkpoint carries the state and a fingerprint of the bundled actor. Incompatible post-review checkpoints are rejected. A malformed bundled model falls back to Fair with an explicit label. The comparison runner refuses that fallback. Keep a replay with its build, especially for draft weights. Future changes to the released model or its input and action semantics need a new controller version.

## What the network controls

This is a hybrid planner. It ranks proposed assignments for groups in the existing simulated game. The strategy code supplies candidate plans and a rough evaluation. The policy can keep the current plan, respond to reports or choose an eligible strategic change. Points games add near-edge, far-edge and concentrated openings, early reserve release and individual relief options. If there is no suitable proposal the existing lower-level behavior continues. Movement, formation behavior, combat, vision, scoring and the win conditions stay in the game engine.

The actor uses one round of graph attention. Friendly formations and possible plans are nodes connected to the headquarters node. There is one shared encoder for each node type. See [feature order](../../packages/simulation-core/src/v3/neural/features.ts), the [TypeScript forward pass](../../packages/simulation-core/src/v3/neural/network.ts) and the [training model](model.py).

| Component | Computation | Parameters |
| --- | --- | ---: |
| Group encoder + attention | 16 features → 16 tanh units → scalar attention | 289 |
| Proposal encoder + attention | 36 features → 16 tanh units → scalar attention | 609 |
| HQ memory | 18 global features + two 16-wide weighted sums → GRU with 16 units | 3,264 |
| Shared actor | proposal embedding + HQ memory → 32 tanh units → one logit | 1,089 |
| **Bundled actor** | **5,251 double-precision values after loading** | **5,251** |
| Offline value head | 16 memory values → 32 tanh units → scalar estimate | 577 |

Inputs describe public progress, clocks, friendly size and readiness, current commitments, travel, delivered reports and estimates for the alternatives. Group IDs associate proposals with legal recipients. They do not become features. The model receives neither the scenario ID nor the seed, side label, future orders or live hidden enemy roster. Plan scores are logits. They do not estimate victory probabilities.

## Inspect a real decision

Run `pnpm v3:neural:inspect` to replay Salt Plain seed 15200030, side A at tick 1220. The deployed actor preferred the response to Squad 4 with a score of 4.020859. The response to Squad 1 scored 4.018010. Zeroing just the previous memory swapped those two options. Both could issue an order, while the response to Squad 2 had no eligible change. The untrained actor, with zero memory, chose to keep. These numbers describe a selected close decision on a development seed.

The output uses **zero-based** proposal indices. Separate options can have the same plan name. The inspector checks the normal game's full snapshot against an offline copy, allowing only the different offline model tag. It then runs each alternative for one tick in a disposable world so you can distinguish the proposal from the assignments the engine accepts. The scores all use the same observation. This procedure measures immediate orders and leaves later outcomes untested. Reviews with no alternatives return `keep-only` and skip inference.

```sh
pnpm v3:neural:inspect --features
pnpm v3:neural:inspect --game v3_district --seed 15000000 --side 0 --tick 20
pnpm v3:neural:inspect --game v3_district --seed 15000000 --side 0 --tick 2020
pnpm v3:neural:inspect --game neon_four_bells_standard --seed 15300000 --side 0 --tick 20
```

Use `--side 1` for B and `--features` for the actual numeric rows. The scenario, player side and seed choose the game to replay. Only the observation and prior state reach the network.

## Train offline

The full run used Python 3.12 and CPU PyTorch on Linux x86-64. From the repository root run

```sh
python3 -m venv tmp/trainer
tmp/trainer/bin/python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.9.1+cpu
tmp/trainer/bin/python -B tools/neural/test_train.py
tmp/trainer/bin/python -B tools/neural/train.py --out tmp/mixed --steps 100 --batch 48 --workers 4
python3 -B tools/neural/select_checkpoint.py tmp/mixed --out tmp/selection --workers 4
cmp tmp/selection/development.json benchmarks/v3/neural/development.json
python3 -B tools/neural/training_log.py tmp/mixed --selected 40 --out tmp/training.json
cmp tmp/training.json benchmarks/v3/neural/training.json
python3 tools/neural/freeze.py tmp/mixed/policy-0040.json tmp/candidate.json
cmp tmp/candidate.json packages/simulation-core/src/v3/neural/weights.json
```

For a quick trial use `--out tmp/quick --steps 2 --batch 4 --workers 2 --curriculum quick` with the trainer. The development comparison requires the full 100 updates. Use a new directory for each run. Add `--resume` with the same configuration and a larger total step count to continue from a trusted local `latest.pt`. The full checkpoint includes the optimizer, critic and last log entry. Resume validates prior actors and recovers a partial last line if the run was interrupted during that write. The integration test compares a two-worker run with an interrupted and resumed single-worker run. Exact byte identity across different math libraries or PyTorch versions is not guaranteed.

A fresh repeat of seed 173 with two workers reproduced the original four-worker run through update 40. All 41 full-precision actor files, including the initial actor, matched byte for byte. The match records, decision counts, losses, entropy and logit errors also matched. Exporting the repeated actor produced the bundled weights. After archiving and extracting the training state, advancing a copy with one worker and `--resume --steps 41` reproduced the next actor and match records. This checks reproducibility on the same CPU and software stack.

The 100 batches used 48 complete games each. Both sides play the same frozen policy for a batch, with separate seeded categorical draws. Sampling never consumes game randomness. The learner sorts games by seed before updating the weights. The first training seed is 3000000. The default seed for initialization and exploration is 173. The [training ledger](../../benchmarks/v3/neural/training.json) records map counts, finishes and every checkpoint hash. The shipped model is update 40, after 1,920 games. [Selection](../../benchmarks/v3/neural/selection.md) explains why a later update was not selected.

Rewards are assigned independently to each side's most recent decision. At one-second intervals and on termination the learner adds the change in a potential. From side A's viewpoint it is 0.65 times the difference in control ticks divided by the target, plus 0.45 times the difference in active fractions. At the end it adds +1 for victory, −1 for defeat and zero for a draw. Side B gets the opposite sign. This information is used only after stepping, for training. The critic sees the same inputs as the actor.

A reward change before one side has made any choice has no row to receive it. A side that never gets a choice contributes no policy or value example. Thus the amounts assigned to the two paths can sum to a nonzero value even though each change is signed oppositely. In [the six-game audit](https://github.com/edvaisman/BattleLab/pull/108), side B missed +0.01875 before its first choice on Court. On Bellstone seed 15400000 that side had no decisions at all. The audit reproduced the sampled actions and per-decision amounts through all 190 choices.

Training uses generalized advantage estimation with λ = 0.96 and γ = 0.995 per five seconds, adjusted for the gap between choices. Full-batch PPO uses five epochs per update, a ratio clip of 0.2, value loss coefficient 0.5, entropy coefficient 0.012, gradient norm cap 0.5 and Adam at 0.003. Backpropagation is truncated after one decision, using the preceding memory from the sampler. The learner checks TypeScript logits and successive memory states against PyTorch before each update. Memory and logits are rounded to six decimals at the game boundary. Actor weights are rounded separately **before** evaluation.

## Reproduce the comparison

```sh
pnpm exec vitest run tests/neural-general.test.ts tests/neural-decision.test.ts
pnpm v3:neural:catalog
pnpm v3:neural:bench --pairs 2 --workers 2 --out tmp/pairs neon_salt_plain_standard
pnpm v3:neural:bench --candidate tmp/candidate.json --pairs 12 --first 10001000 --out tmp/dev v3_district
pnpm v3:neural:profile
pnpm v3:neural:evaluate --check-openings
pnpm v3:neural:replicate
pnpm v3:neural:evaluate --run all --out tmp/reproduction --workers 4
pnpm v3:build
pnpm v3:neural:smoke --webkit --matrix
pnpm v3:neural:smoke --webkit --setup
pnpm v3:neural:smoke --webkit --finish
```

The browser matrix checks the game links, replay, a live hold, recovery and Node parity on Salt Plain and Market District. The `--setup` check starts at the launcher with no General specified, selects Market District and Four squares, opens Customize, and applies the new General through Mission → Setup. It verifies two neural controllers in desktop Worker playback and Full board against Neural on the mobile-sized local path. The test compares the exported setup, the first orders and the complete tick-20 snapshot with Node.

The `--finish` check imports Salt Plain 15201003 with Neural on B. It resumes at tick 819, checks the new order to Squad 3 at tick 820, compares the tick-2060 state with Node and steps to the official finish at 2061. A wins despite trailing 21–57 on points. Set `CHROMIUM_PATH` and `WEBKIT_PATH` if Playwright needs custom executable locations.

The catalog check runs two Neural controllers on each V3 menu setup. It starts from JSON, checkpoints just after the first review, recovers into the linked version of the same game and compares the next review. It checks compatibility and makes no estimate of playing strength.

Without `--run`, evaluation verifies the saved per-seed rows, side assignments, model hashes, control identities and aggregate reports. A full rerun plays thousands of games and needs a fresh output directory. Use `--run fair` for the five-map comparison with equal information. Use `--run full` to change just the opponent to Full board. Use `--run direct` for the 400 fresh games against the deterministic release-only rule. Use `--run continuation` for another 400 games against Fair after a shared opening. Use `--run assisted` to compare release followed by Fair against the original Fair opponent. With `--check-openings` the evaluator replays both controller arrangements and unsampled self-play through tick 20 for every direct seed, checks the fixed rule’s full order history and independently verifies the shared opening digest in every continuation pair. For the assisted series, it compares each fixed release to ordinary Neural against Fair and checks the complete game state except the policy’s private ranking and memory. The replication command checks the [additional training starts and wooded controls](../../benchmarks/v3/neural/replication.md) separately. See the [benchmark report](../../benchmarks/v3/neural/README.md) and [original protocol](../../benchmarks/v3/neural/protocol.md). Browser checks use Playwright with optional `CHROMIUM_PATH` and `WEBKIT_PATH`.

The paired runner accepts `fair`, `full-board`, `neural-v1` or a local model JSON for either player. `release-only` releases the eligible reserves on the first review and then keeps the current plan. `zero-memory` supplies a zero vector to the bundled model at every choice. Both are offline controls. The `fair-after-release` option is valid only as the opponent of `neural-v1` in a game where both sides release every reserve on the first review. It starts with two deployed actors. After tick 20 the opponent switches to Fair, retains the common history and makes its own decisions beginning at tick 120. This offline switch cannot be encoded in a portable start.

The `release-then-fair` candidate uses a fixed release against `fair`. At tick 20 its offline selector reads the plan IDs and chooses `reinforce` without any network evaluation. Fair makes the later decisions. The opponent always uses Fair. In the saved rows, `policyChoices` counts reviews with multiple proposals using the neural selection interface. The fixed opening counts as one such review even though the selector used a rule. The `fixedOpening` digest records the scripted state before the switch. The two sides take turns playing the rule in separate games. This differs from `fair-after-release`, where both sides release and one keeps playing Neural.

Benchmarks use fresh worlds and fixed team listing, exchange only controller seats, and require official results. The fair control receives the standard proposal set. The initial actor, zero-memory actor and deployed actor have identical proposal sets. Use the ordinary Neural vs Fair comparison to measure both controllers from the start.
