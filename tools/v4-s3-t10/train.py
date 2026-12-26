"""
Pure-NumPy trainer for V4 Build III · Team 10 (Real Self-Play Beyond Imitation).

Exact architecture compatibility with:
  packages/simulation-core/src/v3/chain/network.ts (Bundle v2)
    - CONTEXT = 32, GROUP = 40, PLAN = 56
    - general:   H = 40 (32,243 params)
    - commander: H = 24 (13,587 params)
    - total:     45,830 params (packed per-tensor symmetric int8 ~46 KB raw)

Includes:
  - Exact analytic BPTT backward pass (verified via finite-difference --gradcheck)
  - Separate general and commander value critics (return + win-prob heads)
  - Adam optimizer with gradient clipping
  - Imitation warm-start (cross-entropy)
  - PPO-clipped actor-critic self-play update with discounted returns and KL anchor
  - Int8 symmetric packing/unpacking compatible with tools/v4-s3-t10/bundle.ts
"""
from __future__ import annotations

import base64
import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

CONTEXT = 32
GROUP = 40
PLAN = 56
ARMY_H = 40
COMMAND_H = 24

LAYER_ORDER = (
    "group",
    "groupGate",
    "plan",
    "planGate",
    "input",
    "recurrent",
    "actor",
    "logit",
)


def layer_dims(h: int) -> dict[str, tuple[int, int]]:
    return {
        "group": (GROUP, h),
        "groupGate": (h, 1),
        "plan": (PLAN, h),
        "planGate": (h, 1),
        "input": (CONTEXT + 2 * h, 3 * h),
        "recurrent": (h, 3 * h),
        "actor": (3 * h, 2 * h),
        "logit": (2 * h, 1),
    }


def param_count(h: int) -> int:
    return sum((n + 1) * m for n, m in layer_dims(h).values())


def sigmoid(x: np.ndarray) -> np.ndarray:
    x_clip = np.clip(x, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-x_clip))


def softmax(x: np.ndarray) -> np.ndarray:
    z = x - np.max(x)
    e = np.exp(np.clip(z, -40.0, 0.0))
    return e / np.sum(e)


def unpack_linear(flat: np.ndarray, n_in: int, n_out: int) -> tuple[np.ndarray, np.ndarray]:
    """Matches TS linear(w, x, n): row-major (n_out, n_in) followed by bias (n_out,)."""
    w = flat[: n_out * n_in].reshape(n_out, n_in)
    b = flat[n_out * n_in :]
    return w, b


def load_bundle_json(path: str | Path) -> dict[str, dict[str, np.ndarray]]:
    raw = json.loads(Path(path).read_text())
    if raw.get("format") == "battlelab-bundle-v2-int8-b64":
        return unpack_bundle_int8(raw)
    assert raw.get("version") == 2, f"Unsupported bundle version: {raw.get('version')}"
    out: dict[str, dict[str, np.ndarray]] = {}
    for role, h in (("general", ARMY_H), ("commander", COMMAND_H)):
        dims = layer_dims(h)
        out[role] = {}
        for name in LAYER_ORDER:
            arr = np.asarray(raw[role][name], dtype=np.float64)
            n_in, n_out = dims[name]
            assert arr.shape == ((n_in + 1) * n_out,), f"Bad shape for {role}.{name}"
            out[role][name] = arr.copy()
    return out


def pack_bundle_int8(
    bundle: dict[str, dict[str, np.ndarray]],
    generation: int = 0,
    stage: str = "selfplay",
) -> dict[str, Any]:
    buf = bytearray()
    tensors: dict[str, dict[str, dict[str, Any]]] = {"general": {}, "commander": {}}
    offset = 0
    counts: dict[str, int] = {}
    for role, h in (("general", ARMY_H), ("commander", COMMAND_H)):
        role_params = 0
        for name in LAYER_ORDER:
            arr = np.asarray(bundle[role][name], dtype=np.float64)
            max_abs = float(np.max(np.abs(arr))) if arr.size else 0.0
            scale = max_abs / 127.0 if max_abs > 0.0 else 1e-6
            q = np.clip(np.round(arr / scale), -127, 127).astype(np.int8)
            buf.extend(q.tobytes())
            tensors[role][name] = {
                "offset": offset,
                "length": int(arr.size),
                "scale": float(scale),
            }
            offset += int(arr.size)
            role_params += int(arr.size)
        counts[role] = role_params
    return {
        "format": "battlelab-bundle-v2-int8-b64",
        "meta": {
            "version": 2,
            "generalHidden": ARMY_H,
            "commanderHidden": COMMAND_H,
            "generalParams": counts["general"],
            "commanderParams": counts["commander"],
            "totalParams": counts["general"] + counts["commander"],
            "quant": "per_tensor_sym_int8",
            "generation": generation,
            "stage": stage,
        },
        "tensors": tensors,
        "totalBytes": offset,
        "weightsB64": base64.b64encode(bytes(buf)).decode("ascii"),
    }


def unpack_bundle_int8(packed: dict[str, Any]) -> dict[str, dict[str, np.ndarray]]:
    assert packed.get("format") == "battlelab-bundle-v2-int8-b64"
    raw_bytes = np.frombuffer(base64.b64decode(packed["weightsB64"]), dtype=np.int8)
    assert raw_bytes.size == packed["totalBytes"]
    out: dict[str, dict[str, np.ndarray]] = {}
    for role in ("general", "commander"):
        out[role] = {}
        for name in LAYER_ORDER:
            meta = packed["tensors"][role][name]
            off, length, scale = meta["offset"], meta["length"], meta["scale"]
            out[role][name] = raw_bytes[off : off + length].astype(np.float64) * float(scale)
    return out


class RolePolicy:
    """Exact NumPy mirror of a single role (general H=40 or commander H=24) in Bundle v2."""

    def __init__(self, h: int, layers: dict[str, np.ndarray]):
        self.h = h
        self.dims = layer_dims(h)
        self.params = {k: v.astype(np.float64).copy() for k, v in layers.items()}

    def copy(self) -> "RolePolicy":
        return RolePolicy(self.h, self.params)

    def zero_grads(self) -> dict[str, np.ndarray]:
        return {k: np.zeros_like(v) for k, v in self.params.items()}

    def forward_step(
        self,
        context: np.ndarray,
        groups: np.ndarray,
        plans: np.ndarray,
        prev_mem: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
        h = self.h
        Wg, bg = unpack_linear(self.params["group"], GROUP, h)
        Wgg, bgg = unpack_linear(self.params["groupGate"], h, 1)
        Wp, bp = unpack_linear(self.params["plan"], PLAN, h)
        Wpg, bpg = unpack_linear(self.params["planGate"], h, 1)
        Wi, bi = unpack_linear(self.params["input"], CONTEXT + 2 * h, 3 * h)
        Wr, br = unpack_linear(self.params["recurrent"], h, 3 * h)
        Wa, ba = unpack_linear(self.params["actor"], 3 * h, 2 * h)
        Wl, bl = unpack_linear(self.params["logit"], 2 * h, 1)

        g_pre = groups @ Wg.T + bg  # (Ng, h)
        g_emb = np.tanh(g_pre)
        g_scores = (g_emb @ Wgg.T + bgg).ravel()
        g_attn = softmax(g_scores)
        g_pool = g_attn @ g_emb  # (h,)

        p_pre = plans @ Wp.T + bp  # (Np, h)
        p_emb = np.tanh(p_pre)
        p_scores = (p_emb @ Wpg.T + bpg).ravel()
        p_attn = softmax(p_scores)
        p_pool = p_attn @ p_emb  # (h,)

        x = np.concatenate([context, g_pool, p_pool])  # (CONTEXT + 2h,)
        a = x @ Wi.T + bi  # (3h,)
        b = prev_mem @ Wr.T + br  # (3h,)

        r_pre = a[:h] + b[:h]
        z_pre = a[h : 2 * h] + b[h : 2 * h]
        r = sigmoid(r_pre)
        z = sigmoid(z_pre)
        n_pre = a[2 * h :] + r * b[2 * h :]
        n = np.tanh(n_pre)
        mem = z * prev_mem + (1.0 - z) * n  # (h,)

        mem_tile = np.broadcast_to(mem, p_emb.shape)
        actor_in = np.concatenate([p_emb, mem_tile, p_emb * mem_tile], axis=1)  # (Np, 3h)
        act_pre = actor_in @ Wa.T + ba  # (Np, 2h)
        act_h = np.tanh(act_pre)
        logits = (act_h @ Wl.T + bl).ravel()  # (Np,)

        cache = {
            "context": context,
            "groups": groups,
            "plans": plans,
            "prev_mem": prev_mem,
            "g_emb": g_emb,
            "g_attn": g_attn,
            "p_emb": p_emb,
            "p_attn": p_attn,
            "x": x,
            "a": a,
            "b": b,
            "r": r,
            "z": z,
            "n": n,
            "mem": mem,
            "actor_in": actor_in,
            "act_h": act_h,
            "logits": logits,
        }
        return logits, mem, cache

    def backward_step(
        self,
        d_logits: np.ndarray,
        d_mem_next: np.ndarray,
        cache: dict[str, Any],
        grads: dict[str, np.ndarray],
    ) -> np.ndarray:
        h = self.h
        Wg, _ = unpack_linear(self.params["group"], GROUP, h)
        Wgg, _ = unpack_linear(self.params["groupGate"], h, 1)
        Wp, _ = unpack_linear(self.params["plan"], PLAN, h)
        Wpg, _ = unpack_linear(self.params["planGate"], h, 1)
        Wi, _ = unpack_linear(self.params["input"], CONTEXT + 2 * h, 3 * h)
        Wr, _ = unpack_linear(self.params["recurrent"], h, 3 * h)
        Wa, _ = unpack_linear(self.params["actor"], 3 * h, 2 * h)
        Wl, _ = unpack_linear(self.params["logit"], 2 * h, 1)

        dWl = d_logits[:, None] * cache["act_h"]  # (Np, 2h) -> sum over Np
        grads["logit"][: 2 * h] += np.sum(dWl, axis=0)
        grads["logit"][2 * h :] += np.sum(d_logits)

        d_act_h = d_logits[:, None] * Wl  # (Np, 2h)
        d_act_pre = d_act_h * (1.0 - cache["act_h"] ** 2)
        grads["actor"][: 2 * h * 3 * h] += (d_act_pre.T @ cache["actor_in"]).ravel()
        grads["actor"][2 * h * 3 * h :] += np.sum(d_act_pre, axis=0)

        d_actor_in = d_act_pre @ Wa  # (Np, 3h)
        d_p_emb = d_actor_in[:, :h] + d_actor_in[:, 2 * h :] * cache["mem"][None, :]
        d_mem = d_mem_next + np.sum(
            d_actor_in[:, h : 2 * h] + d_actor_in[:, 2 * h :] * cache["p_emb"], axis=0
        )

        # GRU backward
        r, z, n = cache["r"], cache["z"], cache["n"]
        prev_mem = cache["prev_mem"]
        b = cache["b"]
        d_prev_mem = d_mem * z
        d_z = d_mem * (prev_mem - n)
        d_n = d_mem * (1.0 - z)
        d_n_pre = d_n * (1.0 - n ** 2)
        d_z_pre = d_z * z * (1.0 - z)
        d_r = d_n_pre * b[2 * h :]
        d_r_pre = d_r * r * (1.0 - r)

        d_a = np.concatenate([d_r_pre, d_z_pre, d_n_pre])
        d_b = np.concatenate([d_r_pre, d_z_pre, d_n_pre * r])

        grads["input"][: 3 * h * (CONTEXT + 2 * h)] += np.outer(d_a, cache["x"]).ravel()
        grads["input"][3 * h * (CONTEXT + 2 * h) :] += d_a
        grads["recurrent"][: 3 * h * h] += np.outer(d_b, prev_mem).ravel()
        grads["recurrent"][3 * h * h :] += d_b

        d_x = d_a @ Wi
        d_prev_mem += d_b @ Wr
        d_g_pool = d_x[CONTEXT : CONTEXT + h]
        d_p_pool = d_x[CONTEXT + h :]

        # Plan attention pool backward
        p_attn = cache["p_attn"]
        p_emb = cache["p_emb"]
        d_p_attn = p_emb @ d_p_pool  # (Np,)
        d_p_scores = p_attn * (d_p_attn - np.dot(p_attn, d_p_attn))
        grads["planGate"][:h] += p_emb.T @ d_p_scores
        grads["planGate"][h:] += np.sum(d_p_scores)
        d_p_emb += p_attn[:, None] * d_p_pool[None, :] + d_p_scores[:, None] * Wpg
        d_p_pre = d_p_emb * (1.0 - p_emb ** 2)
        grads["plan"][: h * PLAN] += (d_p_pre.T @ cache["plans"]).ravel()
        grads["plan"][h * PLAN :] += np.sum(d_p_pre, axis=0)

        # Group attention pool backward
        g_attn = cache["g_attn"]
        g_emb = cache["g_emb"]
        d_g_attn = g_emb @ d_g_pool
        d_g_scores = g_attn * (d_g_attn - np.dot(g_attn, d_g_attn))
        grads["groupGate"][:h] += g_emb.T @ d_g_scores
        grads["groupGate"][h:] += np.sum(d_g_scores)
        d_g_emb = g_attn[:, None] * d_g_pool[None, :] + d_g_scores[:, None] * Wgg
        d_g_pre = d_g_emb * (1.0 - g_emb ** 2)
        grads["group"][: h * GROUP] += (d_g_pre.T @ cache["groups"]).ravel()
        grads["group"][h * GROUP :] += np.sum(d_g_pre, axis=0)

        return d_prev_mem

    def forward_sequence(self, steps: list[dict[str, Any]], use_memory: bool = True):
        mem = np.zeros(self.h, dtype=np.float64)
        outputs = []
        for s in steps:
            ctx = np.asarray(s["context"], dtype=np.float64)
            grps = np.asarray(s["groups"], dtype=np.float64)
            plns = np.asarray(s["plans"], dtype=np.float64)
            logits, next_mem, cache = self.forward_step(ctx, grps, plns, mem if use_memory else np.zeros(self.h))
            outputs.append((logits, next_mem, cache))
            mem = next_mem if use_memory else np.zeros(self.h)
        return outputs


class ValueCritic:
    """Separate offline value critic for mission return V(s) and win-probability P(win|s)."""

    def __init__(self, mem_h: int, hidden: int = 32, seed: int = 1020001):
        rng = np.random.default_rng(seed)
        in_dim = CONTEXT + GROUP + PLAN + mem_h
        self.in_dim = in_dim
        self.hidden = hidden
        s1 = math.sqrt(1.0 / in_dim)
        s2 = math.sqrt(1.0 / hidden)
        self.params = {
            "W1": rng.normal(0.0, s1, size=(hidden, in_dim)),
            "b1": np.zeros(hidden),
            "Wv": rng.normal(0.0, s2, size=(1, hidden)),
            "bv": np.zeros(1),
            "Ww": rng.normal(0.0, s2, size=(1, hidden)),
            "bw": np.zeros(1),
        }

    def num_params(self) -> int:
        return int(sum(v.size for v in self.params.values()))

    def featurize(self, cache: dict[str, Any]) -> np.ndarray:
        return np.concatenate([
            cache["context"],
            np.mean(cache["groups"], axis=0),
            np.mean(cache["plans"], axis=0),
            cache["mem"],
        ])

    def forward(self, x: np.ndarray) -> tuple[float, float, np.ndarray]:
        h = np.tanh(self.params["W1"] @ x + self.params["b1"])
        val = float((self.params["Wv"] @ h + self.params["bv"])[0])
        win_logit = float((self.params["Ww"] @ h + self.params["bw"])[0])
        return val, win_logit, h

    def step_loss_and_grads(
        self,
        x: np.ndarray,
        target_return: float,
        target_win: float,
        grads: dict[str, np.ndarray],
    ) -> tuple[float, float, float]:
        val, win_logit, h = self.forward(x)
        err_v = val - target_return
        v_loss = 0.5 * err_v * err_v
        p_win = float(sigmoid(np.array([win_logit]))[0])
        w_loss = -(
            target_win * math.log(max(1e-7, p_win))
            + (1.0 - target_win) * math.log(max(1e-7, 1.0 - p_win))
        )
        d_val = err_v
        d_wlogit = 0.25 * (p_win - target_win)
        grads["Wv"][0] += d_val * h
        grads["bv"][0] += d_val
        grads["Ww"][0] += d_wlogit * h
        grads["bw"][0] += d_wlogit
        dh = d_val * self.params["Wv"][0] + d_wlogit * self.params["Ww"][0]
        d_pre = dh * (1.0 - h ** 2)
        grads["W1"] += np.outer(d_pre, x)
        grads["b1"] += d_pre
        return v_loss, w_loss, val


class AdamOptimizer:
    def __init__(self, params: dict[str, np.ndarray], lr: float = 3e-4, beta1: float = 0.9, beta2: float = 0.999, eps: float = 1e-8):
        self.lr = lr
        self.beta1 = beta1
        self.beta2 = beta2
        self.eps = eps
        self.t = 0
        self.m = {k: np.zeros_like(v) for k, v in params.items()}
        self.v = {k: np.zeros_like(v) for k, v in params.items()}

    def step(self, params: dict[str, np.ndarray], grads: dict[str, np.ndarray], max_norm: float = 1.0) -> float:
        self.t += 1
        sq = sum(float(np.sum(g * g)) for g in grads.values())
        norm = math.sqrt(sq)
        scale = max_norm / max(norm, max_norm)
        bc1 = 1.0 - self.beta1 ** self.t
        bc2 = 1.0 - self.beta2 ** self.t
        for k in params:
            g = grads[k] * scale
            self.m[k] = self.beta1 * self.m[k] + (1.0 - self.beta1) * g
            self.v[k] = self.beta2 * self.v[k] + (1.0 - self.beta2) * (g * g)
            m_hat = self.m[k] / bc1
            v_hat = self.v[k] / bc2
            params[k] -= self.lr * m_hat / (np.sqrt(v_hat) + self.eps)
            np.clip(params[k], -20.0, 20.0, out=params[k])
        return norm


def run_gradcheck() -> float:
    rng = np.random.default_rng(102000042)
    h = 4
    dims = layer_dims(h)
    layers = {k: rng.normal(0.0, 0.25, size=((n_in + 1) * n_out,)) for k, (n_in, n_out) in dims.items()}
    pol = RolePolicy(h, layers)
    steps = [
        {
            "context": rng.uniform(-1, 1, size=CONTEXT),
            "groups": rng.uniform(-1, 1, size=(3, GROUP)),
            "plans": rng.uniform(-1, 1, size=(4, PLAN)),
            "action": 1,
        },
        {
            "context": rng.uniform(-1, 1, size=CONTEXT),
            "groups": rng.uniform(-1, 1, size=(2, GROUP)),
            "plans": rng.uniform(-1, 1, size=(3, PLAN)),
            "action": 2,
        },
    ]

    def loss_fn(p: RolePolicy) -> float:
        outs = p.forward_sequence(steps)
        total = 0.0
        for s, (logits, _mem, _cache) in zip(steps, outs):
            probs = softmax(logits)
            total -= math.log(max(1e-12, float(probs[s["action"]])))
        return total

    outs = pol.forward_sequence(steps)
    grads = pol.zero_grads()
    d_mem_next = np.zeros(h, dtype=np.float64)
    for t in range(len(steps) - 1, -1, -1):
        logits, _mem, cache = outs[t]
        probs = softmax(logits)
        d_logits = probs.copy()
        d_logits[steps[t]["action"]] -= 1.0
        d_mem_next = pol.backward_step(d_logits, d_mem_next, cache, grads)

    eps = 1e-6
    max_rel = 0.0
    for k in LAYER_ORDER:
        arr = pol.params[k]
        g_ana = grads[k]
        idxs = rng.choice(arr.size, size=min(6, arr.size), replace=False)
        for idx in idxs:
            orig = arr[idx]
            arr[idx] = orig + eps
            lp = loss_fn(pol)
            arr[idx] = orig - eps
            lm = loss_fn(pol)
            arr[idx] = orig
            g_num = (lp - lm) / (2.0 * eps)
            denom = max(1e-6, abs(g_num) + abs(g_ana[idx]))
            rel = abs(g_num - g_ana[idx]) / denom
            if rel > max_rel:
                max_rel = rel
    return max_rel


def train_imitation(
    bundle: dict[str, dict[str, np.ndarray]],
    sequences: list[dict[str, Any]],
    epochs: int = 3,
    lr: float = 4e-4,
    batch_seqs: int = 16,
    rng_seed: int = 102000100,
) -> dict[str, Any]:
    rng = np.random.default_rng(rng_seed)
    policies = {
        "general": RolePolicy(ARMY_H, bundle["general"]),
        "commander": RolePolicy(COMMAND_H, bundle["commander"]),
    }
    opts = {r: AdamOptimizer(policies[r].params, lr=lr) for r in ("general", "commander")}
    metrics: dict[str, Any] = {}
    for role in ("general", "commander"):
        role_seqs = [s for s in sequences if s["role"] == role and len(s["steps"]) > 0]
        if not role_seqs:
            metrics[role] = {"seqs": 0, "steps": 0, "loss_start": 0.0, "loss_end": 0.0}
            continue
        loss_hist = []
        total_steps = sum(len(s["steps"]) for s in role_seqs)
        for _ep in range(epochs):
            order = rng.permutation(len(role_seqs))
            ep_loss = 0.0
            ep_n = 0
            for i in range(0, len(order), batch_seqs):
                batch_idx = order[i : i + batch_seqs]
                grads = policies[role].zero_grads()
                b_n = 0
                for bi in batch_idx:
                    seq = role_seqs[int(bi)]
                    steps = seq["steps"]
                    outs = policies[role].forward_sequence(steps)
                    d_mem = np.zeros(policies[role].h, dtype=np.float64)
                    for t in range(len(steps) - 1, -1, -1):
                        logits, _m, cache = outs[t]
                        probs = softmax(logits)
                        act = int(steps[t]["action"])
                        ep_loss -= math.log(max(1e-12, float(probs[act])))
                        d_logits = probs.copy()
                        d_logits[act] -= 1.0
                        d_mem = policies[role].backward_step(d_logits, d_mem, cache, grads)
                        ep_n += 1
                        b_n += 1
                if b_n > 0:
                    for k in grads:
                        grads[k] /= b_n
                    opts[role].step(policies[role].params, grads, max_norm=1.0)
            loss_hist.append(ep_loss / max(1, ep_n))
        metrics[role] = {
            "seqs": len(role_seqs),
            "steps": total_steps,
            "loss_start": round(loss_hist[0], 5),
            "loss_end": round(loss_hist[-1], 5),
        }
    return {
        "bundle": {"general": policies["general"].params, "commander": policies["commander"].params},
        "metrics": metrics,
    }


def compute_returns(rewards: list[float], gamma: float = 0.99) -> np.ndarray:
    g = 0.0
    out = np.zeros(len(rewards), dtype=np.float64)
    for t in range(len(rewards) - 1, -1, -1):
        g = rewards[t] + gamma * g
        out[t] = g
    return out


def draw_log_probability(logits: np.ndarray, action: int, temperature: float, epsilon: float):
    """Log probability and derivative for the actual exploratory action draw.

    The random arm also occasionally picks the greedy action. Use the marginal
    probability across both arms, independent of which coin flip was observed.
    """
    if not (math.isfinite(temperature) and temperature >= 1e-3 and 0 <= epsilon <= 1
            and len(logits) > 1 and 0 <= action < len(logits)):
        raise ValueError("Invalid sampling policy")
    p = softmax(logits / temperature)
    mass = (1 - epsilon) * float(p[action])
    q = mass + epsilon / len(p)
    gradient = -p.copy()
    gradient[action] += 1
    gradient *= mass / (temperature * q)
    return math.log(max(1e-12, q)), gradient


def audit_draws(learner, sampled, sequences, sampler):
    """Compare three pre-update policies on each identical recorded choice."""
    ratios = {}
    for role, size in (("general", ARMY_H), ("commander", COMMAND_H)):
        before, played = (RolePolicy(size, b[role]) for b in (learner, sampled))
        parts = {"plain": [], "exploration": [], "exploration_int8": []}
        for seq in sequences:
            if seq["role"] != role or not seq["steps"]:
                continue
            steps = seq["steps"]
            for step, raw, packed in zip(steps, before.forward_sequence(steps), played.forward_sequence(steps)):
                a = int(step["action"])
                logq = float(step["logProb"])
                predictions = (math.log(max(1e-12, float(softmax(raw[0])[a]))),
                               draw_log_probability(raw[0], a, *sampler)[0],
                               draw_log_probability(packed[0], a, *sampler)[0])
                for key, lp in zip(parts, predictions):
                    parts[key].append(abs(math.exp(lp - logq) - 1.0))
        ratios[role] = {key: {"choices": len(errors), "mean_abs_ratio_error": float(np.mean(errors)),
                             "max_abs_ratio_error": max(errors), "outside_clip_band": sum(d > .2 for d in errors)}
                        for key, errors in parts.items() if errors}
    return ratios


def train_selfplay_ppo(
    bundle: dict[str, dict[str, np.ndarray]],
    critics: dict[str, ValueCritic],
    sequences: list[dict[str, Any]],
    epochs: int = 2,
    lr_actor: float = 2.5e-4,
    lr_critic: float = 1.0e-3,
    clip_eps: float = 0.2,
    ent_coef: float = 0.015,
    kl_coef: float = 0.04,
    gamma: float = 0.99,
    batch_seqs: int = 16,
    rng_seed: int = 102000200,
    sampler: tuple[float, float] | None = None,
) -> dict[str, Any]:
    rng = np.random.default_rng(rng_seed)
    policies = {
        "general": RolePolicy(ARMY_H, bundle["general"]),
        "commander": RolePolicy(COMMAND_H, bundle["commander"]),
    }
    refs = {
        "general": RolePolicy(ARMY_H, bundle["general"]),
        "commander": RolePolicy(COMMAND_H, bundle["commander"]),
    }
    actor_opts = {r: AdamOptimizer(policies[r].params, lr=lr_actor) for r in ("general", "commander")}
    critic_opts = {r: AdamOptimizer(critics[r].params, lr=lr_critic) for r in ("general", "commander")}
    metrics: dict[str, Any] = {}

    for role in ("general", "commander"):
        role_seqs = [s for s in sequences if s["role"] == role and len(s["steps"]) > 0]
        if not role_seqs:
            metrics[role] = {"seqs": 0, "steps": 0}
            continue
        # Precompute behavior log probs (from frozen ref if logProb == 0) & returns
        prepared = []
        all_adv = []
        for seq in role_seqs:
            steps = seq["steps"]
            returns = compute_returns([float(s["reward"]) for s in steps], gamma=gamma)
            ref_outs = refs[role].forward_sequence(steps)
            ref_probs = [softmax(o[0]) for o in ref_outs]
            old_lp = []
            feats = []
            vals = []
            for t, s in enumerate(steps):
                act = int(s["action"])
                lp = float(s.get("logProb", 0.0))
                if sampler is not None and not (np.isfinite(lp) and lp < 0):
                    raise ValueError("Expected a recorded exploratory action probability")
                if lp == 0.0:
                    lp = math.log(max(1e-12, float(ref_probs[t][act])))
                old_lp.append(lp)
                x = critics[role].featurize(ref_outs[t][2])
                v, _wl, _h = critics[role].forward(x)
                feats.append(x)
                vals.append(v)
                all_adv.append(float(returns[t] - v))
            prepared.append({
                "steps": steps,
                "returns": returns,
                "won": float(seq.get("won", 0.0)),
                "old_lp": np.asarray(old_lp, dtype=np.float64),
                "ref_probs": ref_probs,
                "feats": feats,
                "adv": returns - np.asarray(vals, dtype=np.float64),
            })

        adv_arr = np.asarray(all_adv, dtype=np.float64)
        adv_std = float(np.std(adv_arr)) + 1e-6
        adv_mean = float(np.mean(adv_arr))

        pg_sum = 0.0
        v_sum = 0.0
        w_sum = 0.0
        ent_sum = 0.0
        kl_sum = 0.0
        clip_cnt = 0
        n_tot = 0

        for _ep in range(epochs):
            order = rng.permutation(len(prepared))
            for i in range(0, len(order), batch_seqs):
                batch_idx = order[i : i + batch_seqs]
                g_actor = policies[role].zero_grads()
                g_critic = {k: np.zeros_like(v) for k, v in critics[role].params.items()}
                b_n = 0
                for bi in batch_idx:
                    item = prepared[int(bi)]
                    steps = item["steps"]
                    outs = policies[role].forward_sequence(steps)
                    d_mem = np.zeros(policies[role].h, dtype=np.float64)
                    for t in range(len(steps) - 1, -1, -1):
                        logits, _m, cache = outs[t]
                        probs = softmax(logits)
                        act = int(steps[t]["action"])
                        p_a = float(probs[act])
                        if sampler is None:
                            lp = math.log(max(1e-12, p_a))
                        else:
                            lp, grad_lp = draw_log_probability(logits, act, *sampler)
                        ratio = math.exp(max(-10.0, min(10.0, lp - item["old_lp"][t])))
                        adv = (float(item["adv"][t]) - adv_mean) / adv_std
                        adv = max(-4.0, min(4.0, adv))

                        surr1 = ratio * adv
                        ratio_clip = max(1.0 - clip_eps, min(1.0 + clip_eps, ratio))
                        surr2 = ratio_clip * adv
                        clipped = (adv > 0 and ratio > 1.0 + clip_eps) or (adv < 0 and ratio < 1.0 - clip_eps)
                        if clipped:
                            clip_cnt += 1
                        pg_sum += -min(surr1, surr2)

                        # d(-pg)/d(lp)
                        d_lp = 0.0 if clipped else -ratio * adv
                        if sampler is None:
                            d_logits = -d_lp * probs
                            d_logits[act] += d_lp
                        else:
                            d_logits = d_lp * grad_lp

                        # Entropy bonus: minimize -ent_coef * H(p)
                        log_p = np.log(np.clip(probs, 1e-12, 1.0))
                        ent = -float(np.sum(probs * log_p))
                        ent_sum += ent
                        d_logits += ent_coef * probs * (log_p + ent)

                        # KL anchor to ref: kl_coef * KL(ref || p)
                        p_ref = item["ref_probs"][t]
                        kl = float(np.sum(p_ref * (np.log(np.clip(p_ref, 1e-12, 1.0)) - log_p)))
                        kl_sum += kl
                        d_logits += kl_coef * (probs - p_ref)

                        d_mem = policies[role].backward_step(d_logits, d_mem, cache, g_actor)

                        vl, wl, _vpred = critics[role].step_loss_and_grads(
                            item["feats"][t], float(item["returns"][t]), item["won"], g_critic
                        )
                        v_sum += vl
                        w_sum += wl
                        n_tot += 1
                        b_n += 1
                if b_n > 0:
                    for k in g_actor:
                        g_actor[k] /= b_n
                    for k in g_critic:
                        g_critic[k] /= b_n
                    actor_opts[role].step(policies[role].params, g_actor, max_norm=0.8)
                    critic_opts[role].step(critics[role].params, g_critic, max_norm=1.0)

        metrics[role] = {
            "seqs": len(role_seqs),
            "steps": sum(len(s["steps"]) for s in role_seqs),
            "pg_loss": round(pg_sum / max(1, n_tot), 5),
            "critic_v_mse": round(v_sum / max(1, n_tot), 5),
            "critic_win_bce": round(w_sum / max(1, n_tot), 5),
            "entropy": round(ent_sum / max(1, n_tot), 5),
            "kl_ref": round(kl_sum / max(1, n_tot), 5),
            "clip_frac": round(clip_cnt / max(1, n_tot), 4),
        }

    return {
        "bundle": {"general": policies["general"].params, "commander": policies["commander"].params},
        "metrics": metrics,
    }


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--gradcheck":
        rel = float(run_gradcheck())
        print(json.dumps({"gradcheck_max_rel_err": rel, "pass": bool(rel < 1e-5)}))
        sys.exit(0 if rel < 1e-5 else 1)
