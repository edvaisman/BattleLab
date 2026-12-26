"""Validate Build II drop 19 and prepare a local, offline inference check.

The game receives no Python process, untrusted code, pickled objects or optimizer
state. Run from the repo root with one BLAS thread and supply the directory with
Neon's three frozen artifacts and an empty or reusable scratch directory.
"""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np

HASHES = {
    "teacher_int8.npz": "4ab1aef10ed86c17086ed362a8521ef0cc9ca72973f987b497e965fbd3ca59f0",
    "distilled_league_int8.npz": "bc822945b5800e8d9418f5b40f448ec6c704ed7553432bc7aaa77cf6001c1c3c",
    "distilled_league_bundle.json": "a3a36eb661270e47973e9df577a30eafb3d4084b238cc00acbfb06f49d64ee80",
}


def read_arrays(path, count):
    with np.load(path, allow_pickle=False) as data:
        scales = json.loads(str(data["__scales__"]))
        if set(data) != set(scales) | {"__scales__"}:
            raise ValueError("Inconsistent quantization metadata")
        weights = {}
        for key, scale in scales.items():
            tensor = data[key]
            if tensor.dtype != np.int8 or not (0 < scale < 100) or tensor.min() < -127:
                raise ValueError(key)
            weights[key] = tensor.astype(np.float32) * np.float32(scale)
    if sum(v.size for v in weights.values()) != count:
        raise ValueError("Parameter count mismatch")
    return weights


def reference(w):
    """Float32 reference for all heads including the auxiliary value estimate."""
    rng = np.random.default_rng(68659999)
    def sigmoid(v):
        return 1 / (1 + np.exp(-np.clip(v, -30, 30)))

    def nodes(rows, stem):
        def p(suffix):
            return w[stem + "_" + suffix]
        a = np.tanh(rows @ p("w1") + p("b1"))
        encoded = a + np.tanh(a @ p("w2") + p("b2"))
        scores = (encoded @ p("q") + p("qb")).ravel()
        attention = np.exp(scores - scores.max())
        return encoded, (attention / attention.sum()) @ encoded

    samples = []
    for slot in [-1, 0, 2]:
        state = np.zeros(384, dtype=np.float32)
        for n, m in [(1, 2), (3, 7), (10, 23), (2, 2), (6, 5), (4, 12), (1, 3), (12, 10)]:
            def draw(shape):
                return rng.uniform(-1, 1, shape).astype(np.float32)
            c, g, p = draw(32), draw((n, 40)), draw((m, 56))
            board = np.tanh(c @ w["ctx_w"] + w["ctx_b"])
            _, friends = nodes(g, "grp")
            options, proposed = nodes(p, "pln")
            x = np.concatenate([board, friends, proposed, w["role_emb"][int(slot >= 0)]])
            a, b, d = np.split(x @ w["gru_wx"] + w["gru_bx"], 3)
            e, f, h = np.split(state @ w["gru_wh"] + w["gru_bh"], 3)
            update = sigmoid(b + f)
            state = (1 - update) * np.tanh(d + sigmoid(a + e) * h) + update * state
            joint = np.hstack([options, np.tile(state, (m, 1))])
            actor = np.tanh(joint @ w["act_w1"] + w["act_b1"])
            logits = (actor @ w["act_w2"] + w["act_b2"]).ravel()
            critic = np.tanh(state @ w["val_w1"] + w["val_b1"])
            value = sigmoid(critic @ w["val_w2"] + w["val_b2"])
            samples.append(dict(slot=slot, context=c.tolist(), groups=g.tolist(), plans=p.tolist(),
                                logits=logits.tolist(), value=float(value[0]), memory=state.tolist()))
    return samples


def stage(source, out):
    for name, h in HASHES.items():
        if hashlib.sha256((source / name).read_bytes()).hexdigest() != h:
            raise ValueError(f"Check source of {name}")
    teacher = read_arrays(source / "teacher_int8.npz", 2004228)
    student = read_arrays(source / "distilled_league_int8.npz", 45830)
    data = (source / "distilled_league_bundle.json").read_bytes()
    exported = json.loads(data)
    for key, tensor in student.items():
        role, layer = key.split(".")
        np.testing.assert_allclose(tensor, exported[role][layer], rtol=0, atol=5.1e-7)
    out.mkdir(exist_ok=True, parents=True)
    packed = b"".join(teacher[k].astype("<f4").tobytes() for k in sorted(teacher))
    (out / "teacher.f32").write_bytes(packed)
    (out / "student.json").write_bytes(data)
    samples = reference(teacher)
    (out / "reference.json").write_text(json.dumps(samples, separators=(",", ":")))
    print(json.dumps(dict(sources=HASHES, packed=hashlib.sha256(packed).hexdigest(),
                          decisions=len(samples), parameters=[2004228, 45830]), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    stage(args.source, args.out)
