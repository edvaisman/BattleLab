"""Check the three hold missions on the current, versioned matchup build.

Use the original 16/40/40 seeds in both seats. The second listing of
each battle is a reproducibility control, never a second outcome.
"""
import argparse
import json
from pathlib import Path
import re
from urllib.parse import parse_qs, urlsplit

SIZES = {"mixed": (16, [3000, 2000]), "challenge": (40, [250, 40]), "peer": (40, [40, 40])}
SOURCE = "60ecb839edcc24f542005ee74c772e30c014e003"
WEIGHTS = "2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd"


def records(path):
    lines = path.read_bytes()
    assert lines.endswith(b"\n")
    return [json.loads(t) for t in lines.splitlines()]


def verify(matches, links):
    games = {}
    for row in matches:
        board, seat, seed = row["board"], row["seat"], row["seed"]
        n, people = SIZES[board]
        assert row["version"] == "profiles-v4" and row["weights"] == WEIGHTS
        assert seed in range(31000000, 31000000 + n)
        assert row["people"] == people and seat in (0, 1)
        assert row["modes"][seat] == "neural-v2" and row["modes"][1-seat] == "fair"
        assert row["first"] == {} and "differingReview" not in row
        a, b = row["result"]
        assert a["winner"] in (0, 1, 2) and a["tick"] >= 20
        assert a["winner"] == b["winner"] and a["tick"] == b["tick"]
        assert all(re.fullmatch("[a-f0-9]{16}", r["digest"]) for r in (a,b))
        assert row["reviews"] == (a["tick"] + 80)//100
        assert len(row["orders"]) == 2 and min(row["orders"]) >= 0
        key = (board, seed, seat)
        assert key not in games
        games[key] = row
    assert len(games) == 192
    seen = set()
    for link in links:
        board, seat, seed = link["board"], link["seat"], link["seed"]
        data = games[board, seed, seat]
        assert seed == 31000000 and (board,seat) not in seen
        seen.add((board,seat))
        assert link["starts"] == int(board != "mixed")
        assert link["result"] == data["result"][link["starts"]]
        assert re.fullmatch("[a-f0-9]{64}", link["sha256"])
        parsed = urlsplit(link["suffix"])
        assert not (parsed.scheme or parsed.netloc or parsed.path or parsed.fragment)
        expected = {"field":["profiles-v4"],"view":["map"],"seed":[str(seed)],
                    "group":[f"side{seat}_1"],"mission":["ridge" if board=="mixed" else "relay"],
                    "engine":["command"],"generals":[".".join(data["modes"])]}
        if board == "mixed":
            expected["outriders"] = ["1"]
        if board == "peer":
            expected["opponent"] = ["peer"]
        assert parse_qs(parsed.query,strict_parsing=True,keep_blank_values=True) == expected
    assert len(seen) == 6
    totals = {}
    for board in SIZES:
        seats = []
        for side in (0,1):
            tests = [r for (b, _, i), r in games.items() if b == board and i == side]
            winners = [r["result"][0]["winner"] for r in tests]
            seats.append(dict(wins=winners.count(side), draws=winners.count(2), losses=winners.count(1-side),
                              reviews=sum(r["reviews"] for r in tests),
                              orders=sum(r["orders"][side] for r in tests),
                              replies=sum(r["orders"][1-side] for r in tests)))
        totals[board] = seats
    return dict(source=SOURCE, games=len(games), physicalRuns=2*len(games), totals=totals,
                matches=[games[k] for k in sorted(games)], links=sorted(links,key=lambda r:(r["board"],r["seat"])))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("links",type=Path)
    parser.add_argument("games",type=Path,nargs="+")
    args=parser.parse_args()
    if not __debug__:
        raise RuntimeError("Keep assertions enabled")
    out=verify([row for path in args.games for row in records(path)], records(args.links))
    print(json.dumps(out, separators=(',',':'), allow_nan=False))
