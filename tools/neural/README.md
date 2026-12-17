# Neural General v1

This optional V3 command controller runs entirely in the local game. It competes with **Fair** on the same reports, clocks and execution rules. **Fair** remains the default. A draft checkpoint belongs to its exact build. Keep that build to reproduce a game, including the weight file. Do not change v1 weights after release.

## Try it

Use Node 24 and the repository's pinned pnpm. Run `pnpm install --frozen-lockfile`, `pnpm v3:build`, then `pnpm preview`. Open **Market District → Mission → Setup**, select **Neural v1 · Reports only** on one side, leave the other on **Fair**, and apply. You can watch both or give orders. An explicit player lock still wins. Select **Fair** to return to the scripted planner. A direct example on the candidate root is `?mission=district&engine=command&contest=points&layout=spaced&generals=neural-v1.fair`.

The saved scenario records the two controller IDs. The checkpoint contains each side's recurrent state. A replay starts from zero memory and replays the order tape. No browser training, external inference, credentials or model downloads are required. An invalid bundled model selects the Fair comparison and is flagged in the UI. A failed comparison aborts the benchmark.

## Train offline

Python 3.12 and CPU PyTorch are only needed by the learner. From the repository root on Linux x86-64 run

```sh
python3 -m venv tmp/trainer
tmp/trainer/bin/python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.9.1+cpu
tmp/trainer/bin/python -B tools/neural/train.py --out tmp/check --steps 2 --batch 4 --workers 2 --curriculum quick
tmp/trainer/bin/python -B tools/neural/train.py --out tmp/mixed --steps 100 --batch 48 --workers 4
```

Add `--resume` with the same configuration and a larger total step count to continue a local run from `latest.pt`. A full checkpoint includes the optimizer and critic. Browser inference needs only the exported actor. Round a chosen policy **before** evaluating it with `python3 tools/neural/freeze.py tmp/mixed/policy-0020.json tmp/candidate.json`. Use a fresh output directory for a new run. Checkpoints are data from this training job. Only resume your own trusted jobs.

Each worker runs both sides of a fresh BattleSimulation to the official result. The two players share frozen weights for that batch and have independent, reproducibly seeded exploration streams. They never consume world randomness. The policy samples one proposal at each genuine choice. Reviews with only “keep” preserve memory. The offline trainer receives both trajectories, sorted by seed. The critic uses the actor's own information. Outcomes and post-step changes in normalized score and remaining active fractions supply rewards to the learner only.

The shared network embeds 16 features per friendly formation and 36 per proposed plan. Each set sends an attention-weighted message to headquarters. A 16-unit GRU combines both messages with 18 current game features. The actor scores every proposal using the same 32-unit hidden layer. A separate 32-unit value head is discarded at export. PPO uses clipped likelihood ratios, a value loss and entropy regularization. Recurrent training uses one decision of truncated backpropagation, with the preceding hidden state saved by the sampler. The trainer checks the TypeScript logits and recurrent transitions against PyTorch on every batch.

The learned choice includes staying committed, normal strategic proposals and additional opening layouts, reserve releases and relief proposals for cumulative control games. This is a hybrid policy. It does not learn movement, combat, pathfinding or the rules. Aggregate scores from the existing planner are among its inputs. The two decision scores stored for a learned choice are logits, not win probabilities.

## Compare

```sh
pnpm exec vitest run tests/neural-general.test.ts
pnpm v3:neural:bench --pairs 2 --workers 2 --out tmp/pairs neon_salt_plain_standard
pnpm v3:neural:bench --candidate tmp/candidate.json --pairs 4 --first 10001000 --out tmp/dev v3_district
pnpm v3:build
pnpm v3:neural:smoke --webkit
```

Use `--candidate fair` for a rule-only control. Both player arguments accept `fair`, `full-board`, `neural-v1` or a local actor JSON file. Keep the information regime matched when comparing learning. The default is the bundled model against Fair. The runner emits one paired JSONL row per map and seed plus a per-map summary. It runs each seed with both controller assignments. See [the pre-training evaluation plan](../../benchmarks/v3/neural/protocol.md) for splits and scoring. Browser smoke uses the existing headless Playwright installation and supports CHROMIUM_PATH and WEBKIT_PATH.
