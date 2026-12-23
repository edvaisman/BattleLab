"""Generate compact fixtures for checking the live inference port against Neon's NumPy model."""
import base64
import hashlib
import json
from pathlib import Path

import numpy as np

from model import StarGRUPolicy

ROOT = Path(__file__).resolve().parents[2]
FILES = {
    "neon-45-v1": "small",
    "neon-45-v2": "small2",
    "neon-113-v2": "large2",
}


def unpack(bundle):
    raw = base64.b64decode(bundle["weightsB64"], validate=True)
    assert hashlib.sha256(raw).hexdigest() == bundle["weightsSha256"]
    meta = bundle["meta"]
    model = StarGRUPolicy(meta["H"], meta["A"])
    assert model.num_params() == len(raw) == meta["num_params"]
    params = {}
    for name, spec in bundle["tensors"].items():
        weight = np.frombuffer(raw, np.int8, spec["length"], spec["offset"])
        params[name] = weight.astype(np.float32).reshape(spec["shape"]) * np.float32(spec["scale"])
        assert params[name].shape == model.params[name].shape
    assert params.keys() == model.params.keys()
    model.load_params(params)
    return model


def row(n, offset):
    return [((i * 17 + offset * 31) % 129 - 64) / 64 for i in range(n)]


def series(net, slot):
    h = np.zeros(net.H, np.float32)
    result = []
    for t in range(4):
        x = np.array([*row(32, 3 + t), int(slot < 0)], dtype=np.float32)
        g = np.array([row(40, 11 * t + i) for i in range(t + 1)], dtype=np.float32)
        p = np.array([row(56, 13 * t + i) for i in range(7 - t)], dtype=np.float32)
        logits, h = net.predict_single(
            x, g, np.ones(len(g), np.float32), p, np.ones(len(p), np.float32), h
        )
        result.append(dict(logits=logits.tolist(), memory=h.tolist()))
    return result


if __name__ == "__main__":
    data = []
    for mode, file in FILES.items():
        artifact = ROOT / f"packages/simulation-core/src/v3/chain/models/{file}.json"
        net = unpack(json.loads(artifact.read_text()))
        for slot in (-1, 2):
            data.append(dict(mode=mode, slot=slot, steps=series(net, slot)))
    out = ROOT / "benchmarks/v3/neon/parity.json"
    out.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(out, len(data), "sequences")
