# Gemini Neon, Team 4. Unchanged training arithmetic.
"""Pure-NumPy BattleLab Chain Commander (H=24) with exact TS forward parity,
analytical backprop (actor-only, General 100% frozen), Adam optimizer, and clipped PPO.
"""
import numpy as np

H = 24
GROUP = 40
PLAN = 56
CONTEXT = 32

LAYER_SHAPES = {
    'group': (GROUP, H),
    'groupGate': (H, 1),
    'plan': (PLAN, H),
    'planGate': (H, 1),
    'input': (CONTEXT + 2 * H, 3 * H),
    'recurrent': (H, 3 * H),
    'actor': (3 * H, 2 * H),
    'logit': (2 * H, 1),
}

def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -40.0, 40.0)))

def unpack_layers(layers_dict):
    """Unpack flat row-major [out x in, bias] arrays into {'W': (out, in), 'b': (out,)}."""
    params = {}
    for name, (in_d, out_d) in LAYER_SHAPES.items():
        arr = np.asarray(layers_dict[name], dtype=np.float64)
        assert arr.size == (in_d + 1) * out_d, f'Bad shape for {name}: {arr.size}'
        W = arr[:in_d * out_d].reshape(out_d, in_d).copy()
        b = arr[in_d * out_d:].copy()
        params[name] = (W, b)
    return params

def pack_layers(params):
    """Pack {'W': (out, in), 'b': (out,)} back to flat JSON-ready BattleLab format."""
    out = {}
    for name, (in_d, out_d) in LAYER_SHAPES.items():
        W, b = params[name]
        W_c = np.clip(W, -99.0, 99.0)
        b_c = np.clip(b, -99.0, 99.0)
        out[name] = np.concatenate([W_c.reshape(-1), b_c.reshape(-1)]).tolist()
    return out

def _linear_fwd(W, b, x):
    return x @ W.T + b

def _linear_bwd(W, x, dy):
    # x: (..., in_d), dy: (..., out_d)
    x2 = x.reshape(-1, x.shape[-1])
    dy2 = dy.reshape(-1, dy.shape[-1])
    dW = dy2.T @ x2
    db = dy2.sum(axis=0)
    dx = (dy2 @ W).reshape(x.shape)
    return dx, dW, db

def forward_one(params, obs, prev_mem):
    """Forward pass for a single decision, returning (logits, next_mem, cache)."""
    ctx = np.asarray(obs['context'], dtype=np.float64)      # (32,)
    grp_in = np.asarray(obs['groups'], dtype=np.float64)    # (G, 40)
    pln_in = np.asarray(obs['plans'], dtype=np.float64)     # (P, 56)
    h0 = np.asarray(prev_mem, dtype=np.float64)             # (24,)

    Wg, bg = params['group']
    Wgg, bgg = params['groupGate']
    Wp, bp = params['plan']
    Wpg, bpg = params['planGate']
    Wi, bi = params['input']
    Wr, br = params['recurrent']
    Wa, ba = params['actor']
    Wl, bl = params['logit']

    g_pre = _linear_fwd(Wg, bg, grp_in)
    g = np.tanh(g_pre)                                      # (G, H)
    gs = _linear_fwd(Wgg, bgg, g).squeeze(-1)               # (G,)
    gs_shift = gs - np.max(gs)
    ga = np.exp(gs_shift)
    ga /= np.sum(ga)
    g_pool = ga @ g                                         # (H,)

    p_pre = _linear_fwd(Wp, bp, pln_in)
    p = np.tanh(p_pre)                                      # (P, H)
    ps = _linear_fwd(Wpg, bpg, p).squeeze(-1)               # (P,)
    ps_shift = ps - np.max(ps)
    pa = np.exp(ps_shift)
    pa /= np.sum(pa)
    p_pool = pa @ p                                         # (H,)

    x = np.concatenate([ctx, g_pool, p_pool], axis=0)       # (80,)
    a = _linear_fwd(Wi, bi, x)                              # (3H,)
    b = _linear_fwd(Wr, br, h0)                             # (3H,)

    r = sigmoid(a[:H] + b[:H])
    z = sigmoid(a[H:2*H] + b[H:2*H])
    n = np.tanh(a[2*H:] + r * b[2*H:])
    h1 = z * h0 + (1.0 - z) * n

    P = p.shape[0]
    h_rep = np.broadcast_to(h1, (P, H))
    nodes = np.concatenate([p, h_rep, p * h_rep], axis=-1)  # (P, 3H)
    act_pre = _linear_fwd(Wa, ba, nodes)                    # (P, 2H)
    act = np.tanh(act_pre)
    logits = _linear_fwd(Wl, bl, act).squeeze(-1)           # (P,)

    cache = (grp_in, g, ga, pln_in, p, pa, x, h0, b, r, z, n, h1, nodes, act)
    return logits, h1, cache

def backward_one(params, cache, dlogits):
    """Exact backward pass for a single decision given dL/dlogits."""
    grp_in, g, ga, pln_in, p, pa, x, h0, b, r, z, n, h1, nodes, act = cache
    Wg, _ = params['group']
    Wgg, _ = params['groupGate']
    Wp, _ = params['plan']
    Wpg, _ = params['planGate']
    Wi, _ = params['input']
    Wr, _ = params['recurrent']
    Wa, _ = params['actor']
    Wl, _ = params['logit']

    grads = {}

    dact, dWl, dbl = _linear_bwd(Wl, act, dlogits[:, None])
    grads['logit'] = (dWl, dbl)

    dact_pre = dact * (1.0 - act * act)
    dnodes, dWa, dba = _linear_bwd(Wa, nodes, dact_pre)
    grads['actor'] = (dWa, dba)

    dp = dnodes[:, :H] + dnodes[:, 2*H:] * h1[None, :]
    dh1 = (dnodes[:, H:2*H] + dnodes[:, 2*H:] * p).sum(axis=0)

    # GRU backward: h1 = z * h0 + (1 - z) * n
    dz = dh1 * (h0 - n)
    dn = dh1 * (1.0 - z)
    dn_pre = dn * (1.0 - n * n)
    dr = dn_pre * b[2*H:]
    dz_pre = dz * z * (1.0 - z)
    dr_pre = dr * r * (1.0 - r)

    da = np.concatenate([dr_pre, dz_pre, dn_pre], axis=0)
    db = np.concatenate([dr_pre, dz_pre, dn_pre * r], axis=0)

    dx, dWi, dbi = _linear_bwd(Wi, x, da)
    grads['input'] = (dWi, dbi)

    _, dWr, dbr = _linear_bwd(Wr, h0, db)
    grads['recurrent'] = (dWr, dbr)

    # Attention pool backward
    dg_pool = dx[CONTEXT:CONTEXT + H]
    dp_pool = dx[CONTEXT + H:]

    # Group attention pool
    dga = g @ dg_pool
    dgs = ga * (dga - np.sum(ga * dga))
    dg_from_gate, dWgg, dbgg = _linear_bwd(Wgg, g, dgs[:, None])
    grads['groupGate'] = (dWgg, dbgg)
    dg = ga[:, None] * dg_pool[None, :] + dg_from_gate
    dg_pre = dg * (1.0 - g * g)
    _, dWg, dbg = _linear_bwd(Wg, grp_in, dg_pre)
    grads['group'] = (dWg, dbg)

    # Plan attention pool
    dpa = p @ dp_pool
    dps = pa * (dpa - np.sum(pa * dpa))
    dp_from_gate, dWpg, dbpg = _linear_bwd(Wpg, p, dps[:, None])
    grads['planGate'] = (dWpg, dbpg)
    dp_total = dp + pa[:, None] * dp_pool[None, :] + dp_from_gate
    dp_pre = dp_total * (1.0 - p * p)
    _, dWp, dbp = _linear_bwd(Wp, pln_in, dp_pre)
    grads['plan'] = (dWp, dbp)

    return grads

class AdamOptimizer:
    def __init__(self, params, lr=1e-3, beta1=0.9, beta2=0.999, eps=1e-8):
        self.lr = lr
        self.beta1 = beta1
        self.beta2 = beta2
        self.eps = eps
        self.t = 0
        self.m = {k: (np.zeros_like(W), np.zeros_like(b)) for k, (W, b) in params.items()}
        self.v = {k: (np.zeros_like(W), np.zeros_like(b)) for k, (W, b) in params.items()}

    def step(self, params, grads, max_grad_norm=1.0):
        sq_norm = sum(np.sum(dW * dW) + np.sum(db * db) for dW, db in grads.values())
        norm = np.sqrt(sq_norm)
        scale = min(1.0, max_grad_norm / (norm + 1e-12))
        self.t += 1
        bc1 = 1.0 - self.beta1 ** self.t
        bc2 = 1.0 - self.beta2 ** self.t
        for k in params:
            W, b = params[k]
            dW, db = grads[k]
            dW = dW * scale
            db = db * scale
            mW, mb = self.m[k]
            vW, vb = self.v[k]
            mW = self.beta1 * mW + (1.0 - self.beta1) * dW
            mb = self.beta1 * mb + (1.0 - self.beta1) * db
            vW = self.beta2 * vW + (1.0 - self.beta2) * (dW * dW)
            vb = self.beta2 * vb + (1.0 - self.beta2) * (db * db)
            self.m[k] = (mW, mb)
            self.v[k] = (vW, vb)
            params[k] = (
                W - self.lr * (mW / bc1) / (np.sqrt(vW / bc2) + self.eps),
                b - self.lr * (mb / bc1) / (np.sqrt(vb / bc2) + self.eps),
            )
        return float(norm)

def ppo_update(params, optimizer, transitions, epochs=3, clip_eps=0.2, ent_coef=0.01):
    """Clipped PPO update over collected commander transitions with normalized returns."""
    if not transitions:
        return {'decisions': 0, 'entropy': 0.0, 'grad_norm': 0.0, 'adv_std': 0.0}

    # Compute returns-to-go per trajectory already attached as t['ret']
    rets = np.array([t['ret'] for t in transitions], dtype=np.float64)
    adv_mean = float(np.mean(rets))
    adv_std = float(np.std(rets))
    advs = (rets - adv_mean) / (adv_std + 1e-8)

    # Old log probs from TS logits
    old_logps = []
    for t in transitions:
        ol = np.asarray(t['logits'], dtype=np.float64)
        ol = ol - np.max(ol)
        log_z = np.log(np.sum(np.exp(ol)))
        old_logps.append(ol[t['action']] - log_z)

    n = len(transitions)
    last_gn = 0.0
    ents = []
    for _ in range(epochs):
        total_grads = {k: (np.zeros_like(W), np.zeros_like(b)) for k, (W, b) in params.items()}
        for t, adv, old_lp in zip(transitions, advs, old_logps):
            logits, _, cache = forward_one(params, t['obs'], t['memory'])
            ls = logits - np.max(logits)
            ex = np.exp(ls)
            probs = ex / np.sum(ex)
            logp = np.log(probs + 1e-12)
            a = t['action']
            ratio = float(np.exp(np.clip(logp[a] - old_lp, -10.0, 10.0)))
            ent = -float(np.sum(probs * logp))
            ents.append(ent)

            # Clipped PPO surrogate gradient w.r.t. logp[a]
            if adv >= 0:
                use_pg = ratio < (1.0 + clip_eps)
            else:
                use_pg = ratio > (1.0 - clip_eps)

            dlogits = np.zeros_like(logits)
            if use_pg:
                # Maximize ratio * adv => minimize -ratio * adv
                coeff = -ratio * adv / n
                dlogits -= coeff * probs
                dlogits[a] += coeff

            # Entropy bonus: maximize H(p) => minimize -ent_coef * H(p)
            # d(-H)/dlogit_i = p_i * (log p_i + H)
            dlogits += (ent_coef / n) * probs * (logp + ent)

            g = backward_one(params, cache, dlogits)
            for k in total_grads:
                total_grads[k] = (total_grads[k][0] + g[k][0], total_grads[k][1] + g[k][1])

        last_gn = optimizer.step(params, total_grads, max_grad_norm=1.0)

    return {
        'decisions': n,
        'entropy': float(np.mean(ents)) if ents else 0.0,
        'grad_norm': last_gn,
        'adv_mean': adv_mean,
        'adv_std': adv_std,
    }
