"""Reproducible exporter: int8 .npz checkpoint -> compact base64 JSON bundle.

Zero-dependency browser-ready bundle format: `battlelab-star-gru-int8-b64-v1`.
Usage:
    python3 tools/neon/pack.py <input_int8.npz> <output_bundle.json>
"""
import base64
import hashlib
import json
import os
import sys
import numpy as np

TENSOR_ORDER = [
    "W_g", "b_g", "W_gg", "b_gg",
    "W_p", "b_p", "W_pg", "b_pg",
    "W_ih", "b_ih", "W_hh", "b_hh",
    "W_a1", "b_a1", "W_a2", "b_a2",
]


def export_bundle(npz_path: str, out_json: str) -> dict:
    with open(npz_path, "rb") as source:
        raw_npz = source.read()
    npz_sha = hashlib.sha256(raw_npz).hexdigest()
    d = np.load(npz_path, allow_pickle=False)
    meta = json.loads(str(d["meta_json"]))
    meta["source_file"] = os.path.basename(npz_path)
    meta["source_sha256"] = npz_sha

    chunks = []
    tensors_meta = {}
    offset = 0
    for name in TENSOR_ORDER:
        q = d[f"q_{name}"]
        if q.dtype != np.int8 or np.any(q == -128):
            raise ValueError(f"Invalid quantization of {name}")
        s = float(d[f"s_{name}"])
        if not (0 < s <= 1):
            raise ValueError(f"Invalid scale of {name}")
        b = q.reshape(-1).tobytes()
        chunks.append(b)
        tensors_meta[name] = {
            "shape": [int(x) for x in q.shape],
            "offset": offset,
            "length": len(b),
            "scale": s,
        }
        offset += len(b)

    packed_bytes = b"".join(chunks)
    bundle = {
        "format": "battlelab-star-gru-int8-b64-v1",
        "meta": meta,
        "tensorOrder": TENSOR_ORDER,
        "tensors": tensors_meta,
        "totalBytes": len(packed_bytes),
        "weightsSha256": hashlib.sha256(packed_bytes).hexdigest(),
        "weightsB64": base64.b64encode(packed_bytes).decode("ascii"),
    }
    raw_json = json.dumps(bundle, separators=(",", ":")).encode("utf-8")
    with open(out_json, "wb") as f:
        f.write(raw_json)
    d.close()
    print(f"{out_json}: {len(raw_json)} B, {offset} weights, NPZ sha256 {npz_sha}")
    return bundle


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print("Usage: python3 tools/neon/pack.py <input_int8.npz> <output_bundle.json>")
        sys.exit(2)
    export_bundle(sys.argv[1], sys.argv[2])
