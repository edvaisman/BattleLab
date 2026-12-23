"""Score the original and corrected archive-trained models with the current game.

Run the audit and fit stages before the primary or transfer stages. A report
on the old engine alone would not establish how these models play today.
"""

from argparse import ArgumentParser
from collections import Counter
import re
from pathlib import Path

from field_archive import save
from field_compare import seal
from field_credit import PIN, RELEASED, TEST, TRANSFER, checksum
from field_verify import get, require, unpack
from timing_eval import (
    MODES,
    PRIMARY,
    PROTOCOL,
    Study,
    archive,
    archive_training,
    run_team,
    validate,
    validate_training,
)
from timing_history import ARCHIVE, EXPECTED, EXPORTED, FIRST, checked

ROOT = PROTOCOL / "historical"
PLAN = Study(
    ROOT,
    {
        "primary": (100, 57_000_000, TEST, PRIMARY[1:]),
        "transfer": (100, 58_000_000, TRANSFER, MODES),
    },
    FIRST,
)


ORIGINAL_LEDGER = {
    "file": "original-ledger.jsonl.gz",
    "rows": 120,
    "sha256": "0ebb588dd4985b8855c77b03f91c677e7b81826e81adfaad970b781f05b3bcd2",
}
AUDITS = {
    "boundaries.json": "850237b8dbd5e3a70929516e053669c41201e9c9792c4f76039b7dbb64647a22",
    "current-engine.json": "2c270b7ad7704ace6397e42954d664503696a17e0592775b606cf4516dfcc13b",
}


def verify_ledger(history, step):
    """Compare all numerical values, sampled choices, game endings and optimizer outputs."""
    require(len(history) == step and 1 <= step <= 100, "Wrong length for reconstruction")
    original = unpack(ROOT, [ORIGINAL_LEDGER])

    def omit_runtime(row):
        return {k: v for k, v in row.items() if k != "seconds"}

    for i, item in enumerate(history):
        require(omit_runtime(item) == omit_runtime(original[i]), f"Historical update {i + 1} differs")


def require_audit(record, order_width):
    totals = Counter()
    for game in record["games"]:
        part = game["summary"]
        require(
            part["games"] == 1
            and part["decisions"] == part["generalDecisions"] + part["commanderDecisions"],
            "Unaccounted actions",
        )
        for name in ("general", "commander"):
            require(
                0 <= part.get(name + "Shifted", 0) <= part[name + "Decisions"], "Invalid change count"
            )
            require(0 <= part.get(name + "StartLeak", 0) <= part[name + "Paths"], "Invalid path count")
        for name, width in (("gameplay", 64), ("orders", order_width), ("world", 16)):
            require(
                re.fullmatch("[0-9a-f]{" + str(width) + "}", game[name]), "Invalid trajectory digest"
            )
        totals.update(part)
    require(totals == Counter(record["total"]), "Unmatched audit totals")


def compare_engines(ordinary, old, new):
    verify_ledger([ordinary], 1)
    require(
        ordinary["before"] == EXPECTED[0] and ordinary["after"] == EXPECTED[1], "Wrong original update"
    )
    matches = ordinary["matches"]
    require(
        len(matches) == 48
        and all(
            len(x["games"]) == 48 and x["raw"] == EXPECTED[0] and x["initial"] == EXPORTED[0]
            for x in (old, new)
        ),
        "Incomplete first batch",
    )
    require(
        matches == [r["outcome"] for r in old["games"]],
        "Historical engine failed to replicate ordinary matches",
    )
    # The historical engine uses an external passive SHA-256 recorder.
    # Today's engine can supply the ordinary 16-character order digest.
    require_audit(old, 64)
    require_audit(new, 16)
    for name in ["general", "commander"]:
        require(
            old["total"][name + "Decisions"] == ordinary[name]["decisions"]
            and old["total"][name + "Shifted"] > 0,
            "Mismatch or no contrast",
        )
    counts = Counter()
    changed = []
    for j, (a, b) in enumerate(zip(old["games"], new["games"], strict=True)):
        before, after = a["outcome"], b["outcome"]
        require(
            before[:2] == after[:2] and before[1] == FIRST + j and before[-1] == after[-1],
            "Different start",
        )
        counts.update(
            dict(
                games=1,
                different=int(before != after),
                tick=int(before[2] != after[2]),
                result=int(before[3] != after[3]),
                reason=int(before[4] != after[4]),
            )
        )
        if before[3] != after[3]:
            changed.append(
                dict(id=before[0], seed=before[1], historical=before[2:5], current=after[2:5])
            )
    return dict(engine=ARCHIVE, counts=counts, results=changed)


def engines(folder=None, pilot=None, current=None):
    if folder:
        require(
            pilot and current and current.resolve() != folder.resolve(),
            "Supply separate ordinary pilot and current-engine audit",
        )
        data = get(pilot / "policy-0001.json")
        require(
            data["version"] == 2 and checksum(pilot / "policy-0001.json") == EXPECTED[1],
            "Pilot is not the original update",
        )
        require(checksum(pilot / "policy-0000.json") == EXPECTED[0], "Different start")
        rows = (pilot / "progress.jsonl").read_bytes().splitlines()
        require(len(rows) == 1, "Expected one full first batch")
        # Omit the local run time, which varies with machine load.
        r = get(pilot / "progress.jsonl")
        r.pop("seconds", None)
        summary = compare_engines(r, get(folder / "boundaries.json"), get(current / "boundaries.json"))
        seal(ROOT / "ordinary-first.json", r)
        save(ROOT / "boundaries.json", (folder / "boundaries.json").read_bytes())
        save(ROOT / "current-engine.json", (current / "boundaries.json").read_bytes())
        seal(ROOT / "engines.json", summary)
    for name, digest in AUDITS.items():
        require(checksum(ROOT / name) == digest, "Audit differs from registered evidence")
    result = compare_engines(
        get(ROOT / "ordinary-first.json"),
        get(ROOT / "boundaries.json"),
        get(ROOT / "current-engine.json"),
    )
    require(get(ROOT / "engines.json") == result, "Different engines")
    print("Historical validation", result["counts"], flush=True)


def training(folder=None):
    engines()
    if folder:
        require(
            (ROOT / "boundaries.json").read_bytes() == (folder / "boundaries.json").read_bytes(),
            "Changed historical audit",
        )
        checked(folder)
        archive_training(folder, PLAN)
    pins = validate_training(PLAN)
    records = get(ROOT / "fits.json")
    interval, decision = [unpack(ROOT, [records[t]["log"]]) for t in MODES]
    verify_ledger(interval, 100)
    require(
        {k: v for k, v in interval[0].items() if k != "seconds"} == get(ROOT / "ordinary-first.json"),
        "Historical instrumentation changed the ordinary update",
    )
    require(
        interval[0]["choices"] == decision[0]["choices"]
        and interval[0]["after"] != decision[0]["after"],
        "No credit split at the first step",
    )
    require(
        all(interval[n - 1]["after"] == pin for n, pin in EXPECTED.items() if n), "Raw control changed"
    )
    require(
        all(pins[(n, "interval")] == EXPORTED[n] for n in [20, 40, 100])
        and pins[(100, "decision")] != PIN
        and checksum(RELEASED) == PIN,
        "Export changed",
    )
    print("Frozen historical, corrected:", *(pins[(100, t)] for t in MODES), flush=True)
    return pins


def main():
    p = ArgumentParser(description=__doc__)
    p.add_argument("--run", type=Path)
    p.add_argument("--pilot", type=Path)
    p.add_argument("--current", type=Path)
    p.add_argument("--workers", type=int, default=3)
    p.add_argument("--stage", nargs="+", choices=["audit", "fit", *PLAN.schedule], default=None)
    cfg = p.parse_args()
    if cfg.run and not cfg.stage:
        p.error("Specify the stages. Pin the fit before playing.")
    if cfg.workers <= 0:
        p.error("Positive worker count required")
    for stage in cfg.stage or ["audit", "fit", *PLAN.schedule]:
        if stage == "audit":
            engines(cfg.run, cfg.pilot, cfg.current)
        elif stage == "fit":
            training(cfg.run)
        else:
            pins = training()
            if cfg.run:
                require(
                    (ROOT / "boundaries.json").read_bytes()
                    == (cfg.run / "boundaries.json").read_bytes(),
                    "Training record changed",
                )
                for role in MODES:
                    require(
                        checksum(cfg.run / f"{role}-100.json") == pins[100, role], "Unregistered model"
                    )
                groups = {
                    name: run_team(cfg.run, stage, name, cfg.workers, PLAN)
                    for name in PLAN.schedule[stage][3]
                }
                archive(cfg.run, stage, groups, PLAN)
            validate(stage, pins, PLAN)


if __name__ == "__main__":
    main()
