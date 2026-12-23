"""Compare the shipped pair, imitation and Gen 2 on the same actual starts.
Numbers are paired by seed and side. Digest histories include the duration of
the battle. Neither side of a mirrored start counts as an independent seed.
"""

import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re

TARGET = Path(__file__).resolve().parents[2] / "benchmarks/v3/neon/experience-runs.jsonl.gz"
OLD, WARM, LEARNED = "9b78151d1ad89335", "168f444c903e7342", "e7f79fcb1c112130"
TEAMS = dict(old=(OLD, OLD, 0), imitation=(WARM, WARM, 0), both=(LEARNED, LEARNED, 0),
             general=(LEARNED, OLD, 0), field=(OLD, LEARNED, 0), forgetGeneral=(LEARNED, LEARNED, 1),
             forgetField=(LEARNED, LEARNED, 2), forgetBoth=(LEARNED, LEARNED, 3))
ALIGNED = TARGET.with_name("matched-runs.jsonl.gz")
G3, A2, A3 = "9bf5af1194547de8", "127fb00943e0c07e", "e80731b3461387b6"
EXTRA = dict(original3=(G3, G3, 0), aligned2=(A2, A2, 0), aligned3=(A3, A3, 0),
             alignedHQ=(A3, OLD, 0), alignedField=(OLD, A3, 0), alignedReset=(A3, A3, 3))
MAPS = ["neon_four_bells_standard", "neon_salt_plain_standard", "neon_long_orchard_wooded",
        "neon_lantern_relay", "v4_supply_lines"]


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def jobs(teams):
    for i in range(26):
        if i < 14:
            seed, board = 68920000 + i, MAPS[i % 4 if i < 12 else 4]
        else:
            m, g = divmod(i - 14, 4)
            seed, board = 102850000 + m * 1000 + g // 2 * 10 + g % 2, MAPS[m]
        for seat in (0, 1):
            for team in teams:
                yield seed, board, seat, team


def check(rows, teams=TEAMS, paired=None):
    require(len(rows) == 26*2*len(teams), "Incomplete schedule")
    prefixes, openings, mirrors = {}, {}, {}
    if paired:
        prefixes.update((r["seed"],r["prefix"]) for r in paired)
    for r, spec in zip(rows, jobs(teams)):
        seed, board, seat, team = spec
        require((r["seed"], r["map"], r["seat"], r["team"]) == spec, spec)
        hq, field, mask = teams[team]
        require(r["fingerprint"] == f"new39/{hq}/{field}/{mask}" and r["reset"] == mask, spec)
        require(all(re.fullmatch("[a-f0-9]{16}", r[k]) for k in ("digest", "prefix", "first", "decisions")), spec)
        require(prefixes.setdefault(seed, r["prefix"]) == r["prefix"], "Changed predecision world")
        require(len(r["present"]) == len(r["resets"]) == len(r["choices"]) == 2, spec)
        require(all(type(n) is int and n >= 0 for n in r["present"] + r["resets"] + r["choices"]), spec)
        require(0 <= r["accepted"] <= r["delivered"] and 20 < r["tick"] <= 21600, spec)
        require(r["winner"] in (0, 1, 2) and r["reason"] in
                ("alone", "control-target", "control-time", "level-time", "expired", "denied", "empty"), spec)
        for j in range(2):
            require(r["resets"][j] <= (r["choices"][j] if mask & (1 << j) else 0), spec)
        if team in ("both", "aligned3") or mask:
            require(openings.setdefault((seed, seat), r["first"]) == r["first"], "Reset altered first decision")
        if team == "old":
            same = (r["tick"], r["present"], r["winner"], r["digest"])
            require(mirrors.setdefault(seed, same) == same, "Original vs original diverged across seats")


def outcome(r):
    return 0.5 if r["winner"] == 2 else int(r["winner"] == r["seat"])


def describe(rows, baseline="both"):
    by = {team: [r for r in rows if r["team"] == team] for team in (*TEAMS, *EXTRA)}
    reference = by[baseline]
    def report(rs):
        pairs = list(zip(rs, reference, strict=True))
        require(all((a["seed"], a["seat"]) == (b["seed"], b["seat"]) for a, b in pairs), "Matching error")
        diff = [outcome(a)-outcome(b) for a, b in pairs]
        counts = Counter(outcome(r) for r in rs)
        return dict(games=len(rs), wins=counts[1], draws=counts[.5], losses=counts[0],
                    accepted=sum(r["accepted"] for r in rs),
                    winsBySeat=[sum(outcome(r)==1 and r["seat"]==i for r in rs) for i in range(2)],
                    differentFirst=sum(a["first"] != b["first"] for a,b in pairs),
                    differentHistory=sum(a["decisions"] != b["decisions"] for a,b in pairs),
                    differentPresent=sum(a["present"] != b["present"] for a,b in pairs),
                    better=sum(v > 0 for v in diff), worse=sum(v < 0 for v in diff),
                    changedWinners=[[a["seed"], a["seat"], b["winner"], a["winner"]]
                                    for a,b in pairs if a["winner"] != b["winner"]])
    return {name: report(rs) for name, rs in by.items() if rs}


def analyze(original, matched=None):
    check(original)
    if matched is not None:
        check(matched, EXTRA, original)
    rows = original + (matched or [])
    reports = {
        "fresh": describe([r for r in rows if r["seed"] < 68920012]),
        "supply": describe([r for r in rows if 68920012 <= r["seed"] < 68920014]),
        "published": describe([r for r in rows if r["seed"] >= 102850000 and r["seat"] == r["seed"] % 2]),
        "reversed": describe([r for r in rows if r["seed"] >= 102850000 and r["seat"] != r["seed"] % 2]),
    }
    for k, expected in dict(general=8, field=7, both=6, forgetBoth=9).items():
        require(reports["published"][k]["wins"] == expected, "Reproduction disagrees with delivered data")
    if matched is not None:
        for k, expected in dict(alignedHQ=8, alignedField=7, aligned3=7, alignedReset=8).items():
            require(reports["published"][k]["wins"] == expected, "Reproduction disagrees with matched training")
        fresh = [r for r in rows if r["seed"] < 68920014]
        reports["sameGeneration"] = {
            "gen2": describe(fresh)["aligned2"],
            "gen3": describe(fresh, "original3")["aligned3"],
        }
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", type=Path, nargs="*")
    parser.add_argument("--matched", action="store_true", help="Import the sampling comparison")
    args = parser.parse_args()
    target = ALIGNED if args.matched else TARGET
    if args.files:
        data = "".join(p.read_text() for p in args.files)
    else:
        data = gzip.decompress(target.read_bytes()).decode()
    rows = [json.loads(line) for line in data.splitlines()]
    def read(path):
        return [json.loads(line) for line in gzip.decompress(path.read_bytes()).splitlines()]
    if args.matched:
        result = analyze(read(TARGET), rows)
    else:
        result = analyze(rows, read(ALIGNED) if ALIGNED.is_file() else None)
    if args.files:
        with target.open("xb") as output:
            output.write(gzip.compress(data.encode(), mtime=0))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
