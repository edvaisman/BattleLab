"""Neon R3-T4/T5 sequence trainer, adapted to portable, checked BattleLab datasets.

Upgrades R2-Team 6's pure-NumPy star-graph GRU trainer with:
  1. Immutable best-val checkpointing (epoch_XX_valNLL_YYYY.npz + SHA-256 manifest;
     never overwrites prior best checkpoints).
  2. Regularization suited for larger networks:
       - Decoupled AdamW weight decay (weights only, never biases)
       - Step-level cosine LR decay with linear warmup
       - Optional masked label smoothing (over legal actions only)
       - Global L2 gradient norm clipping
       - Early-stopping patience tracking val NLL
  3. Temperature-scaled distillation supporting single-teacher and multi-teacher
     soft-target ensembles (prob-average or logit-average) + per-tensor symmetric
     int8 export with SHA-256 checksums.
  4. Finite-difference BPTT gradient verification (--grad-check) in float64.
  5. Epoch wall-clock benchmarking & 25K-row scaling projection (--mode benchmark).
"""
import argparse
import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone

import numpy as np

from model import StarGRUPolicy, _masked_log_softmax, _masked_softmax, param_count


DEFAULT_OUT_DIR = "runs/neon"


def utc_now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def save_int8_ckpt(path, model, source_fp32_sha256=None):
    """Per-tensor symmetric int8 quantization for compact browser/ZIP checkpoints."""
    meta = {
        "H": int(model.H),
        "A": int(model.A),
        "C": int(model.C),
        "G": int(model.G),
        "P": int(model.P),
        "num_params": int(model.num_params()),
        "quant": "per_tensor_sym_int8",
    }
    if source_fp32_sha256:
        meta["source_fp32_sha256"] = source_fp32_sha256
    arrays = {"meta_json": np.array(json.dumps(meta))}
    for k, v in model.params.items():
        scale = float(np.max(np.abs(v))) / 127.0
        if scale == 0.0:
            scale = 1.0
        q = np.clip(np.round(v / scale), -127, 127).astype(np.int8)
        arrays[f"q_{k}"] = q
        arrays[f"s_{k}"] = np.array(scale, dtype=np.float32)
    with open(path, "xb") as f:
        np.savez_compressed(f, **arrays)
    return {
        "file": os.path.basename(path),
        "path": path,
        "bytes": int(os.path.getsize(path)),
        "sha256": sha256_file(path),
    }


def load_fp32_or_int8_checkpoint(path, H, A, C=33, G=40, P=56):
    """Load an FP32 or per-tensor symmetric int8 .npz checkpoint."""
    with np.load(path, allow_pickle=False) as packed:
        d = {k: packed[k] for k in packed.files}
    keys = set(d)
    if "meta_json" in keys and "q_W_g" in keys:
        meta = json.loads(str(d["meta_json"]))
        if (meta["H"], meta["A"], meta["C"], meta["G"], meta["P"]) != (H, A, C, G, P):
            raise ValueError("Teacher dimensions do not match")
        model = StarGRUPolicy(H=H, A=A, C=C, G=G, P=P)
        params = {}
        for k in model.params:
            q, scale = d[f"q_{k}"], d[f"s_{k}"]
            if q.dtype != np.int8 or np.any(q == -128) or scale.ndim != 0 or not 0 < float(scale) <= 1:
                raise ValueError("Invalid int8 teacher tensor " + k)
            params[k] = q.astype(np.float32) * scale.astype(np.float32)
    else:
        model = StarGRUPolicy(H=H, A=A, C=C, G=G, P=P)
        params = {k: d[k] for k in model.params}
    for k, p in model.params.items():
        if p.shape != params[k].shape or not np.isfinite(params[k]).all():
            raise ValueError("Invalid teacher parameter " + k)
    model.load_params(params)
    return model


class ImmutableCheckpointStore:
    """Append-only best-val checkpoint manager with SHA-256 manifest.

    Never overwrites an existing checkpoint file. Fixes Round-1 overwrite traps.
    """

    def __init__(self, ckpt_dir, run_name, run_config=None):
        self.ckpt_dir = ckpt_dir
        self.run_name = run_name
        os.makedirs(self.ckpt_dir, exist_ok=False)
        self.manifest_path = os.path.join(self.ckpt_dir, "manifest.json")
        self.manifest = {
            "schema_version": "r3-t4-immutable-ckpt-manifest-v1",
            "run_name": run_name,
            "created_utc": utc_now_iso(),
            "run_config": run_config or {},
            "best": None,
            "checkpoints": [],
            "exports": [],
        }
        self._write_manifest()

    def _write_manifest(self):
        tmp = self.manifest_path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.manifest, f, indent=2)
        os.replace(tmp, self.manifest_path)

    def _unique_path(self, epoch, val_nll):
        base = f"epoch_{epoch:02d}_valNLL_{val_nll:.4f}.npz"
        path = os.path.join(self.ckpt_dir, base)
        if not os.path.exists(path):
            return path
        # Never overwrite: append monotonic suffix
        idx = 1
        while True:
            cand = os.path.join(self.ckpt_dir, f"epoch_{epoch:02d}_valNLL_{val_nll:.4f}_v{idx}.npz")
            if not os.path.exists(cand):
                return cand
            idx += 1

    def save_best(self, epoch, val_metrics, model):
        val_nll = float(val_metrics["all"]["nll"])
        path = self._unique_path(epoch, val_nll)
        # Exclusive write guarantee via 'xb'
        with open(path, "xb") as f:
            np.savez_compressed(f, **model.params)
        digest = sha256_file(path)
        size = int(os.path.getsize(path))

        for prev in self.manifest["checkpoints"]:
            prev["is_best"] = False

        rec = {
            "epoch": int(epoch),
            "file": os.path.basename(path),
            "path": path,
            "bytes": size,
            "sha256": digest,
            "val_nll": round(val_nll, 6),
            "val_acc": round(float(val_metrics["all"]["acc"]), 6),
            "val_brier": round(float(val_metrics["all"]["brier"]), 6),
            "val_ece": round(float(val_metrics["all"]["ece"]), 6),
            "saved_utc": utc_now_iso(),
            "is_best": True,
        }
        self.manifest["checkpoints"].append(rec)
        self.manifest["best"] = {
            "epoch": rec["epoch"],
            "file": rec["file"],
            "path": rec["path"],
            "sha256": rec["sha256"],
            "val_nll": rec["val_nll"],
            "val_acc": rec["val_acc"],
        }
        self._write_manifest()
        return rec

    def record_export(self, tag, export_info):
        entry = dict(export_info)
        entry["tag"] = tag
        entry["exported_utc"] = utc_now_iso()
        self.manifest["exports"].append(entry)
        self._write_manifest()
        return entry


def validate_rows(d):
    """Check sequence boundaries before any batching, including truncated archives."""
    ids = d["seq_id"]
    n = len(ids)
    for name in ("seq_id", "seq_start", "tick", "game_id", "world_family_id", "side", "slot_id",
                 "is_general", "action", "teacher_id", "map_id", "split_id", "seed", "n_groups", "n_plans"):
        valid_kinds = "iub" if name in ("seq_start", "is_general") else "iu"
        if (d[name].shape != (n,) or d[name].dtype.kind not in valid_kinds
                or np.any(d[name] > 2147483647) or np.any(d[name] < (-1 if name == "slot_id" else 0))):
            raise ValueError("Invalid integer column " + name)
    starts = np.r_[True, ids[:-1] != ids[1:]]
    if not n or len(np.unique(ids)) != starts.sum() or not np.array_equal(starts, d["seq_start"]):
        raise ValueError("Missing, split or repeated sequence")
    if not np.all(d["tick"][1:][~starts[1:]] > d["tick"][:-1][~starts[1:]]):
        raise ValueError("Reviews out of order")
    for name in ("game_id", "world_family_id", "side", "slot_id", "is_general", "teacher_id", "map_id", "split_id", "seed"):
        v = d[name]
        if np.any((v[:-1] != v[1:]) & ~starts[1:]):
            raise ValueError("Mismatched sequence " + name)
    if not np.array_equal(d["slot_id"] == -1, d["is_general"]) or not np.isin(d["side"], [0, 1]).all():
        raise ValueError("Invalid role or side")
    # A slot may be quiet for many reviews. Returning after an idle period
    # does not grant permission to reset memory or reassign the sequence.
    streams = np.stack([d[name][starts] for name in ("game_id", "side", "slot_id")], axis=-1)
    if len(streams) != len(np.unique(streams, axis=0)):
        raise ValueError("Repeated decision stream")
    if set(d["split_id"]) != {0, 1, 2}:
        raise ValueError("Expect nonempty development, validation and held-out splits")
    for key in ("seed", "game_id", "world_family_id"):
        v = d[key]
        if len(np.unique(v)) != sum(len(np.unique(v[d["split_id"] == s])) for s in range(3)):
            raise ValueError("Shared game across splits: " + key)
    if d["context"].shape != (n, 32) or not np.isfinite(d["context"]).all():
        raise ValueError("Invalid context rows")
    for data, mask, count, width in [("groups", "group_mask", "n_groups", 40),
                                      ("plans", "legality_mask", "n_plans", 56)]:
        m = d[mask]
        if m.ndim != 2 or m.shape[0] != n or not np.isin(m, [0, 1]).all():
            raise ValueError("Invalid mask " + mask)
        if d[data].shape != (*m.shape, width) or not np.isfinite(d[data]).all():
            raise ValueError("Invalid rows " + data)
        if not np.array_equal(m.sum(axis=1), d[count]) or np.any(d[count] < (2 if data == "plans" else 1)):
            raise ValueError("Missing or miscounted " + data)
    a, legal = d["action"], d["legality_mask"]
    if np.any(a < 0) or np.any(a >= legal.shape[1]) or not legal[np.arange(n), a].all():
        raise ValueError("Illegal teacher decision")


def load_sequences(data_path, k_max=None, role="both"):
    """Load BattleLab shared_seq_dataset_*.npz strictly grouped by seq_id."""
    if role not in ("both", "general", "commander"):
        raise ValueError("Unknown training role")
    # Exclude teacher memory, future outcomes and reward columns by construction.
    fields = ("seq_id seq_start tick game_id world_family_id side slot_id is_general "
              "action teacher_id map_id split_id seed n_groups n_plans context groups "
              "group_mask plans legality_mask").split()
    with np.load(data_path, allow_pickle=False) as data:
        d = {k: data[k] for k in fields}
    validate_rows(d)
    lm = d["legality_mask"]
    K = int(np.flatnonzero(lm.any(axis=0))[-1]) + 1
    if k_max is not None and k_max < K:
        raise ValueError("Truncating legal choices")
    # Remove only globally inactive padding columns. Do not reorder units or plans.
    M = int(np.flatnonzero(d["group_mask"].any(axis=0))[-1]) + 1

    ctx_raw = d["context"].astype(np.float32)
    is_gen = d["is_general"].astype(np.float32)[:, None]
    ctx = np.concatenate([ctx_raw, is_gen], axis=1)  # (N, 33)

    groups = d["groups"][:, :M].astype(np.float32)
    g_mask = d["group_mask"][:, :M].astype(np.float32)
    plans = d["plans"][:, :K, :].astype(np.float32)
    p_mask = lm[:, :K].astype(np.float32)
    action = d["action"].astype(np.int32)
    split_id = d["split_id"].astype(np.int32)
    seq_id = d["seq_id"].astype(np.int32)
    seq_start = d["seq_start"].astype(np.int32)
    tick = d["tick"].astype(np.int32)
    is_general = d["is_general"].astype(np.int32)
    slot_id = d["slot_id"].astype(np.int32)
    game_id = d["game_id"].astype(np.int32)
    teacher_id = d["teacher_id"].astype(np.int32)

    splits = {0: [], 1: [], 2: []}
    N = len(seq_id)
    starts = np.nonzero(seq_start == 1)[0]
    for i, st in enumerate(starts):
        en = starts[i + 1] if i + 1 < len(starts) else N
        if role != "both" and bool(is_general[st]) != (role == "general"):
            continue
        sp = int(split_id[st])
        splits[sp].append({
            "seq_id": int(seq_id[st]),
            "start": int(st),
            "end": int(en),
            "length": int(en - st),
            "ctx": ctx[st:en],
            "groups": groups[st:en],
            "g_mask": g_mask[st:en],
            "plans": plans[st:en],
            "p_mask": p_mask[st:en],
            "action": action[st:en],
            "is_general": is_general[st:en],
            "slot_id": int(slot_id[st]),
            "game_id": int(game_id[st]),
            "teacher_id": int(teacher_id[st]),
        })

    if any(not seqs for seqs in splits.values()):
        raise ValueError("No examples in one split for this role")
    return splits, K, {
        "rows_before_role_filter": int(N),
        "total_rows": sum(s["length"] for seqs in splits.values() for s in seqs),
        "role": role,
        "games": int(len(np.unique(d["game_id"]))),
        "max_active_groups": int(d["n_groups"].max()),
        "max_legal_options": int(d["n_plans"].max()),
        "dev_rows": int(sum(s["length"] for s in splits[0])),
        "val_rows": int(sum(s["length"] for s in splits[1])),
        "sealed_rows": int(sum(s["length"] for s in splits[2])),
        "dev_seqs": len(splits[0]),
        "val_seqs": len(splits[1]),
        "sealed_seqs": len(splits[2]),
        "K_max": int(K),
        "C": int(ctx.shape[1]),
        "M": int(groups.shape[1]),
        "G": int(groups.shape[2]),
        "P": int(plans.shape[2]),
    }


def make_batches(seqs, batch_size=64, shuffle=False, rng=None):
    """Length-bucketed mini-batches to minimize padding overhead."""
    if shuffle:
        assert rng is not None
        order = sorted(range(len(seqs)), key=lambda i: seqs[i]["length"] + float(rng.uniform(-1.5, 1.5)))
    else:
        order = sorted(range(len(seqs)), key=lambda i: seqs[i]["length"])

    batches = []
    for i in range(0, len(order), batch_size):
        idxs = order[i:i + batch_size]
        bseqs = [seqs[j] for j in idxs]
        B = len(bseqs)
        T = max(s["length"] for s in bseqs)
        C = bseqs[0]["ctx"].shape[1]
        M, G = bseqs[0]["groups"].shape[1], bseqs[0]["groups"].shape[2]
        K, P = bseqs[0]["plans"].shape[1], bseqs[0]["plans"].shape[2]

        ctx = np.zeros((B, T, C), dtype=np.float32)
        groups = np.zeros((B, T, M, G), dtype=np.float32)
        g_mask = np.zeros((B, T, M), dtype=np.float32)
        plans = np.zeros((B, T, K, P), dtype=np.float32)
        p_mask = np.zeros((B, T, K), dtype=np.float32)
        t_mask = np.zeros((B, T), dtype=np.float32)
        action = np.zeros((B, T), dtype=np.int32)
        is_gen = np.zeros((B, T), dtype=np.int32)
        row_ids = np.full((B, T), -1, dtype=np.int32)

        for bi, s in enumerate(bseqs):
            L = s["length"]
            ctx[bi, :L] = s["ctx"]
            groups[bi, :L] = s["groups"]
            g_mask[bi, :L] = s["g_mask"]
            plans[bi, :L] = s["plans"]
            p_mask[bi, :L] = s["p_mask"]
            t_mask[bi, :L] = 1.0
            action[bi, :L] = s["action"]
            is_gen[bi, :L] = s["is_general"]
            row_ids[bi, :L] = np.arange(s["start"], s["end"], dtype=np.int32)

        batches.append((ctx, groups, g_mask, plans, p_mask, t_mask, action, is_gen, row_ids))

    if shuffle:
        rng.shuffle(batches)
    return batches


def compute_ece(conf, correct, n_bins=10):
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = len(conf)
    if n == 0:
        return 0.0
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        m = (conf >= lo) & (conf <= hi) if i == 0 else (conf > lo) & (conf <= hi)
        if np.any(m):
            ece += (m.sum() / n) * abs(float(conf[m].mean()) - float(correct[m].mean()))
    return float(ece)


def evaluate(model, seqs, batch_size=128, memory_mode="enabled", shuffle_seed=999):
    batches = make_batches(seqs, batch_size=batch_size, shuffle=False)
    rng = np.random.default_rng(shuffle_seed)
    nlls, corrects, briers, confs, gens = [], [], [], [], []

    for ctx, groups, g_mask, plans, p_mask, t_mask, action, is_gen, _ in batches:
        logits, _ = model.forward_batch_seq(
            ctx, groups, g_mask, plans, p_mask, t_mask,
            memory_mode=memory_mode, shuffle_rng=rng, return_cache=False,
        )
        logp = _masked_log_softmax(logits, p_mask, axis=-1)
        probs = np.exp(logp) * p_mask
        act_b, act_t = np.nonzero(t_mask > 0.5)
        y = action[act_b, act_t]
        pr = probs[act_b, act_t]
        lp = logp[act_b, act_t]

        nlls.append(-lp[np.arange(len(y)), y])
        pred = np.argmax(np.where(p_mask[act_b, act_t] > 0.5, logits[act_b, act_t], -1e9), axis=-1)
        corrects.append((pred == y).astype(np.float32))
        confs.append(np.max(pr, axis=-1))

        onehot = np.zeros_like(pr)
        onehot[np.arange(len(y)), y] = 1.0
        briers.append(np.sum((pr - onehot) ** 2, axis=-1))
        gens.append(is_gen[act_b, act_t])

    nll = np.concatenate(nlls)
    corr = np.concatenate(corrects)
    brier = np.concatenate(briers)
    conf = np.concatenate(confs)
    gen = np.concatenate(gens)

    def summarize(mask):
        if not mask.any():
            return {"n": 0}
        return {
            "n": int(mask.sum()),
            "nll": float(nll[mask].mean()),
            "acc": float(corr[mask].mean()),
            "brier": float(brier[mask].mean()),
            "ece": compute_ece(conf[mask], corr[mask]),
        }

    return {
        "all": summarize(np.ones(len(nll), dtype=bool)),
        "general": summarize(gen == 1),
        "commander": summarize(gen == 0),
    }


def collect_teacher_logits(model, seqs, batch_size=128):
    """Returns dict row_id -> logits (K,) float32."""
    batches = make_batches(seqs, batch_size=batch_size, shuffle=False)
    out = {}
    for ctx, groups, g_mask, plans, p_mask, t_mask, _, _, row_ids in batches:
        logits, _ = model.forward_batch_seq(
            ctx, groups, g_mask, plans, p_mask, t_mask,
            memory_mode="enabled", return_cache=False,
        )
        act_b, act_t = np.nonzero(t_mask > 0.5)
        for rid, row_lg in zip(row_ids[act_b, act_t], logits[act_b, act_t]):
            out[int(rid)] = row_lg.astype(np.float32)
    return out


def compute_loss_and_dlogits(
    lg_a,
    pm_a,
    y_a,
    label_smoothing=0.0,
    teacher_logits_list=None,
    teacher_weights=None,
    kd_temp=2.0,
    kd_alpha=0.7,
    ens_mode="prob",
):
    """Compute (loss, dlogits) for active rows (n_act, K).

    Supports:
      - Masked hard-label cross-entropy with optional label smoothing over legal actions.
      - Single-teacher or multi-teacher temperature-scaled KL distillation:
          loss = kd_alpha * T^2 * KL(p_teacher_T || p_student_T) + (1 - kd_alpha) * CE
        ens_mode='prob': weighted average of temperature-scaled teacher probabilities.
        ens_mode='logit': weighted average of raw teacher logits before softmax at T.
    """
    dt = lg_a.dtype
    n_act, K = lg_a.shape
    if (not n_act or pm_a.shape != (n_act, K) or y_a.shape != (n_act,)
            or y_a.dtype.kind not in "iu" or np.any(y_a < 0) or np.any(y_a >= K)
            or not pm_a[np.arange(n_act), y_a].all()
            or not 0 <= label_smoothing <= 1 or not 0 <= kd_alpha <= 1 or not kd_temp > 0
            or not np.isfinite(kd_temp) or not np.isfinite(lg_a).all()):
        raise ValueError("Invalid masked target, logits or temperature")
    if teacher_logits_list is not None and any(
            t.shape != lg_a.shape or not np.isfinite(t).all() for t in teacher_logits_list):
        raise ValueError("Invalid teacher logits")
    logp = _masked_log_softmax(lg_a, pm_a, axis=-1)
    probs = np.exp(logp) * pm_a

    if label_smoothing > 0.0:
        n_legal = np.maximum(np.sum(pm_a, axis=-1, keepdims=True), 1.0)
        unif = pm_a / n_legal
        y_target = np.zeros_like(pm_a)
        y_target[np.arange(n_act), y_a] = 1.0
        y_target = (1.0 - label_smoothing) * y_target + label_smoothing * unif
        ce_loss = -np.sum(y_target * logp * pm_a) / n_act
        dlg_ce = (probs - y_target) * pm_a / n_act
    else:
        ce_loss = -np.sum(logp[np.arange(n_act), y_a]) / n_act
        dlg_ce = probs.copy()
        dlg_ce[np.arange(n_act), y_a] -= 1.0
        dlg_ce = (dlg_ce * pm_a) / n_act

    if teacher_logits_list is not None and len(teacher_logits_list) > 0:
        m = len(teacher_logits_list)
        if teacher_weights is None:
            w = np.full(m, 1.0 / m, dtype=dt)
        else:
            w = np.asarray(teacher_weights, dtype=dt)
        if len(w) != m or not np.all(np.isfinite(w) & (w > 0)):
            raise ValueError("Invalid teacher weights")
        w = w / np.sum(w)

        if ens_mode == "logit":
            t_lg = sum(w[i] * teacher_logits_list[i] for i in range(m))
            t_probs = _masked_softmax(t_lg / kd_temp, pm_a, axis=-1)
        elif ens_mode == "prob":
            t_probs = sum(w[i] * _masked_softmax(teacher_logits_list[i] / kd_temp, pm_a, axis=-1) for i in range(m))
            t_probs = t_probs * pm_a
            t_probs = t_probs / np.maximum(np.sum(t_probs, axis=-1, keepdims=True), 1e-12)
        else:
            raise ValueError(f"Unknown ens_mode: {ens_mode}")

        t_logp = np.log(np.maximum(t_probs, 1e-12)) * pm_a
        s_logp = _masked_log_softmax(lg_a / kd_temp, pm_a, axis=-1)
        s_probs = np.exp(s_logp) * pm_a

        kl_loss = np.sum(t_probs * (t_logp - s_logp) * pm_a) / n_act * (kd_temp ** 2)
        loss = kd_alpha * kl_loss + (1.0 - kd_alpha) * ce_loss
        d_kl = (s_probs - t_probs) * pm_a * (kd_temp / n_act)
        dlg_a = kd_alpha * d_kl + (1.0 - kd_alpha) * dlg_ce
    else:
        loss = ce_loss
        dlg_a = dlg_ce

    return float(loss), dlg_a.astype(dt, copy=False)


class AdamW:
    """Decoupled AdamW optimizer (weight decay applied directly to W_* parameters)."""

    def __init__(self, params, lr=1e-3, beta1=0.9, beta2=0.999, eps=1e-8, wd=1e-2):
        self.lr = float(lr)
        self.beta1 = float(beta1)
        self.beta2 = float(beta2)
        self.eps = float(eps)
        self.wd = float(wd)
        self.t = 0
        self.m = {k: np.zeros_like(v) for k, v in params.items()}
        self.v = {k: np.zeros_like(v) for k, v in params.items()}

    def step(self, params, grads, clip_norm=1.0):
        self.t += 1
        sq = sum(float(np.sum(g * g)) for g in grads.values())
        norm = float(np.sqrt(sq))
        scale = min(1.0, clip_norm / (norm + 1e-8)) if clip_norm and clip_norm > 0 else 1.0

        bc1 = 1.0 - self.beta1 ** self.t
        bc2 = 1.0 - self.beta2 ** self.t
        step_size = self.lr * np.sqrt(bc2) / bc1

        for k in params:
            g = grads[k] * scale
            if self.wd > 0.0 and k.startswith("W_"):
                params[k] -= self.lr * self.wd * params[k]
            self.m[k] = self.beta1 * self.m[k] + (1.0 - self.beta1) * g
            self.v[k] = self.beta2 * self.v[k] + (1.0 - self.beta2) * (g * g)
            params[k] -= step_size * self.m[k] / (np.sqrt(self.v[k]) + self.eps)

        return norm


def cosine_warmup_lr(step, total_steps, base_lr, warmup_steps, min_lr_ratio=0.05):
    """Step-level linear warmup followed by cosine decay."""
    if total_steps <= 0:
        return base_lr
    if warmup_steps > 0 and step < warmup_steps:
        return base_lr * float(step + 1) / float(warmup_steps)
    denom = max(total_steps - warmup_steps, 1)
    progress = min(max(float(step - warmup_steps) / float(denom), 0.0), 1.0)
    cosine = 0.5 * (1.0 + np.cos(np.pi * progress))
    return float(base_lr * (min_lr_ratio + (1.0 - min_lr_ratio) * cosine))


def train_model(
    name,
    H,
    A,
    dev_seqs,
    val_seqs,
    out_dir=DEFAULT_OUT_DIR,
    epochs=25,
    batch_size=64,
    lr=1.0e-3,
    min_lr_ratio=0.05,
    warmup_epochs=2.0,
    wd=2.0e-2,
    label_smoothing=0.0,
    clip_norm=1.0,
    patience=8,
    min_delta=1e-4,
    seed=42,
    teacher_logits_maps=None,
    teacher_weights=None,
    kd_temp=2.0,
    kd_alpha=0.7,
    ens_mode="prob",
    save_ckpts=True,
    save_int8=True,
    C=33,
    G=40,
    P=56,
    verbose=True,
):
    model = StarGRUPolicy(H=H, A=A, C=C, G=G, P=P, seed=seed)
    opt = AdamW(model.params, lr=lr, wd=wd)
    rng = np.random.default_rng(seed + 1000)

    # Pre-compute total steps for cosine warmup schedule
    steps_per_epoch = max(1, (len(dev_seqs) + batch_size - 1) // batch_size)
    total_steps = steps_per_epoch * epochs
    warmup_steps = int(round(warmup_epochs * steps_per_epoch))

    ckpt_store = None
    if save_ckpts:
        ckpt_dir = os.path.join(out_dir, "checkpoints", name)
        ckpt_store = ImmutableCheckpointStore(
            ckpt_dir,
            run_name=name,
            run_config={
                "H": H, "A": A, "params": model.num_params(),
                "epochs": epochs, "batch_size": batch_size,
                "lr": lr, "min_lr_ratio": min_lr_ratio,
                "warmup_epochs": warmup_epochs, "wd": wd,
                "label_smoothing": label_smoothing, "clip_norm": clip_norm,
                "patience": patience, "min_delta": min_delta, "seed": seed,
                "kd_temp": kd_temp if teacher_logits_maps else None,
                "kd_alpha": kd_alpha if teacher_logits_maps else None,
                "ens_mode": ens_mode if teacher_logits_maps else None,
                "n_teachers": len(teacher_logits_maps) if teacher_logits_maps else 0,
            },
        )

    best_val_nll = float("inf")
    best_params = None
    best_epoch = 0
    best_ckpt_rec = None
    epochs_no_improve = 0
    stopped_early = False
    history = []
    global_step = 0
    t_start = time.perf_counter()

    for ep in range(1, epochs + 1):
        ep_t0 = time.perf_counter()
        batches = make_batches(dev_seqs, batch_size=batch_size, shuffle=True, rng=rng)
        ep_loss = 0.0
        ep_rows = 0
        grad_norms = []
        last_lr = opt.lr

        for ctx, groups, g_mask, plans, p_mask, t_mask, action, _, row_ids in batches:
            cur_lr = cosine_warmup_lr(global_step, total_steps, lr, warmup_steps, min_lr_ratio)
            opt.lr = cur_lr
            last_lr = cur_lr

            logits, _, cache = model.forward_batch_seq(
                ctx, groups, g_mask, plans, p_mask, t_mask,
                memory_mode="enabled", return_cache=True,
            )
            act_b, act_t = np.nonzero(t_mask > 0.5)
            n_act = len(act_b)
            pm_a = p_mask[act_b, act_t]
            lg_a = logits[act_b, act_t]
            y_a = action[act_b, act_t]

            t_list = None
            if teacher_logits_maps:
                rids = row_ids[act_b, act_t]
                t_list = [
                    np.stack([t_map[int(rid)] for rid in rids], axis=0)
                    for t_map in teacher_logits_maps
                ]

            loss, dlg_a = compute_loss_and_dlogits(
                lg_a, pm_a, y_a,
                label_smoothing=label_smoothing,
                teacher_logits_list=t_list,
                teacher_weights=teacher_weights,
                kd_temp=kd_temp,
                kd_alpha=kd_alpha,
                ens_mode=ens_mode,
            )

            dlogits = np.zeros_like(logits)
            dlogits[act_b, act_t] = dlg_a
            grads = model.backward_batch_seq(dlogits, cache)
            gnorm = opt.step(model.params, grads, clip_norm=clip_norm)
            grad_norms.append(gnorm)

            ep_loss += loss * n_act
            ep_rows += n_act
            global_step += 1

        ep_s = time.perf_counter() - ep_t0
        elapsed = time.perf_counter() - t_start
        val_m = evaluate(model, val_seqs, memory_mode="enabled")
        val_nll = val_m["all"]["nll"]
        val_acc = val_m["all"]["acc"]

        rec = {
            "epoch": ep,
            "epoch_s": round(ep_s, 3),
            "elapsed_s": round(elapsed, 2),
            "lr": float(f"{last_lr:.6g}"),
            "grad_norm_mean": round(float(np.mean(grad_norms)), 4),
            "grad_norm_max": round(float(np.max(grad_norms)), 4),
            "train_loss": round(ep_loss / max(ep_rows, 1), 5),
            "val_nll": round(val_nll, 5),
            "val_acc": round(val_acc, 5),
            "val_brier": round(val_m["all"]["brier"], 5),
            "val_ece": round(val_m["all"]["ece"], 5),
        }

        improved = val_nll < (best_val_nll - min_delta)
        strict_best = val_nll < best_val_nll
        if strict_best:
            best_val_nll = val_nll
            best_params = model.clone_params()
            best_epoch = ep
            if ckpt_store is not None:
                best_ckpt_rec = ckpt_store.save_best(ep, val_m, model)
                rec["saved_ckpt"] = best_ckpt_rec["file"]

        if improved:
            epochs_no_improve = 0
        else:
            epochs_no_improve += 1

        history.append(rec)
        if verbose:
            mark = " *BEST*" if strict_best else ""
            print(
                f"[{name}] ep={ep:2d}/{epochs}  dt={ep_s:5.1f}s  t={elapsed:6.1f}s  "
                f"lr={last_lr:.2e}  loss={rec['train_loss']:.4f}  val_nll={val_nll:.4f}  "
                f"val_acc={val_acc:.4f}  gn={rec['grad_norm_mean']:.2f}{mark}",
                flush=True,
            )

        if patience > 0 and epochs_no_improve >= patience:
            stopped_early = True
            if verbose:
                print(
                    f"[{name}] Early stopping at epoch {ep} "
                    f"(no improvement >= {min_delta} for {patience} epochs; best ep={best_epoch} val_nll={best_val_nll:.5f})",
                    flush=True,
                )
            break

    total_time = time.perf_counter() - t_start
    if best_params is not None:
        model.load_params(best_params)

    int8_rec = None
    if save_ckpts and save_int8 and ckpt_store is not None:
        int8_path = os.path.join(ckpt_store.ckpt_dir, f"{name}_best_ep{best_epoch:02d}_int8.npz")
        src_sha = best_ckpt_rec["sha256"] if best_ckpt_rec else None
        int8_info = save_int8_ckpt(int8_path, model, source_fp32_sha256=src_sha)
        int8_rec = ckpt_store.record_export("best_int8", int8_info)

    return model, {
        "name": name,
        "H": H,
        "A": A,
        "params": model.num_params(),
        "epochs_configured": epochs,
        "epochs_ran": len(history),
        "stopped_early": stopped_early,
        "batch_size": batch_size,
        "lr": lr,
        "min_lr_ratio": min_lr_ratio,
        "warmup_epochs": warmup_epochs,
        "wd": wd,
        "label_smoothing": label_smoothing,
        "clip_norm": clip_norm,
        "patience": patience,
        "seed": seed,
        "best_epoch": best_epoch,
        "best_val_nll": round(best_val_nll, 5),
        "total_time_s": round(total_time, 2),
        "mean_epoch_s": round(float(np.mean([h["epoch_s"] for h in history])), 3),
        "best_checkpoint": best_ckpt_rec,
        "int8_export": int8_rec,
        "history": history,
    }


def benchmark_latency_ms(model, seqs, n_iters=500):
    rows = []
    for s in seqs:
        for i in range(s["length"]):
            rows.append((s["ctx"][i], s["groups"][i], s["g_mask"][i], s["plans"][i], s["p_mask"][i]))
            if len(rows) >= 50:
                break
        if len(rows) >= 50:
            break
    h = np.zeros(model.H, dtype=np.float32)
    for i in range(20):
        c, g, gm, p, pm = rows[i % len(rows)]
        _, h = model.predict_single(c, g, gm, p, pm, h)
    times = []
    for i in range(n_iters):
        c, g, gm, p, pm = rows[i % len(rows)]
        t0 = time.perf_counter()
        _, h = model.predict_single(c, g, gm, p, pm, h)
        times.append((time.perf_counter() - t0) * 1000.0)
    arr = np.array(times)
    return {
        "median_ms": round(float(np.median(arr)), 4),
        "mean_ms": round(float(np.mean(arr)), 4),
        "p95_ms": round(float(np.percentile(arr, 95)), 4),
    }


def run_memory_controls(model, seqs, shuffle_seed=1337):
    m_en = evaluate(model, seqs, memory_mode="enabled")
    m_rs = evaluate(model, seqs, memory_mode="reset")
    m_sh = evaluate(model, seqs, memory_mode="shuffled", shuffle_seed=shuffle_seed)
    return {
        "enabled": m_en,
        "reset": m_rs,
        "shuffled": m_sh,
        "delta_en_minus_reset": {
            "nll": round(m_en["all"]["nll"] - m_rs["all"]["nll"], 5),
            "acc": round(m_en["all"]["acc"] - m_rs["all"]["acc"], 5),
        },
        "delta_en_minus_shuffled": {
            "nll": round(m_en["all"]["nll"] - m_sh["all"]["nll"], 5),
            "acc": round(m_en["all"]["acc"] - m_sh["all"]["acc"], 5),
        },
    }


def run_grad_check(seed=123, eps=1e-6, samples_per_tensor=6):
    """Central finite-difference BPTT gradient check in float64.

    Tests BOTH:
      1. Hard-label CE with masked label smoothing (0.05)
      2. Multi-teacher temperature-scaled KD (T=2.0, alpha=0.7) + smoothed CE
    """
    rng = np.random.default_rng(seed)
    H, A, C, M, G, K, P = 8, 12, 33, 6, 40, 7, 56
    B, T = 3, 5

    model = StarGRUPolicy(H=H, A=A, C=C, G=G, P=P, seed=seed)
    for k in model.params:
        model.params[k] = model.params[k].astype(np.float64)

    ctx = rng.normal(0, 0.5, size=(B, T, C))
    groups = rng.normal(0, 0.5, size=(B, T, M, G))
    g_mask = (rng.uniform(size=(B, T, M)) > 0.3).astype(np.float64)
    g_mask[:, :, 0] = 1.0  # ensure >= 1 legal group
    plans = rng.normal(0, 0.5, size=(B, T, K, P))
    p_mask = (rng.uniform(size=(B, T, K)) > 0.3).astype(np.float64)
    p_mask[:, :, 0] = 1.0  # ensure >= 1 legal plan
    # Variable-length padded sequences including internal mask gap
    t_mask = np.array([
        [1, 1, 1, 1, 1],
        [1, 1, 1, 0, 0],
        [1, 0, 1, 1, 0],
    ], dtype=np.float64)
    action = np.zeros((B, T), dtype=np.int32)
    for b in range(B):
        for t in range(T):
            legal = np.nonzero(p_mask[b, t] > 0.5)[0]
            action[b, t] = int(rng.choice(legal))

    act_b, act_t = np.nonzero(t_mask > 0.5)
    n_act = len(act_b)
    pm_a = p_mask[act_b, act_t]
    y_a = action[act_b, act_t]

    # Two synthetic teacher logit sets for multi-teacher KD check
    t1 = rng.normal(0, 1.0, size=(n_act, K))
    t2 = rng.normal(0, 1.0, size=(n_act, K))

    cases = [
        ("ce_label_smooth_0.05", dict(label_smoothing=0.05, teacher_logits_list=None)),
        ("kd_multi_teacher_prob_T2_a0.7_ls0.05", dict(
            label_smoothing=0.05,
            teacher_logits_list=[t1, t2],
            teacher_weights=[0.6, 0.4],
            kd_temp=2.0,
            kd_alpha=0.7,
            ens_mode="prob",
        )),
        ("kd_multi_teacher_logit_T2_a0.7_ls0.0", dict(
            label_smoothing=0.0,
            teacher_logits_list=[t1, t2],
            teacher_weights=[0.5, 0.5],
            kd_temp=2.0,
            kd_alpha=0.7,
            ens_mode="logit",
        )),
    ]

    report = {}
    overall_max_abs = 0.0
    overall_max_rel = 0.0

    for case_name, loss_kw in cases:
        logits, _, cache = model.forward_batch_seq(
            ctx, groups, g_mask, plans, p_mask, t_mask,
            memory_mode="enabled", return_cache=True,
        )
        loss0, dlg_a = compute_loss_and_dlogits(logits[act_b, act_t], pm_a, y_a, **loss_kw)
        dlogits = np.zeros_like(logits)
        dlogits[act_b, act_t] = dlg_a
        grads = model.backward_batch_seq(dlogits, cache)

        per_tensor = {}
        case_max_abs = 0.0
        case_max_rel = 0.0
        for k, param in model.params.items():
            flat = param.ravel()
            g_flat = grads[k].ravel()
            n_pick = min(samples_per_tensor, len(flat))
            idxs = rng.choice(len(flat), size=n_pick, replace=False)
            t_abs = 0.0
            t_rel = 0.0
            for idx in idxs:
                orig = flat[idx]
                flat[idx] = orig + eps
                lp, _ = model.forward_batch_seq(ctx, groups, g_mask, plans, p_mask, t_mask)
                loss_p, _ = compute_loss_and_dlogits(lp[act_b, act_t], pm_a, y_a, **loss_kw)

                flat[idx] = orig - eps
                lm, _ = model.forward_batch_seq(ctx, groups, g_mask, plans, p_mask, t_mask)
                loss_m, _ = compute_loss_and_dlogits(lm[act_b, act_t], pm_a, y_a, **loss_kw)

                flat[idx] = orig
                num_g = (loss_p - loss_m) / (2.0 * eps)
                ana_g = float(g_flat[idx])
                abs_err = abs(ana_g - num_g)
                rel_err = abs_err / max(abs(ana_g), abs(num_g), 1e-8)
                t_abs = max(t_abs, abs_err)
                t_rel = max(t_rel, rel_err)
            per_tensor[k] = {"max_abs": round(t_abs, 12), "max_rel": round(t_rel, 10)}
            case_max_abs = max(case_max_abs, t_abs)
            case_max_rel = max(case_max_rel, t_rel)

        overall_max_abs = max(overall_max_abs, case_max_abs)
        overall_max_rel = max(overall_max_rel, case_max_rel)
        report[case_name] = {
            "loss": round(loss0, 6),
            "max_abs_err": float(f"{case_max_abs:.3e}"),
            "max_rel_err": float(f"{case_max_rel:.3e}"),
            "passed": bool(case_max_abs < 1e-6 or case_max_rel < 1e-5),
            "per_tensor": per_tensor,
        }

    return {
        "eps": eps,
        "dtype": "float64",
        "overall_max_abs_err": float(f"{overall_max_abs:.3e}"),
        "overall_max_rel_err": float(f"{overall_max_rel:.3e}"),
        "all_passed": all(v["passed"] for v in report.values()),
        "cases": report,
    }


def parse_teacher_spec(spec):
    """Parse 'path:H:A[:weight]' into dict."""
    parts = spec.split(":")
    if len(parts) not in (3, 4):
        raise ValueError(f"Invalid teacher spec '{spec}', expected path:H:A[:weight]")
    return {
        "path": parts[0],
        "H": int(parts[1]),
        "A": int(parts[2]),
        "weight": float(parts[3]) if len(parts) == 4 else 1.0,
    }


def main():
    ap = argparse.ArgumentParser(description="R3-T4 Regularized Big-Net Sequence Trainer v2")
    ap.add_argument("--mode", choices=["train", "distill", "benchmark", "grad_check"], default="train")
    ap.add_argument("--data", help="Path to a complete sequence dataset (.npz)")
    ap.add_argument("--role", choices=["general", "commander", "both"], default="both")
    ap.add_argument("--out-dir", default=DEFAULT_OUT_DIR)
    ap.add_argument("--name", default="run")
    ap.add_argument("--H", type=int, default=260)
    ap.add_argument("--A", type=int, default=520)
    ap.add_argument("--epochs", type=int, default=25)
    ap.add_argument("--batch-size", type=int, default=64)
    ap.add_argument("--lr", type=float, default=1.0e-3)
    ap.add_argument("--min-lr-ratio", type=float, default=0.05)
    ap.add_argument("--warmup-epochs", type=float, default=2.0)
    ap.add_argument("--wd", type=float, default=2.0e-2)
    ap.add_argument("--label-smoothing", type=float, default=0.0)
    ap.add_argument("--clip-norm", type=float, default=1.0)
    ap.add_argument("--patience", type=int, default=8)
    ap.add_argument("--min-delta", type=float, default=1e-4)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--teachers", default="", help="Comma-separated path:H:A[:weight]")
    ap.add_argument("--kd-temp", type=float, default=2.0)
    ap.add_argument("--kd-alpha", type=float, default=0.7)
    ap.add_argument("--ens-mode", choices=["prob", "logit"], default="prob")
    ap.add_argument("--eval-sealed", action="store_true")
    ap.add_argument("--mem-controls", action="store_true")
    ap.add_argument("--bench-latency", action="store_true")
    ap.add_argument("--no-int8", action="store_true")
    ap.add_argument("--summary-json", default="")
    args = ap.parse_args()

    if args.mode == "grad_check":
        res = run_grad_check()
        print(json.dumps(res, indent=2))
        assert res["all_passed"], "Gradient check FAILED!"
        return

    if not args.data or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]*", args.name):
        ap.error("Supply --data and a simple run name")
    if min(args.H, args.A, args.epochs, args.batch_size) <= 0 or args.lr <= 0 or args.kd_temp <= 0:
        ap.error("Expected positive dimensions, epochs, batch size, learning rate and temperature")
    if not 0 <= args.kd_alpha <= 1 or not 0 <= args.label_smoothing < 1:
        ap.error("Invalid distillation or smoothing fraction")
    splits, K, meta = load_sequences(args.data, role=args.role)
    dev_seqs, val_seqs, sealed_seqs = splits[0], splits[1], splits[2]
    print(
        f"Loaded {args.data}: dev={meta['dev_seqs']} seqs ({meta['dev_rows']} rows), "
        f"val={meta['val_seqs']} seqs ({meta['val_rows']} rows), "
        f"sealed={meta['sealed_seqs']} seqs ({meta['sealed_rows']} rows), K={K}",
        flush=True,
    )

    if args.mode == "benchmark":
        target_rows = 25000.0
        scale_25k = target_rows / max(meta["dev_rows"], 1)
        bench = {}
        for label, H, A, lr in [
            ("med_233k", 118, 236, 1.2e-3),
            ("large_1m", 260, 520, 8.0e-4),
            ("xlarge_2m", 360, 720, 6.0e-4),
        ]:
            _, info = train_model(
                f"bench_{label}", H, A, dev_seqs, val_seqs,
                out_dir=args.out_dir, epochs=1, batch_size=args.batch_size,
                lr=lr, wd=args.wd, warmup_epochs=0.0, patience=0,
                save_ckpts=False, C=meta["C"], G=meta["G"], P=meta["P"], verbose=True,
            )
            ep_s = info["mean_epoch_s"]
            bench[label] = {
                "H": H, "A": A, "params": info["params"],
                "v1_dev_rows": meta["dev_rows"],
                "v1_epoch_s": round(ep_s, 3),
                "est_25k_dev_epoch_s": round(ep_s * scale_25k, 2),
                "est_25k_30ep_min": round(ep_s * scale_25k * 30.0 / 60.0, 1),
            }
        print(json.dumps(bench, indent=2))
        if args.summary_json:
            with open(args.summary_json, "x") as f:
                json.dump(bench, f, indent=2)
        return

    teacher_maps = None
    teacher_weights = None
    teacher_info = []
    if args.mode == "distill":
        if not args.teachers.strip():
            raise ValueError("--teachers is required for --mode distill")
        specs = [parse_teacher_spec(s.strip()) for s in args.teachers.split(",") if s.strip()]
        teacher_maps = []
        teacher_weights = []
        for sp in specs:
            tm = load_fp32_or_int8_checkpoint(sp["path"], sp["H"], sp["A"], C=meta["C"], G=meta["G"], P=meta["P"])
            print(f"Collecting teacher logits from {sp['path']} ({tm.num_params():,} params, w={sp['weight']})", flush=True)
            teacher_maps.append(collect_teacher_logits(tm, dev_seqs, batch_size=128))
            teacher_weights.append(sp["weight"])
            teacher_info.append({
                "path": sp["path"], "H": sp["H"], "A": sp["A"],
                "params": tm.num_params(), "weight": sp["weight"],
                "sha256": sha256_file(sp["path"]),
            })

    model, info = train_model(
        args.name, args.H, args.A, dev_seqs, val_seqs,
        out_dir=args.out_dir,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        min_lr_ratio=args.min_lr_ratio,
        warmup_epochs=args.warmup_epochs,
        wd=args.wd,
        label_smoothing=args.label_smoothing,
        clip_norm=args.clip_norm,
        patience=args.patience,
        min_delta=args.min_delta,
        seed=args.seed,
        teacher_logits_maps=teacher_maps,
        teacher_weights=teacher_weights,
        kd_temp=args.kd_temp,
        kd_alpha=args.kd_alpha,
        ens_mode=args.ens_mode,
        save_ckpts=True,
        save_int8=not args.no_int8,
        C=meta["C"], G=meta["G"], P=meta["P"],
        verbose=True,
    )
    info["dataset"] = {"path": args.data, "sha256": sha256_file(args.data), **meta}
    if teacher_info:
        info["teachers"] = teacher_info
    info["eval_dev"] = evaluate(model, dev_seqs, memory_mode="enabled")
    info["eval_val"] = evaluate(model, val_seqs, memory_mode="enabled")
    if args.eval_sealed:
        info["eval_sealed"] = evaluate(model, sealed_seqs, memory_mode="enabled")
    if args.mem_controls:
        info["memory_controls"] = {
            "val": run_memory_controls(model, val_seqs),
            **({"sealed": run_memory_controls(model, sealed_seqs)} if args.eval_sealed else {}),
        }
    if args.bench_latency:
        info["latency_ms"] = benchmark_latency_ms(model, val_seqs, n_iters=500)

    print(
        f"[{args.name}] DONE best_ep={info['best_epoch']}/{info['epochs_ran']} "
        f"val_nll={info['eval_val']['all']['nll']:.5f} val_acc={info['eval_val']['all']['acc']:.4f}"
        + (f" sealed_nll={info['eval_sealed']['all']['nll']:.5f} sealed_acc={info['eval_sealed']['all']['acc']:.4f}" if args.eval_sealed else ""),
        flush=True,
    )

    out_json = args.summary_json or os.path.join(args.out_dir, f"{args.name}_summary.json")
    os.makedirs(os.path.dirname(out_json) or ".", exist_ok=True)
    with open(out_json, "x") as f:
        json.dump(info, f, indent=2, allow_nan=False)
    print(f"Saved {out_json}", flush=True)


if __name__ == "__main__":
    main()
