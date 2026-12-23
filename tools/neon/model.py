"""Pure-NumPy True-Sequence Star-Graph GRU Policy (BattleLab network.ts family).

Architecture matches BattleLab's star-graph message-passing GRU with interaction actor:
  - group_enc: Linear(40, H) + tanh
  - group_gate: Linear(H, 1) masked attention over group_mask
  - plan_enc: Linear(56, H) + tanh
  - plan_gate: Linear(H, 1) masked attention over legality_mask
  - GRU(r, z, n gate order): x = [context(32), is_general(1), g_pool(H), p_pool(H)] -> h_next(H)
  - actor: [p_i, h_next, p_i * h_next] (3*H) -> Linear(3*H, A) + tanh -> Linear(A, 1)

Carries true hidden state h across consecutive steps in each (game_id, side, slot_id)
sequence, resetting ONLY where seq_start == 1. Supports memory controls:
  - 'enabled': normal sequential carry
  - 'reset': zero hidden state before every step
  - 'shuffled': permuted prior hidden states from mismatched steps
"""
import numpy as np


def _sigmoid(x):
    x = np.clip(x, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-x))


def _masked_softmax(scores, mask, axis=-1):
    # scores, mask: same shape, mask in {0, 1} (float/bool)
    neg = np.where(mask > 0.5, scores, -1e9)
    m = np.max(neg, axis=axis, keepdims=True)
    e = np.exp(neg - m) * mask
    s = np.sum(e, axis=axis, keepdims=True)
    return e / np.maximum(s, 1e-12)


def _masked_log_softmax(scores, mask, axis=-1):
    neg = np.where(mask > 0.5, scores, -1e9)
    m = np.max(neg, axis=axis, keepdims=True)
    shifted = neg - m
    e = np.exp(shifted) * mask
    log_sum = np.log(np.maximum(np.sum(e, axis=axis, keepdims=True), 1e-12))
    return shifted - log_sum


def param_count(H, A, C=33, G=40, P=56):
    p = (G + 1) * H + (H + 1)
    p += (P + 1) * H + (H + 1)
    p += (C + 2 * H) * (3 * H) + 3 * H
    p += H * (3 * H) + 3 * H
    p += (3 * H + 1) * A + (A + 1)
    return int(p)


class StarGRUPolicy:
    def __init__(self, H, A, C=33, G=40, P=56, seed=42):
        self.H = int(H)
        self.A = int(A)
        self.C = int(C)
        self.G = int(G)
        self.P = int(P)
        rng = np.random.default_rng(seed)

        def xavier(in_d, out_d):
            lim = np.sqrt(6.0 / (in_d + out_d))
            return rng.uniform(-lim, lim, size=(in_d, out_d)).astype(np.float32)

        self.params = {
            "W_g": xavier(G, H),
            "b_g": np.zeros(H, dtype=np.float32),
            "W_gg": xavier(H, 1),
            "b_gg": np.zeros(1, dtype=np.float32),
            "W_p": xavier(P, H),
            "b_p": np.zeros(H, dtype=np.float32),
            "W_pg": xavier(H, 1),
            "b_pg": np.zeros(1, dtype=np.float32),
            "W_ih": xavier(C + 2 * H, 3 * H),
            "b_ih": np.zeros(3 * H, dtype=np.float32),
            "W_hh": xavier(H, 3 * H),
            "b_hh": np.zeros(3 * H, dtype=np.float32),
            "W_a1": xavier(3 * H, A),
            "b_a1": np.zeros(A, dtype=np.float32),
            "W_a2": xavier(A, 1),
            "b_a2": np.zeros(1, dtype=np.float32),
        }

    def num_params(self):
        return sum(v.size for v in self.params.values())

    def clone_params(self):
        return {k: v.copy() for k, v in self.params.items()}

    def load_params(self, d):
        for k in self.params:
            self.params[k] = d[k].astype(np.float32, copy=True)

    def forward_batch_seq(
        self,
        ctx,       # (B, T, C)
        groups,    # (B, T, M, G)
        g_mask,    # (B, T, M)
        plans,     # (B, T, K, P)
        p_mask,    # (B, T, K)
        t_mask,    # (B, T) bool/float valid timesteps in each sequence
        memory_mode="enabled",
        shuffle_rng=None,
        return_cache=False,
    ):
        """Forward pass over a padded batch of true sequences.
        Returns logits (B, T, K), optional cache for BPTT, and h_prev_all (B, T, H).
        """
        p = self.params
        dt = p["W_g"].dtype
        H, A = self.H, self.A
        B, T, M, G = groups.shape
        K = plans.shape[2]
        BT = B * T

        # 1. Group encoder + masked attention (vectorized across all B*T)
        g_flat = groups.reshape(BT * M, G)
        g_pre = g_flat @ p["W_g"] + p["b_g"]
        g_emb = np.tanh(g_pre).reshape(BT, M, H)
        gg_logits = (g_emb.reshape(BT * M, H) @ p["W_gg"] + p["b_gg"]).reshape(BT, M)
        gm_flat = g_mask.reshape(BT, M)
        g_attn = _masked_softmax(gg_logits, gm_flat, axis=-1)
        g_pool = np.einsum("bm,bmh->bh", g_attn, g_emb)

        # 2. Plan encoder + masked attention (vectorized across all B*T)
        p_flat = plans.reshape(BT * K, self.P)
        p_pre = p_flat @ p["W_p"] + p["b_p"]
        p_emb = np.tanh(p_pre).reshape(BT, K, H)
        pg_logits = (p_emb.reshape(BT * K, H) @ p["W_pg"] + p["b_pg"]).reshape(BT, K)
        pm_flat = p_mask.reshape(BT, K)
        p_attn = _masked_softmax(pg_logits, pm_flat, axis=-1)
        p_pool = np.einsum("bk,bkh->bh", p_attn, p_emb)

        # 3. GRU input projection (vectorized across all B*T)
        x = np.concatenate([ctx.reshape(BT, self.C), g_pool, p_pool], axis=-1)
        ih_all = (x @ p["W_ih"] + p["b_ih"]).reshape(B, T, 3 * H)

        # 4. Sequential GRU across t = 0..T-1 (true hidden state carry!)
        h_all = np.zeros((B, T, H), dtype=dt)
        h_prev_all = np.zeros((B, T, H), dtype=dt)
        hh_all = np.zeros((B, T, 3 * H), dtype=dt)
        r_all = np.zeros((B, T, H), dtype=dt)
        z_all = np.zeros((B, T, H), dtype=dt)
        n_all = np.zeros((B, T, H), dtype=dt)

        h = np.zeros((B, H), dtype=dt)
        for t in range(T):
            if memory_mode == "reset":
                h_in = np.zeros((B, H), dtype=dt)
            else:
                h_in = h
            h_prev_all[:, t, :] = h_in
            hh = h_in @ p["W_hh"] + p["b_hh"]
            hh_all[:, t, :] = hh
            a_t = ih_all[:, t, :]

            r = _sigmoid(a_t[:, :H] + hh[:, :H])
            z = _sigmoid(a_t[:, H:2 * H] + hh[:, H:2 * H])
            n = np.tanh(a_t[:, 2 * H:] + r * hh[:, 2 * H:])
            h_new = z * h_in + (1.0 - z) * n

            tm = t_mask[:, t:t + 1]
            h = np.where(tm > 0.5, h_new, h)
            h_all[:, t, :] = h
            r_all[:, t, :] = r
            z_all[:, t, :] = z
            n_all[:, t, :] = n

        if memory_mode == "shuffled":
            # Re-run GRU & readout with deterministically shuffled prior hidden states
            rng = shuffle_rng if shuffle_rng is not None else np.random.default_rng(999)
            valid_idx = np.argwhere(t_mask > 0.5)
            h_pool_src = h_all[valid_idx[:, 0], valid_idx[:, 1]].copy()
            perm = rng.permutation(len(h_pool_src))
            h_shuf_flat = h_pool_src[perm]
            h_shuf_in = np.zeros((B, T, H), dtype=dt)
            for idx, (bi, ti) in enumerate(valid_idx):
                h_shuf_in[bi, ti] = h_shuf_flat[idx]
            h_prev_all = h_shuf_in
            for t in range(T):
                h_in = h_shuf_in[:, t, :]
                hh = h_in @ p["W_hh"] + p["b_hh"]
                a_t = ih_all[:, t, :]
                r = _sigmoid(a_t[:, :H] + hh[:, :H])
                z = _sigmoid(a_t[:, H:2 * H] + hh[:, H:2 * H])
                n = np.tanh(a_t[:, 2 * H:] + r * hh[:, 2 * H:])
                h_all[:, t, :] = z * h_in + (1.0 - z) * n

        # 5. Interaction actor (vectorized over all active (b, t, k))
        # Using explicit indexing on valid (b, t) reduces FLOPs when padded!
        p_emb_bt = p_emb.reshape(B, T, K, H)
        active = t_mask > 0.5
        act_b, act_t = np.nonzero(active)
        N_act = len(act_b)

        p_act = p_emb_bt[act_b, act_t]            # (N_act, K, H)
        h_act = h_all[act_b, act_t][:, None, :]   # (N_act, 1, H)
        h_bcast = np.broadcast_to(h_act, (N_act, K, H))
        actor_in = np.concatenate([p_act, h_bcast, p_act * h_bcast], axis=-1)  # (N_act, K, 3H)
        a_pre = actor_in.reshape(N_act * K, 3 * H) @ p["W_a1"] + p["b_a1"]
        a_hid = np.tanh(a_pre).reshape(N_act, K, A)
        a_log = (a_hid.reshape(N_act * K, A) @ p["W_a2"] + p["b_a2"]).reshape(N_act, K)

        logits = np.full((B, T, K), -1e9, dtype=dt)
        logits[act_b, act_t] = a_log

        if not return_cache:
            return logits, h_all

        cache = dict(
            ctx=ctx, groups=groups, g_mask=g_mask, plans=plans, p_mask=p_mask,
            t_mask=t_mask, g_emb=g_emb, g_attn=g_attn, g_pool=g_pool,
            p_emb=p_emb, p_attn=p_attn, p_pool=p_pool, x=x,
            h_prev_all=h_prev_all, h_all=h_all, hh_all=hh_all,
            r_all=r_all, z_all=z_all, n_all=n_all,
            act_b=act_b, act_t=act_t, p_act=p_act, h_bcast=h_bcast,
            actor_in=actor_in, a_hid=a_hid,
        )
        return logits, h_all, cache

    def backward_batch_seq(self, dlogits, cache):
        """Exact BPTT gradients matching forward_batch_seq (memory_mode='enabled')."""
        p = self.params
        dt = p["W_g"].dtype
        H, A = self.H, self.A
        ctx = cache["ctx"]
        groups, g_mask = cache["groups"], cache["g_mask"]
        plans, p_mask = cache["plans"], cache["p_mask"]
        t_mask = cache["t_mask"]
        B, T, M, G = groups.shape
        K = plans.shape[2]
        BT = B * T

        grads = {k: np.zeros_like(v) for k, v in p.items()}

        # 1. Actor backward (over active rows only)
        act_b, act_t = cache["act_b"], cache["act_t"]
        N_act = len(act_b)
        dl_act = dlogits[act_b, act_t]  # (N_act, K)
        a_hid = cache["a_hid"]          # (N_act, K, A)
        actor_in = cache["actor_in"]    # (N_act, K, 3H)

        dl_flat = dl_act.reshape(N_act * K, 1)
        ah_flat = a_hid.reshape(N_act * K, A)
        grads["W_a2"] += ah_flat.T @ dl_flat
        grads["b_a2"] += dl_flat.sum(axis=0)

        dah = (dl_flat @ p["W_a2"].T) * (1.0 - ah_flat * ah_flat)  # (N_act*K, A)
        ain_flat = actor_in.reshape(N_act * K, 3 * H)
        grads["W_a1"] += ain_flat.T @ dah
        grads["b_a1"] += dah.sum(axis=0)

        dain = (dah @ p["W_a1"].T).reshape(N_act, K, 3 * H)
        dp_part = dain[:, :, :H]
        dh_part = dain[:, :, H:2 * H]
        dint = dain[:, :, 2 * H:]

        p_act = cache["p_act"]
        h_bcast = cache["h_bcast"]
        dp_emb_act = dp_part + dint * h_bcast            # (N_act, K, H)
        dh_all_act = (dh_part + dint * p_act).sum(axis=1)  # (N_act, H)

        dh_all = np.zeros((B, T, H), dtype=dt)
        dh_all[act_b, act_t] = dh_all_act

        # 2. GRU BPTT backward (reverse t = T-1 .. 0)
        h_prev_all = cache["h_prev_all"]
        hh_all = cache["hh_all"]
        r_all = cache["r_all"]
        z_all = cache["z_all"]
        n_all = cache["n_all"]

        dih_all = np.zeros((B, T, 3 * H), dtype=dt)
        dh_next = np.zeros((B, H), dtype=dt)

        for t in range(T - 1, -1, -1):
            tm = t_mask[:, t:t + 1]
            dh = dh_next + dh_all[:, t, :]
            # Masked positions simply pass dh_next straight through unchanged
            dh_eff = np.where(tm > 0.5, dh, 0.0)

            h_in = h_prev_all[:, t, :]
            r = r_all[:, t, :]
            z = z_all[:, t, :]
            n = n_all[:, t, :]
            hh_n = hh_all[:, t, 2 * H:]

            dn = dh_eff * (1.0 - z) * (1.0 - n * n)
            dz = dh_eff * (h_in - n) * z * (1.0 - z)
            dr = dn * hh_n * r * (1.0 - r)

            da_t = np.concatenate([dr, dz, dn], axis=-1)
            dhh_t = np.concatenate([dr, dz, dn * r], axis=-1)

            dih_all[:, t, :] = da_t
            grads["W_hh"] += h_in.T @ dhh_t
            grads["b_hh"] += dhh_t.sum(axis=0)

            dh_from_t = dh_eff * z + dhh_t @ p["W_hh"].T
            dh_next = np.where(tm > 0.5, dh_from_t, dh_next)

        # 3. GRU input projection backward
        dih_flat = dih_all.reshape(BT, 3 * H)
        x = cache["x"]
        grads["W_ih"] += x.T @ dih_flat
        grads["b_ih"] += dih_flat.sum(axis=0)
        dx = dih_flat @ p["W_ih"].T
        dg_pool = dx[:, self.C:self.C + H]
        dp_pool = dx[:, self.C + H:self.C + 2 * H]

        # 4. Plan attention + encoder backward
        p_emb = cache["p_emb"]    # (BT, K, H)
        p_attn = cache["p_attn"]  # (BT, K)
        dp_emb_from_pool = dp_pool[:, None, :] * p_attn[:, :, None]
        dp_attn = np.einsum("bh,bkh->bk", dp_pool, p_emb)
        dot_p = np.sum(dp_attn * p_attn, axis=-1, keepdims=True)
        dpg_logits = p_attn * (dp_attn - dot_p) * p_mask.reshape(BT, K)

        pe_flat = p_emb.reshape(BT * K, H)
        dpg_flat = dpg_logits.reshape(BT * K, 1)
        grads["W_pg"] += pe_flat.T @ dpg_flat
        grads["b_pg"] += dpg_flat.sum(axis=0)

        dp_emb = dp_emb_from_pool.reshape(B, T, K, H)
        dp_emb[act_b, act_t] += dp_emb_act
        dp_emb_flat = dp_emb.reshape(BT * K, H) + (dpg_flat @ p["W_pg"].T)
        dp_pre = dp_emb_flat * (1.0 - pe_flat * pe_flat)
        grads["W_p"] += plans.reshape(BT * K, self.P).T @ dp_pre
        grads["b_p"] += dp_pre.sum(axis=0)

        # 5. Group attention + encoder backward
        g_emb = cache["g_emb"]    # (BT, M, H)
        g_attn = cache["g_attn"]  # (BT, M)
        dg_emb_from_pool = dg_pool[:, None, :] * g_attn[:, :, None]
        dg_attn = np.einsum("bh,bmh->bm", dg_pool, g_emb)
        dot_g = np.sum(dg_attn * g_attn, axis=-1, keepdims=True)
        dgg_logits = g_attn * (dg_attn - dot_g) * g_mask.reshape(BT, M)

        ge_flat = g_emb.reshape(BT * M, H)
        dgg_flat = dgg_logits.reshape(BT * M, 1)
        grads["W_gg"] += ge_flat.T @ dgg_flat
        grads["b_gg"] += dgg_flat.sum(axis=0)

        dg_emb_flat = dg_emb_from_pool.reshape(BT * M, H) + (dgg_flat @ p["W_gg"].T)
        dg_pre = dg_emb_flat * (1.0 - ge_flat * ge_flat)
        grads["W_g"] += groups.reshape(BT * M, G).T @ dg_pre
        grads["b_g"] += dg_pre.sum(axis=0)

        return grads

    def predict_single(self, ctx_row, groups_row, g_mask_row, plans_row, p_mask_row, h_prev):
        """Single-decision inference step (for latency benchmarking)."""
        p = self.params
        H = self.H
        g_emb = np.tanh(groups_row @ p["W_g"] + p["b_g"])
        gg = (g_emb @ p["W_gg"] + p["b_gg"]).squeeze(-1)
        ga = _masked_softmax(gg, g_mask_row, axis=-1)
        g_pool = ga @ g_emb

        p_emb = np.tanh(plans_row @ p["W_p"] + p["b_p"])
        pg = (p_emb @ p["W_pg"] + p["b_pg"]).squeeze(-1)
        pa = _masked_softmax(pg, p_mask_row, axis=-1)
        p_pool = pa @ p_emb

        x = np.concatenate([ctx_row, g_pool, p_pool])
        a = x @ p["W_ih"] + p["b_ih"]
        b = h_prev @ p["W_hh"] + p["b_hh"]
        r = _sigmoid(a[:H] + b[:H])
        z = _sigmoid(a[H:2 * H] + b[H:2 * H])
        n = np.tanh(a[2 * H:] + r * b[2 * H:])
        h_next = z * h_prev + (1.0 - z) * n

        K = plans_row.shape[0]
        h_b = np.broadcast_to(h_next[None, :], (K, H))
        ain = np.concatenate([p_emb, h_b, p_emb * h_b], axis=-1)
        ah = np.tanh(ain @ p["W_a1"] + p["b_a1"])
        logits = (ah @ p["W_a2"] + p["b_a2"]).squeeze(-1)
        logits = np.where(p_mask_row > 0.5, logits, -1e9)
        return logits, h_next
