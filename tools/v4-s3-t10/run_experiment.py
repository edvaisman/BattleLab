"""
Orchestrator for V4 Build III · Team 10: Real Self-Play Beyond Imitation.

Stages clearly separated:
  1. prior_reweight  (baseline: logit blend with scripted prior, zero weight change)
  2. imitation       (Gen 0: supervised cross-entropy warm-start on live teacher games)
  3. online_selfplay (Gen 1, Gen 2, Gen 3: live collect -> PPO actor-critic update -> evaluate)
  4. promotion       (explicit gate vs frozen_rival on dev evaluation seeds)
  5. sealed_eval     (4-variant comparison on held-out 102,850,000+ seeds + v4_supply_lines transfer)

All seeds strictly inside 102,000,000-102,999,999 (dev: < 102,850,000, sealed: >= 102,850,000).
"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import numpy as np

REPO = Path(__file__).resolve().parents[2]
TOOL_DIR = Path(__file__).resolve().parent
SAMPLER = (1.15, 0.10)

sys.path.insert(0, str(TOOL_DIR))
import train as tr  # noqa: E402

NODE_BIN = "node"

MAPS = [
    "neon_four_bells_standard",
    "neon_salt_plain_standard",
    "neon_long_orchard_wooded",
]
TRANSFER_MAP = "v4_supply_lines"


def run_collect_jobs(jobs: list[dict[str, Any]], workers: int = 2) -> list[dict[str, Any]]:
    if not jobs:
        return []
    chunks = [jobs[i::workers] for i in range(workers) if jobs[i::workers]]
    results: list[dict[str, Any]] = []

    def _run_chunk(chunk_idx: int, chunk: list[dict[str, Any]]) -> list[dict[str, Any]]:
        with tempfile.TemporaryDirectory(prefix=f"t10_c{chunk_idx}_") as td:
            manifest = Path(td) / "jobs.json"
            out_jsonl = Path(td) / "out.jsonl"
            manifest.write_text(json.dumps(chunk))
            env = os.environ.copy()
            env["OMP_NUM_THREADS"] = "1"
            env["OPENBLAS_NUM_THREADS"] = "1"
            proc = subprocess.run(
                [NODE_BIN, "--import", "tsx", str(TOOL_DIR / "collect.ts"), "--batch", str(manifest), str(out_jsonl)],
                cwd=str(REPO),
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(f"collect.ts failed (rc={proc.returncode}):\n{proc.stderr[-2000:]}\n{proc.stdout[-1000:]}")
            rows = []
            for line in out_jsonl.read_text().splitlines():
                if line.strip():
                    rows.append(json.loads(line))
            if [r["id"] for r in rows] != [job["id"] for job in chunk] or any(
                    r["winner"] not in (0, 1, 2) or not r["reason"] or not 0 <= r["maxTelescopeError"] < 1e-9
                    for r in rows):
                raise ValueError("Incomplete, misordered or invalid simulation batch")
            return rows

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(chunks)) as ex:
        futs = [ex.submit(_run_chunk, i, ch) for i, ch in enumerate(chunks)]
        for f in futs:
            results.extend(f.result())
    return results


def summarize_eval(rows: list[dict[str, Any]], candidate_side_fn) -> dict[str, Any]:
    wins = 0.0
    losses = 0.0
    draws = 0.0
    score_diff_sum = 0.0
    multi_choices = 0
    max_err = 0.0
    failures = []
    for r in rows:
        side = candidate_side_fn(r)
        multi_choices += int(r["totalMultiChoices"])
        max_err = max(max_err, float(r["maxTelescopeError"]))
        if r["winner"] == side:
            wins += 1
        elif r["winner"] == 2:
            draws += 1
        else:
            losses += 1
            failures.append({
                "id": r["id"],
                "map": r["map"],
                "seed": r["seed"],
                "candidate_side": side,
                "winner": r["winner"],
                "reason": r["reason"],
                "endTick": r["endTick"],
                "score_margin": round((r["score0"] - r["score1"]) if side == 0 else (r["score1"] - r["score0"]), 4),
            })
        diff = (r["score0"] - r["score1"]) if side == 0 else (r["score1"] - r["score0"])
        score_diff_sum += float(diff)
    n = max(1, len(rows))
    return {
        "games": len(rows),
        "wins": int(wins),
        "draws": int(draws),
        "losses": int(losses),
        "win_rate": round((wins + 0.5 * draws) / n, 4),
        "mean_score_margin": round(score_diff_sum / n, 4),
        "total_multi_choices": multi_choices,
        "max_telescope_error": max_err,
        "failures": failures,
    }


def make_eval_jobs(tag: str, seed_base: int, split: str, candidate_spec: dict[str, Any], rival_spec: dict[str, Any], games_per_map_per_side: int = 2) -> list[dict[str, Any]]:
    jobs = []
    idx = 0
    for mi, m in enumerate(MAPS):
        for g in range(games_per_map_per_side):
            for side in (0, 1):
                seed = seed_base + mi * 1000 + g * 10 + side
                jobs.append({
                    "id": f"{tag}_s{side}_m{mi}_g{g}",
                    "map": m,
                    "seed": seed,
                    "split": split,
                    "side0": candidate_spec if side == 0 else rival_spec,
                    "side1": rival_spec if side == 0 else candidate_spec,
                    "recordSide": side,
                })
                idx += 1
    return jobs


def save_int8(bundle: dict[str, dict[str, np.ndarray]], path: Path, generation: int, stage: str) -> dict[str, Any]:
    packed = tr.pack_bundle_int8(bundle, generation=generation, stage=stage)
    path.write_text(json.dumps(packed, separators=(",", ":")))
    return packed["meta"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="New directory for this run (default a temporary folder)")
    parser.add_argument("--match-sampling", action="store_true",
                        help="Start updates from the played int8 policy and include exploration in the actor ratio")
    args = parser.parse_args()
    output = args.out.resolve() if args.out else Path(tempfile.mkdtemp(prefix="battlelab-t10-"))
    if args.out:
        output.mkdir(parents=True, exist_ok=False)
    ART_DIR = output / "artifacts"
    ART_DIR.mkdir()
    print("New experiment directory", output, flush=True)
    alignment = {}
    t_start = time.time()
    base_path = REPO / "packages/simulation-core/src/v3/chain/weights.json"
    base_bundle = tr.load_bundle_json(base_path)

    gradcheck_err = float(tr.run_gradcheck())
    assert gradcheck_err < 1e-5, f"gradcheck failed: {gradcheck_err}"

    gen_params = tr.param_count(tr.ARMY_H)
    cmd_params = tr.param_count(tr.COMMAND_H)
    critics = {
        "general": tr.ValueCritic(tr.ARMY_H, hidden=32, seed=1020001),
        "commander": tr.ValueCritic(tr.COMMAND_H, hidden=32, seed=1020002),
    }

    all_experience_choices = 0
    all_experience_games = 0
    max_telescope_err_global = 0.0
    failed_runs: list[dict[str, Any]] = []

    # ── 1. Prior Reweighting Baseline (no weight updates) ──
    t0 = time.time()
    pr_jobs = make_eval_jobs(
        "prior_reweight_dev",
        102_001_000,
        "dev",
        {"kind": "prior_reweight", "weight": 0.25},
        {"kind": "frozen_rival"},
        games_per_map_per_side=2,
    )
    pr_rows = run_collect_jobs(pr_jobs)
    pr_summary = summarize_eval(pr_rows, lambda r: 0 if "_s0_" in r["id"] else 1)
    max_telescope_err_global = max(max_telescope_err_global, pr_summary["max_telescope_error"])
    all_experience_choices += pr_summary["total_multi_choices"]
    all_experience_games += pr_summary["games"]
    pr_summary["wall_s"] = round(time.time() - t0, 2)
    print(f"[stage:prior_reweight] games={pr_summary['games']} win_rate={pr_summary['win_rate']} margin={pr_summary['mean_score_margin']} dt={pr_summary['wall_s']}s", flush=True)

    # ── 2. Gen 0: Imitation Warm-Start (live teacher collection) ──
    t0 = time.time()
    g0_jobs = []
    for mi, m in enumerate(MAPS):
        for g in range(8):
            seed = 102_010_000 + mi * 1000 + g
            side0_kind = "scripted" if g % 2 == 0 else "frozen_rival"
            side1_kind = "frozen_rival" if g % 2 == 0 else "scripted"
            g0_jobs.append({
                "id": f"gen0_imit_m{mi}_g{g}",
                "map": m,
                "seed": seed,
                "split": "dev",
                "side0": {"kind": side0_kind},
                "side1": {"kind": side1_kind},
                "recordSide": 0 if side0_kind == "scripted" else 1,
            })
    g0_rows = run_collect_jobs(g0_jobs)
    g0_seqs = [seq for r in g0_rows for seq in r["sequences"]]
    g0_choices = sum(int(r["totalMultiChoices"]) for r in g0_rows)
    g0_recorded = sum(int(r["recordedDecisions"]) for r in g0_rows)
    g0_max_err = max(float(r["maxTelescopeError"]) for r in g0_rows)
    max_telescope_err_global = max(max_telescope_err_global, g0_max_err)
    all_experience_choices += g0_choices
    all_experience_games += len(g0_rows)
    t_collect_g0 = time.time() - t0

    t1 = time.time()
    imit_res = tr.train_imitation(base_bundle, g0_seqs, epochs=3, lr=3e-4, batch_seqs=16, rng_seed=102010999)
    cur_bundle = imit_res["bundle"]
    gen0_path = ART_DIR / "gen0-imitation-int8.json"
    meta0 = save_int8(cur_bundle, gen0_path, generation=0, stage="imitation")
    t_train_g0 = time.time() - t1

    t2 = time.time()
    g0_eval_jobs = make_eval_jobs(
        "gen0_dev_eval",
        102_400_000,
        "dev",
        {"kind": "bundle", "modelPath": str(gen0_path)},
        {"kind": "frozen_rival"},
        games_per_map_per_side=2,
    )
    g0_eval_rows = run_collect_jobs(g0_eval_jobs)
    g0_eval = summarize_eval(g0_eval_rows, lambda r: 0 if "_s0_" in r["id"] else 1)
    max_telescope_err_global = max(max_telescope_err_global, g0_eval["max_telescope_error"])
    all_experience_choices += g0_eval["total_multi_choices"]
    all_experience_games += g0_eval["games"]
    t_eval_g0 = time.time() - t2

    league_paths = [str(gen0_path)]
    best_path = str(gen0_path)
    best_gen = 0
    best_win_rate = g0_eval["win_rate"]
    best_margin = g0_eval["mean_score_margin"]

    gen_records: list[dict[str, Any]] = [
        {
            "generation": 0,
            "stage": "imitation",
            "collect_games": len(g0_rows),
            "collect_total_choices": g0_choices,
            "collect_recorded_decisions": g0_recorded,
            "collect_wall_s": round(t_collect_g0, 2),
            "train_wall_s": round(t_train_g0, 2),
            "eval_wall_s": round(t_eval_g0, 2),
            "max_telescope_error": g0_max_err,
            "update_metrics": imit_res["metrics"],
            "dev_eval_vs_frozen": {k: v for k, v in g0_eval.items() if k != "failures"},
            "promoted": True,
            "promotion_reason": "initial imitation warm-start baseline",
            "checkpoint": meta0,
        }
    ]
    print(
        f"[gen0:imitation] collected={g0_choices} rec={g0_recorded} eval_wr={g0_eval['win_rate']} "
        f"margin={g0_eval['mean_score_margin']} collect={t_collect_g0:.1f}s train={t_train_g0:.1f}s eval={t_eval_g0:.1f}s",
        flush=True,
    )

    # ── 3. Three Full Live Self-Play Generations: Collect -> Update -> Evaluate ──
    for gen in (1, 2, 3):
        prev_ckpt = league_paths[-1]
        seed_base = 102_000_000 + gen * 100_000 + 10_000
        t0 = time.time()
        jobs = []
        # 30 live games per generation (10 per map):
        #  - self-play mirror (candidate vs candidate, stochastic temp=1.15, eps=0.10)
        #  - vs frozen_rival (neural-v2)
        #  - vs league opponent (earlier gen checkpoint)
        #  - vs exploiter (high-temp/eps adversarial rival)
        for mi, m in enumerate(MAPS):
            for g in range(10):
                seed = seed_base + mi * 1000 + g
                if g < 4:
                    opp = {"kind": "bundle", "modelPath": prev_ckpt, "temp": SAMPLER[0], "eps": SAMPLER[1]}
                    rec = "both"
                    opp_tag = "selfplay"
                elif g < 6:
                    opp = {"kind": "frozen_rival"}
                    rec = g % 2
                    opp_tag = "frozen"
                elif g < 8:
                    league_pick = league_paths[(gen + g) % len(league_paths)]
                    opp = {"kind": "bundle", "modelPath": league_pick, "temp": 0.9, "eps": 0.05}
                    rec = g % 2
                    opp_tag = "league"
                else:
                    opp = {"kind": "exploiter", "temp": 1.5, "eps": 0.25, "modelPath": prev_ckpt}
                    rec = g % 2
                    opp_tag = "exploiter"

                cand = {"kind": "bundle", "modelPath": prev_ckpt, "temp": SAMPLER[0], "eps": SAMPLER[1]}
                if rec == "both":
                    s0, s1 = cand, opp
                elif rec == 0:
                    s0, s1 = cand, opp
                else:
                    s0, s1 = opp, cand

                jobs.append({
                    "id": f"gen{gen}_{opp_tag}_m{mi}_g{g}",
                    "map": m,
                    "seed": seed,
                    "split": "dev",
                    "side0": s0,
                    "side1": s1,
                    "recordSide": rec,
                })

        rows = run_collect_jobs(jobs)
        seqs = [seq for r in rows for seq in r["sequences"]]
        total_choices = sum(int(r["totalMultiChoices"]) for r in rows)
        recorded = sum(int(r["recordedDecisions"]) for r in rows)
        max_err = max(float(r["maxTelescopeError"]) for r in rows)
        max_telescope_err_global = max(max_telescope_err_global, max_err)
        all_experience_choices += total_choices
        all_experience_games += len(rows)
        t_collect = time.time() - t0

        t1 = time.time()
        sampled = tr.load_bundle_json(prev_ckpt)
        alignment[str(gen)] = tr.audit_draws(cur_bundle, sampled, seqs, SAMPLER)
        upd = tr.train_selfplay_ppo(
            sampled if args.match_sampling else cur_bundle,
            critics,
            seqs,
            epochs=2,
            lr_actor=2.5e-4,
            lr_critic=1.0e-3,
            clip_eps=0.2,
            ent_coef=0.015,
            kl_coef=0.04,
            gamma=0.99,
            batch_seqs=16,
            rng_seed=102_000_000 + gen * 1000,
            sampler=SAMPLER if args.match_sampling else None,
        )
        cur_bundle = upd["bundle"]
        ckpt_path = ART_DIR / f"gen{gen}-int8.json"
        meta = save_int8(cur_bundle, ckpt_path, generation=gen, stage="online_selfplay")
        t_train = time.time() - t1

        # Evaluate on fixed dev panel against frozen_rival
        t2 = time.time()
        eval_jobs = make_eval_jobs(
            f"gen{gen}_dev_eval",
            102_400_000,
            "dev",
            {"kind": "bundle", "modelPath": str(ckpt_path)},
            {"kind": "frozen_rival"},
            games_per_map_per_side=2,
        )
        eval_rows = run_collect_jobs(eval_jobs)
        ev = summarize_eval(eval_rows, lambda r: 0 if "_s0_" in r["id"] else 1)
        max_telescope_err_global = max(max_telescope_err_global, ev["max_telescope_error"])
        all_experience_choices += ev["total_multi_choices"]
        all_experience_games += ev["games"]
        t_eval = time.time() - t2

        # Promotion gate
        promoted = (ev["win_rate"] > best_win_rate) or (
            ev["win_rate"] == best_win_rate and ev["mean_score_margin"] >= best_margin
        )
        if promoted:
            reason = f"dev win_rate {ev['win_rate']:.3f} >= {best_win_rate:.3f} (margin {ev['mean_score_margin']:.3f} vs {best_margin:.3f})"
            best_path = str(ckpt_path)
            best_gen = gen
            best_win_rate = ev["win_rate"]
            best_margin = ev["mean_score_margin"]
        else:
            reason = f"rejected: dev win_rate {ev['win_rate']:.3f} / margin {ev['mean_score_margin']:.3f} below gen{best_gen} ({best_win_rate:.3f} / {best_margin:.3f})"
            failed_runs.extend(ev["failures"][:4])

        league_paths.append(str(ckpt_path))
        gen_records.append({
            "generation": gen,
            "stage": "online_selfplay",
            "collect_games": len(rows),
            "collect_total_choices": total_choices,
            "collect_recorded_decisions": recorded,
            "collect_wall_s": round(t_collect, 2),
            "train_wall_s": round(t_train, 2),
            "eval_wall_s": round(t_eval, 2),
            "max_telescope_error": max_err,
            "update_metrics": upd["metrics"],
            "dev_eval_vs_frozen": {k: v for k, v in ev.items() if k != "failures"},
            "promoted": promoted,
            "promotion_reason": reason,
            "checkpoint": meta,
        })
        print(
            f"[gen{gen}:selfplay] collected={total_choices} rec={recorded} eval_wr={ev['win_rate']} "
            f"margin={ev['mean_score_margin']} promoted={promoted} collect={t_collect:.1f}s train={t_train:.1f}s eval={t_eval:.1f}s",
            flush=True,
        )

    # Copy promoted best checkpoint to artifacts/promoted-best-int8.json
    best_bundle_path = ART_DIR / "promoted-best-int8.json"
    best_bundle_path.write_text(Path(best_path).read_text())

    # ── 4. Sealed Held-Out Evaluation (102,850,000+): 4-Variant Comparison ──
    variants = ["general_only", "commander_only", "paired", "no_memory"]
    variant_results: dict[str, Any] = {}
    all_sealed_failures: list[dict[str, Any]] = []

    for vi, var in enumerate(variants):
        t0 = time.time()
        vjobs = make_eval_jobs(
            f"sealed_{var}",
            102_850_000,
            "sealed",
            {"kind": "variant", "modelPath": str(best_bundle_path), "variant": var},
            {"kind": "frozen_rival"},
            games_per_map_per_side=2,
        )
        vrows = run_collect_jobs(vjobs)
        vs = summarize_eval(vrows, lambda r: 0 if "_s0_" in r["id"] else 1)
        max_telescope_err_global = max(max_telescope_err_global, vs["max_telescope_error"])
        all_experience_choices += vs["total_multi_choices"]
        all_experience_games += vs["games"]
        for f in vs["failures"]:
            f["variant"] = var
            all_sealed_failures.append(f)
        variant_results[var] = {k: v for k, v in vs.items() if k != "failures"}
        variant_results[var]["wall_s"] = round(time.time() - t0, 2)
        print(
            f"[sealed:{var}] games={vs['games']} win_rate={vs['win_rate']} "
            f"margin={vs['mean_score_margin']} dt={variant_results[var]['wall_s']}s",
            flush=True,
        )

    # Sealed baseline: paired vs scripted
    t0 = time.time()
    sc_jobs = make_eval_jobs(
        "sealed_vs_scripted",
        102_850_000,
        "sealed",
        {"kind": "variant", "modelPath": str(best_bundle_path), "variant": "paired"},
        {"kind": "scripted"},
        games_per_map_per_side=1,
    )
    sc_rows = run_collect_jobs(sc_jobs)
    sc_eval = summarize_eval(sc_rows, lambda r: 0 if "_s0_" in r["id"] else 1)
    sc_eval_clean = {k: v for k, v in sc_eval.items() if k != "failures"}
    sc_eval_clean["wall_s"] = round(time.time() - t0, 2)
    max_telescope_err_global = max(max_telescope_err_global, sc_eval["max_telescope_error"])
    all_experience_choices += sc_eval["total_multi_choices"]
    all_experience_games += sc_eval["games"]
    print(f"[sealed:paired_vs_scripted] games={sc_eval['games']} win_rate={sc_eval['win_rate']} margin={sc_eval['mean_score_margin']} dt={sc_eval_clean['wall_s']}s", flush=True)

    # Cross-map transfer check on v4_supply_lines (sealed 102,860,000+)
    t0 = time.time()
    tf_jobs = []
    for side in (0, 1):
        tf_jobs.append({
            "id": f"sealed_transfer_supply_s{side}",
            "map": TRANSFER_MAP,
            "seed": 102_860_000 + side,
            "split": "sealed",
            "side0": {"kind": "variant", "modelPath": str(best_bundle_path), "variant": "paired"} if side == 0 else {"kind": "frozen_rival"},
            "side1": {"kind": "frozen_rival"} if side == 0 else {"kind": "variant", "modelPath": str(best_bundle_path), "variant": "paired"},
            "recordSide": side,
        })
    tf_rows = run_collect_jobs(tf_jobs)
    tf_eval = summarize_eval(tf_rows, lambda r: 0 if "_s0_" in r["id"] else 1)
    tf_eval_clean = {k: v for k, v in tf_eval.items() if k != "failures"}
    tf_eval_clean["wall_s"] = round(time.time() - t0, 2)
    max_telescope_err_global = max(max_telescope_err_global, tf_eval["max_telescope_error"])
    all_experience_choices += tf_eval["total_multi_choices"]
    all_experience_games += tf_eval["games"]
    print(f"[sealed:transfer_supply_lines] games={tf_eval['games']} win_rate={tf_eval['win_rate']} margin={tf_eval['mean_score_margin']} dt={tf_eval_clean['wall_s']}s", flush=True)

    total_wall_s = round(time.time() - t_start, 2)
    critic_gen_params = critics["general"].num_params()
    critic_cmd_params = critics["commander"].num_params()

    results = {
        "team": "V4 Build III · Team 10",
        "issue": "#162",
        "base_commit": "1c587ced27ea657899011214b81c74894fd81dfc",
        "seed_partition": {
            "range": [102_000_000, 102_999_999],
            "dev": [102_000_000, 102_849_999],
            "sealed": [102_850_000, 102_999_999],
            "astra_67_69m_untouched": True,
        },
        "architecture": {
            "format": "battlelab-bundle-v2-int8-b64",
            "compatible_with": "packages/simulation-core/src/v3/chain/network.ts",
            "general_hidden": tr.ARMY_H,
            "commander_hidden": tr.COMMAND_H,
            "general_params": gen_params,
            "commander_params": cmd_params,
            "browser_bundle_total_params": gen_params + cmd_params,
            "offline_critic_general_params": critic_gen_params,
            "offline_critic_commander_params": critic_cmd_params,
            "offline_critic_total_params": critic_gen_params + critic_cmd_params,
            "int8_checkpoint_bytes": best_bundle_path.stat().st_size,
        },
        "verification": {
            "bptt_gradcheck_max_rel_err": gradcheck_err,
            "bptt_gradcheck_pass": gradcheck_err < 1e-5,
            "credit_mode": "TeamCredit(side, 'decision')",
            "max_telescope_error": max_telescope_err_global,
            "telescope_pass_lt_1e9": max_telescope_err_global < 1e-9,
        },
        "experience_summary": {
            "total_live_games": all_experience_games,
            "total_live_multi_option_choices": all_experience_choices,
            "train_collect_choices_only": sum(g["collect_total_choices"] for g in gen_records),
            "train_recorded_decisions": sum(g["collect_recorded_decisions"] for g in gen_records),
            "total_wall_s": total_wall_s,
            "baseline_ref_19_choices": 647,
        },
        "stages": {
            "prior_reweight_dev": {k: v for k, v in pr_summary.items() if k != "failures"},
            "generations": gen_records,
            "promoted_generation": best_gen,
            "promoted_checkpoint": "artifacts/promoted-best-int8.json",
        },
        "sealed_eval": {
            "seed_base": 102_850_000,
            "rival": "frozen_rival (neural-v2 weights.json)",
            "variants": variant_results,
            "paired_vs_scripted": sc_eval_clean,
            "transfer_v4_supply_lines_vs_frozen": tf_eval_clean,
        },
        "failure_count_sealed": len(all_sealed_failures),
        "failure_count_rejected_dev": len(failed_runs),
    }

    results["run_mode"] = "matched" if args.match_sampling else "original"
    (output / "alignment.json").write_text(json.dumps(alignment, indent=2, allow_nan=False) + "\n")
    (output / "RESULTS.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")

    # Write FAILURE_CASES.md
    lines = [
        "# Team 10 Failure Cases & Diagnostic Notes",
        "",
        f"- Total wall-clock runtime: **{total_wall_s:.2f}s**",
        f"- Promoted generation: **Gen {best_gen}** (dev win rate vs frozen rival: `{best_win_rate}`, margin: `{best_margin}`)",
        f"- Sealed evaluation failures across 4 variants (48 games): **{len(all_sealed_failures)}**",
        "",
        "## Rejected / Losing Dev Evaluation Games (sample)",
        "",
        "| Game | Map | Seed | Side | Winner | Reason | End Tick | Score Margin |",
        "|---|---|---|---|---|---|---:|---:|",
    ]
    for f in (failed_runs or pr_summary["failures"])[:10]:
        lines.append(
            f"| `{f['id']}` | `{f['map']}` | `{f['seed']}` | {f['candidate_side']} | {f['winner']} | `{f['reason']}` | {f['endTick']} | {f['score_margin']:+.3f} |"
        )
    lines.extend([
        "",
        "## Sealed Evaluation Losses (sample across 4 variants)",
        "",
        "| Variant | Game | Map | Seed | Side | Winner | Reason | End Tick | Score Margin |",
        "|---|---|---|---|---|---|---|---:|---:|",
    ])
    for f in all_sealed_failures[:16]:
        lines.append(
            f"| `{f['variant']}` | `{f['id']}` | `{f['map']}` | `{f['seed']}` | {f['candidate_side']} | {f['winner']} | `{f['reason']}` | {f['endTick']} | {f['score_margin']:+.3f} |"
        )
    lines.append("")
    (output / "FAILURE_CASES.md").write_text("\n".join(lines))
    print(f"[DONE] total_wall={total_wall_s:.2f}s total_choices={all_experience_choices} promoted=gen{best_gen}", flush=True)


if __name__ == "__main__":
    main()
