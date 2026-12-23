"""Check the registered models against their data and export the CPU match inputs.

Use with the output directory of tools/neon/train.py. No game imports these models.
Comparisons on new terrain pool all splits of a separate, evaluation-only dataset.
"""
import argparse
import contextlib
import json
from pathlib import Path
import sys
import tempfile

import numpy as np
from pack import export_bundle
from train import (load_sequences, load_fp32_or_int8_checkpoint, evaluate, sha256_file,
                   param_count)

MODELS = [('both', 48), ('both', 118), ('both', 360), ('general', 118), ('commander', 118)]
INPUT_HASHES = ('9dce1a51d9d73d194d135ecfbccd987e278e1332a0aee3817c05c7d1a5bddc8a',
                'aefd17e08e06f18c5778f10577f1513b587ceb72d2771f091c6e315c50c911e2')


def metrics(m):
    return {role: {k: (round(v, 6) if k != "n" else v) for k, v in rec.items()}
            for role, rec in m.items() if rec["n"]}


def checked_export(directory, data, role, width, transfer=None):
    name = f"clean{width}_{role}"
    result = json.loads((directory / (name + "_summary.json")).read_text())
    settings = dict(name=name, H=width, A=2*width, params=param_count(width, 2*width),
                    epochs_configured=16, batch_size=32, seed=23057, lr=.0008, wd=.02,
                    patience=5, label_smoothing=0., clip_norm=1.)
    for k, v in settings.items():
        if result[k] != v:
            raise ValueError(f"{name}: expected {k} = {v}")
    if result['dataset']['sha256'] not in INPUT_HASHES or result['dataset']['role'] != role:
        raise ValueError("Unexpected training input")
    best = min(result['history'], key=lambda x: x['val_nll'])
    if best["epoch"] != result["best_epoch"] or result["best_checkpoint"]["epoch"] != best["epoch"]:
        raise ValueError("Wrong selection")
    paths = []
    for key in ['best_checkpoint', 'int8_export']:
        item = result[key]
        path = directory / 'checkpoints' / name / Path(item['file']).name
        if sha256_file(path) != item['sha256']:
            raise ValueError(f"Corrupt {name} {key}")
        paths.append(path)
    with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(sys.stderr):
        packed = Path(tmp) / "bundle.json"
        bundle = export_bundle(str(paths[1]), str(packed))
        if bundle["meta"]["source_fp32_sha256"] != result["best_checkpoint"]["sha256"]:
            raise ValueError("Export is not from this checkpoint")
        dest = directory / (name + ".json")
        if not dest.exists():
            with dest.open("xb") as out:
                out.write(packed.read_bytes())
        if sha256_file(packed) != sha256_file(dest):
            raise ValueError("Unexpected existing export")
    # The original v3 file and the exact-credit reconstruction provide identical
    # observations, actions and split IDs, including their sequence order.
    splits, _, meta = load_sequences(data, role=role)
    fp = load_fp32_or_int8_checkpoint(paths[0], width, 2*width)
    quantized = load_fp32_or_int8_checkpoint(paths[1], width, 2*width)
    measured = evaluate(fp, splits[2])
    for group, record in result['eval_sealed'].items():
        for key, expected in record.items():
            if abs(measured[group][key] - expected) > 1e-5:
                raise ValueError(f"{name} {group} {key} held-out mismatch")
    out = {**settings, 'rows': [meta[k + '_rows'] for k in ('dev', 'val', 'sealed')],
           'datasetSha256': result['dataset']['sha256'], 'fp32Sha256': result['best_checkpoint']['sha256'],
           'bundleSha256': sha256_file(dest), 'quantizedWeightSha256': bundle['weightsSha256'],
           'bestEpoch': best['epoch'], 'elapsedSeconds': result['total_time_s'],
           'trainLoss': [r['train_loss'] for r in result['history']],
           'validationNLL': [r['val_nll'] for r in result['history']],
           'heldOut': metrics(measured), 'heldOutInt8': metrics(evaluate(quantized, splits[2])),
           'memoryControls': {k: metrics(result['memory_controls']['sealed'][k])
                              for k in ('reset', 'shuffled')}}
    if transfer:
        shifted, _, info = load_sequences(transfer, role=role)
        mixed = [s for rows in shifted.values() for s in rows]
        out["mixedEvaluation"] = {
            "sha256": sha256_file(transfer), "rows": info['total_rows'],
            "int8": metrics(evaluate(quantized, mixed, batch_size=16)),
            "reset": metrics(evaluate(quantized, mixed, batch_size=16, memory_mode='reset'))}
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--transfer", type=Path)
    args = parser.parse_args()
    if sha256_file(args.data) not in INPUT_HASHES:
        raise ValueError("Wrong reference panel")
    if args.transfer:
        with np.load(args.transfer, allow_pickle=False) as d:
            if not (len(np.unique(d["game_id"])) == 60 and
                    (d["seed"] >= 68200000).all() and (d["seed"] < 68300000).all()):
                raise ValueError("Wrong transfer panel")
    print(json.dumps([checked_export(args.directory, args.data, role, h, args.transfer)
                      for role, h in MODELS], indent=2, allow_nan=False))
