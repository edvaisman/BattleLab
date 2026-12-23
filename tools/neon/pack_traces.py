"""Build a reproducible imitation set from collected games and verify the R5 comparison.

Creates arrays for the minimum observed group and plan widths, with no
truncation and no label clamping. Keep only the corrected decision credits.
Training consumes neither rewards nor success flags as inputs.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from train import validate_rows

MAPS = {"neon_four_bells_standard": 0, "neon_long_orchard_wooded": 1, "neon_salt_plain_standard": 2,
        "v4_paired_ridge": 10, "v4_paired_crossing": 11, "v4_paired_steppe": 12,
        "v4_paired_valley": 13, "v4_supply_lines": 14}


def expected_seeds(panel):
    if panel == "reference":
        bases, counts, maps = [57100000, 57240000, 57270000], [84, 18, 18], [
            "neon_four_bells_standard", "neon_salt_plain_standard", "neon_long_orchard_wooded"]
    elif panel == "transfer":
        bases, counts, maps = [68200000, 68240000, 68270000], [8, 2, 2], list(MAPS)[3:]
    else:
        raise ValueError("Unknown experiment")
    return {(split, name, start + 1000*(j+1)+i)
            for split, start in enumerate(bases) for j, name in enumerate(maps) for i in range(counts[split])}


def identity(seq):
    # Exactly Neon's R5-T2 deduplication on rounded legal inputs and teacher
    # decisions. Repeated observations in separate sequences remain intact.
    h = hashlib.blake2b(digest_size=16)
    h.update(str(seq["slot"]).encode())
    for step in seq["steps"]:
        obs = hashlib.blake2b(digest_size=16)
        obs.update(str(seq["slot"] < 0).encode())
        for key in ["context", "groups", "plans"]:
            obs.update(np.asarray(step[key], dtype=np.float16).tobytes())
        obs.update(np.asarray([step["action"], len(step["plans"])], dtype=np.int32).tobytes())
        h.update(obs.digest())
    return h.digest()


def pack(games):
    panel = games[0]["panel"]
    games = sorted(games, key=lambda g: (g["split"], g["map"], g["seed"]))
    expected = expected_seeds(panel)
    actual = {(g["split"], g["map"], g["seed"]) for g in games}
    if actual != expected or len(games) != len(expected):
        raise ValueError("Incomplete, mixed or duplicated schedule")
    seqs, seen = [], set()
    for i, g in enumerate(games):
        if (g["panel"] != panel or g["winner"] not in (0, 1, 2) or not g["reason"]
                or g["maxError"] >= 1e-10 or not g["sequences"]):
            raise ValueError(f"Broken game {i}")
        for seq in g["sequences"]:
            key = identity(seq)
            if key in seen:
                continue
            seen.add(key)
            seqs.append((i, seq))
    def maximum(key):
        return max(len(r[key]) for _, seq in seqs for r in seq["steps"])
    m, k = maximum("groups"), maximum("plans")
    n = sum(len(seq["steps"]) for _, seq in seqs)
    data = {
        "context": np.zeros((n, 32), np.float32),
        "groups": np.zeros((n, m, 40), np.float32), "group_mask": np.zeros((n, m), np.uint8),
        "plans": np.zeros((n, k, 56), np.float32), "legality_mask": np.zeros((n, k), np.uint8),
    }
    for key in ("action n_plans n_groups seq_start seq_id game_id seed side slot_id is_general tick map_id "
                "world_family_id split_id teacher_id outcome disrupted is_winner_side winner_army_id is_draw").split():
        data[key] = np.zeros(n, dtype=np.int32)
    data["reward"] = np.zeros(n, np.float64)
    old = np.zeros(n, np.float32)
    i = 0
    for sid, (game_id, seq) in enumerate(seqs):
        g = games[game_id]
        who, slot = seq["side"], seq["slot"]
        winner = g["winner"]
        for j, row in enumerate(seq["steps"]):
            if len(row["context"]) != 32 or not 0 <= row["action"] < len(row["plans"]):
                raise ValueError("Malformed decision")
            data["context"][i] = row["context"]
            for field, mask, width in [("plans", "legality_mask", 56), ("groups", "group_mask", 40)]:
                size = len(row[field])
                if not size or any(len(v) != width for v in row[field]):
                    raise ValueError("Malformed " + field)
                data[field][i, :size] = row[field]
                data[mask][i, :size] = 1
                data["n_" + field][i] = size
            attrs = dict(action=row["action"], seq_id=sid, seq_start=int(j == 0), game_id=game_id, seed=g["seed"],
                         side=who, slot_id=slot, is_general=int(slot < 0), tick=row["tick"], map_id=MAPS[g["map"]],
                         world_family_id=game_id, split_id=g["split"], teacher_id=g["teachers"][who],
                         outcome=0 if winner == 2 else (1 if winner == who else -1),
                         disrupted=row["disrupted"], is_winner_side=int(winner == who),
                         winner_army_id=winner, is_draw=int(winner == 2), reward=row["reward"])
            for key, value in attrs.items():
                data[key][i] = value
            old[i] = row["historical"]
            i += 1
    validate_rows(data)
    # Compare after applying the same rounding to the exact and old values.
    rounded = (np.floor(data["reward"]*100000 + 0.5)/100000).astype(np.float32)
    report = dict(panel=panel, games=len(games), rows=n, groups=m, options=k, sequences=len(seqs),
                  splits=np.bincount(data["split_id"]).tolist(),
                  skippedIntervals=sum(g["skipped"] for g in games),
                  unfilteredPaths=sum(len(g["sequences"]) for g in games),
                  unfilteredActions=sum(len(s["steps"]) for g in games for s in g["sequences"]),
                  unfilteredChangedCredits=sum(g["changed"] for g in games),
                  changedCreditsRetainedAfterRounding=int((old != rounded).sum()),
                  unfilteredPathsWithDifferentTotals=sum(g["beforeFirst"] for g in games),
                  maxCreditSumError=max(g["maxError"] for g in games),
                  locksRequested=sum(g["hold"] for g in games),
                  locksAccepted=sum(g["held"] for g in games),
                  locksReleased=sum(g["released"] for g in games),
                  maps={name: int((data["map_id"] == j).sum()) for name, j in MAPS.items()
                        if j in data["map_id"]})
    return data, old, report


def compare(data, old, reference):
    counts = {}
    for key, value in data.items():
        b = reference[key]
        if key == "reward":
            value = old
        if key in ("groups", "group_mask", "plans", "legality_mask"):
            if b.shape[1] < value.shape[1] or np.any(b[:, value.shape[1]:]):
                raise ValueError("Unaccounted non-padding elements: " + key)
            b = b[:, :value.shape[1]]
        if b.shape != value.shape:
            raise ValueError(f"{key}: rebuilt {value.shape}, expected {b.shape}")
        counts[key] = int(np.count_nonzero(b != value))
    if any(counts.values()):
        raise ValueError("Mismatches " + json.dumps(counts))
    return len(counts)


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--compare", type=Path)
    cli.add_argument("--out", required=True, type=Path)
    cli.add_argument("logs", nargs="+", type=Path)
    args = cli.parse_args()
    games = []
    for path in args.logs:
        with path.open("rt") as file:
            games.extend(map(json.loads, file))
    data, old, report = pack(games)
    if args.compare:
        with np.load(args.compare, allow_pickle=False) as reference:
            report["checkedColumns"] = compare(data, old, reference)
            report["referenceSHA256"] = hashlib.sha256(args.compare.read_bytes()).hexdigest()
    with args.out.open("xb") as out:
        np.savez_compressed(out, **data)
    report["outputSHA256"] = hashlib.sha256(args.out.read_bytes()).hexdigest()
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
