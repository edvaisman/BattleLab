"""Qualify and reconstruct all actor pairs, never cherry-pick by game score."""

from argparse import ArgumentParser
import gzip
import json
from pathlib import Path
from field_archive import lines, save
from field_credit import PIN, RELEASED, checksum
from field_verify import unpack
from .design import (
    PATH,
    ROLES,
    SEEDS,
    TEAMS,
    STEPS,
    BATCH,
    config,
    export,
    packed,
    require,
    sha,
    timing,
    validate,
)

MODELS = PATH / "teams"
CHUNK = 760000
MANIFEST = MODELS / "index.json"


def code(k, arm):
    return f"{k}-{arm}"


def pairs():
    for k in range(len(SEEDS)):
        for arm in TEAMS:
            yield k, arm


def describe(conf, rows, blob):
    end = validate(conf, rows, STEPS)
    require(export(blob, conf) == blob, "Not a frozen, six-decimal actor")
    return dict(
        config=conf,
        initial=rows[0]["before"],
        trained=end,
        sha256=sha(blob),
        bytes=len(blob),
        parts=(len(blob) + CHUNK - 1) // CHUNK,
        games=len(rows) * BATCH,
        ticks=sum(r[2] for row in rows for r in row["matches"]),
        decisions={k: sum(r[k]["decisions"] for r in rows) for k in ROLES},
        maxLogitError=max(row[k]["max_logit_error"] for row in rows for k in ROLES),
        updateSeconds=round(sum(row["seconds"] for row in rows), 3),
    )


def store_pair(raw, conf, rows):
    k, t = conf["block"], conf["team"]
    name = code(k, t)
    meta = describe(conf, rows, raw)
    for i, start in enumerate(range(0, len(raw), CHUNK)):
        part = raw[start : start + CHUNK]
        data = bytearray(gzip.compress(part, mtime=0))
        data[9] = 255
        require(len(data) < 400000 and gzip.decompress(data) == part, "Corrupt policy chunk")
        save(MODELS / f"{name}-{i:02d}.gz", bytes(data))
    meta["ledger"] = lines(MODELS / f"{name}.jsonl.gz", rows)
    return meta


def material(name, meta):
    parts = meta["parts"]
    require(1 <= parts <= 20, "Policy partition")
    data = bytearray()
    for i in range(parts):
        with gzip.open(MODELS / f"{name}-{i:02d}.gz", "rb") as f:
            b = f.read(CHUNK + 1)
            require(
                0 < len(b) <= CHUNK and (len(b) == CHUNK or i == parts - 1), "Short or extra weights"
            )
            data.extend(b)
    require(sha(data) == meta["sha256"] and len(data) == meta["bytes"], "Changed frozen weights")
    return bytes(data)


def publish(root):
    import torch
    from .fit import setup, optimizer_check, models_for, bundle

    setup()
    results = {}
    for k, arm in pairs():
        name = code(k, arm)
        conf = config(k, arm)
        loc = root / str(k) / arm
        saved = torch.load(loc / "latest.pt", map_location="cpu", weights_only=True)
        rows = saved["rows"]
        end = validate(conf, rows, STEPS)
        require(
            saved["config"] == conf
            and (loc / "config.json").read_bytes() == packed(conf)
            and (loc / "progress.jsonl").read_bytes() == b"".join(packed(x) + b"\n" for x in rows),
            "Damaged training evidence",
        )
        m = models_for(conf)
        require(rows[0]["before"] == sha(packed(bundle(m))), "Wrong initialization")
        m.load_state_dict(saved["weights"], strict=True)
        optimizer_check(saved["optimizer"], m, STEPS)
        full = packed(bundle(m))
        require(sha(full) == end, "Checkpoint and log differ")
        final = export(full, conf)
        require(final == (loc / "frozen.json").read_bytes(), "Wrong export")
        results[name] = store_pair(final, conf, rows)
        print(name, results[name]["sha256"], flush=True)
    save(MANIFEST, (json.dumps(results, indent=2, sort_keys=True) + "\n").encode())


def verify():
    entries = json.loads(MANIFEST.read_bytes())
    require(checksum(RELEASED) == PIN, "Updated released opponent")
    require(set(entries) == {code(k, t) for k, t in pairs()}, "Wrong teams")
    initial = {}
    for k, arm in pairs():
        name = code(k, arm)
        meta = entries[name]
        part = meta["ledger"]
        require(part["file"] == name + ".jsonl.gz" and part["rows"] == STEPS, "Ledger mismatch")
        rows = unpack(MODELS, [part])
        initial[k, arm] = rows[0]
        require(
            meta == dict(**describe(config(k, arm), rows, material(name, meta)), ledger=part),
            "Training summary mismatch",
        )
    for k in range(len(SEEDS)):
        timing(initial[k, "interval"], initial[k, "small"])
    require(
        len({v["sha256"] for v in entries.values()}) == len(entries)
        and len({v["initial"] for v in entries.values()}) == 3 * len(SEEDS),
        "Repeated fit",
    )
    return entries


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--archive", type=Path)
    args = p.parse_args()
    if args.archive:
        publish(args.archive)
    out = verify()
    print(
        "Verified",
        len(out),
        "teams,",
        sum(r["games"] for r in out.values()),
        "games",
        checksum(MANIFEST),
    )
