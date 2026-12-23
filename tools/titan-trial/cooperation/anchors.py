"""Small reproducers for the two observer failures on the original 12 starts."""

from argparse import ArgumentParser
import json
from pathlib import Path

from matches import BENCH, fixed, get, read, require, save, schedule, source_hashes, validate

CASES = ((72, 73, 258, 259, 260), (90, 91, 273, 274, 275))
MODES = ("blind", "clean", "courseOnly", "stationOnly", "partial")


def assemble(take):
    jobs = schedule()
    rows = []
    for group in CASES:
        picks = {}
        for i, mode in zip(group, MODES, strict=True):
            r = take(i)
            validate(r, jobs[i][1])
            require(r["job"]["mode"] == mode, "Probe order changed")
            picks[mode] = r
        off = picks["blind"]
        for mode, row in picks.items():
            require(row["job"] == dict(off["job"], mode=mode), "Different fixtures")
        require(
            fixed(off) == fixed(picks["clean"])
            and off["legacy"]["digest"] == picks["clean"]["legacy"]["digest"],
            "Observer intervention",
        )
        rows.append(picks)
    return dict(sources=source_hashes(), games=rows)


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--record", type=Path)
    args = p.parse_args()
    target = BENCH / "anchors.json"
    if args.record:
        require(get(args.record / "source.json") == source_hashes(), "Different worker")
        contents = assemble(lambda i: get(args.record / f"{i:03d}.json"))
        save(target, (json.dumps(contents, indent=2) + "\n").encode())
    else:
        rows = read()
        contents = assemble(lambda i: rows[i])
    require(get(target) == contents, "Observer controls changed")
    for case in contents["games"]:
        for mode, row in case.items():
            print(
                mode,
                row["legacy"]["winnerArmyId"],
                row["legacy"]["ticks"],
                row["legacy"]["digest"],
                row["firstChange"],
            )
