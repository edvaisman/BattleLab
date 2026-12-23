"""Check and compare a strict transfer request with the optional local response."""

from argparse import ArgumentParser
from collections import Counter
import gzip
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
from random import Random
import re
from statistics import mean

ROOT = Path(__file__).resolve().parents[4] / "benchmarks/v3/standing-orders/local"
FIELDS = ["v3_contested_ridge", "v4_wooded_valley", "v4_open_steppe", "v3_mixed_crossing"]
RIVALS = ["daring-v1", "balanced-v1"]
RULE = dict(trigger="pressure", sector=-1, reply="reinforce", seconds=60)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def start(i, pilot=False):
    b, k = divmod(i, 16)
    o, y = divmod(k, 8)
    return dict(
        field=FIELDS[b],
        rival=RIVALS[o],
        seed=(56000000 if pilot else 62000000) + 10000 * b + 1000 * o + y // 2,
        side=i % 2,
        start=920,
    )


def endpoint(ending, seat):
    require(
        ending["winner"] in (0, 1, 2)
        and ending["reason"]
        and 0 < ending["tick"] <= 12000
        and 0 <= min(ending["own"], ending["other"]) <= max(ending["own"], ending["other"]) <= 2400,
        "Outcome",
    )
    for a, b in [("losses", "withdrawn"), ("otherLosses", "otherWithdrawn")]:
        require(min(ending[a], ending[b]) >= 0 and ending[a] + ending[b] <= 1500, "Army strength")
    if ending["reason"] == "control-target":
        require(
            ending["winner"] != 2 and ending["own" if seat == ending["winner"] else "other"] == 2400,
            "Winning score",
        )
    if ending["reason"] == "control-time" and ending["own"] != ending["other"]:
        require(
            ending["winner"] == (seat if ending["own"] > ending["other"] else 1 - seat), "Control score"
        )


def result(arm, seat):
    endpoint(arm["ending"], seat)
    require(re.fullmatch("[a-f0-9]{64}", arm["digest"]), "Digest")


def validate_arm(r, key):
    seat = r["setup"]["side"]
    a = r[key]
    result(a, seat)
    info = a["record"]
    event = info.get("order")
    first = info.get("first")
    until = min(r["released"]["ending"]["tick"], a["ending"]["tick"])
    fx = a["effect"]
    require(fx["until"] == until, "Later ending")
    require(
        info["start"] >= 920
        and info["start"] % 100 == 20
        and info["expires"] == info["start"] + 1200
        and info["rule"] == (RULE if key == "strict" else dict(RULE, fallback="local")),
        "Changed permission",
    )
    require(
        0 <= info["blocked"] + int(bool(event)) <= info["reviews"] <= 12
        and info["blocked"] >= 0
        and bool(first) == bool(event or info["blocked"]),
        "Counts",
    )
    for notice in (event, first):
        if not notice:
            continue
        s = notice["signal"]
        require(
            s["cause"] == "pressure"
            and s["sector"] in (0, 1, 2)
            and s["source"] // 10 == seat
            and info["start"]
            < s["observed"]
            <= s["received"]
            <= notice["tick"]
            <= min(until, info["expires"])
            and notice["tick"] % 100 == 20
            and notice["tick"] - s["observed"] <= 180,
            "Unusable signal",
        )
    if not event or not event["changed"]:
        require(
            a["ending"] == r["released"]["ending"]
            and a["digest"] == r["released"]["digest"]
            and a["assigned"] == a["without"]
            and set(fx) == {"until"},
            "No-op diverged",
        )
    for work in (a["assigned"], a["without"]):
        require(
            len(work) == len({u["unit"] for u in work})
            and all(
                u["unit"] // 10 == seat
                and u["slot"] in (0, 1, 2)
                and bool(u["task"])
                and isfinite(u["x"])
                and isfinite(u["z"])
                for u in work
            ),
            "Invalid assignment",
        )
    if not event:
        require(
            all(
                not a[k] for k in ("assigned", "without", "changed", "replacements", "omitted", "travel")
            ),
            "Arbitrary work",
        )
        return
    t = event["tick"]
    slot = event["signal"]["sector"]
    require(t >= first["tick"] and info["reviews"] <= (t - info["start"]) // 100, "Fire time")
    local = event.get("local")
    if local:
        options = local["options"]
        require(
            key == "local"
            and not event["transfers"]
            and local["choice"] in options
            and set(options) <= {"protect", "press"}
            and len(options) == len(set(options)),
            "Illegal fallback",
        )
        require(
            event["changed"] != (event["original"] == dict(id=local["choice"], focus=slot)),
            "False local change",
        )
    else:
        moves = event["transfers"]
        require(
            moves
            and all(
                z["to"] == slot
                and z["unit"] // 10 == seat
                and z["from"] != slot
                and any(u["slot"] == slot and u["unit"] == z["unit"] for u in a["assigned"])
                for z in moves
            ),
            "Missing reinforcement",
        )
    received = [u["unit"] for u in a["assigned"] if u["slot"] == slot and u not in a["without"]]
    omitted = [
        u["unit"]
        for u in a["without"]
        if u["slot"] == slot and u not in a["assigned"] and u["unit"] not in received
    ]
    require(
        received == a["replacements"]
        and omitted == a["omitted"]
        and sorted(set(received + omitted)) == a["changed"] == [q["unit"] for q in a["travel"]],
        "Changed field work",
    )
    for travel in a["travel"]:
        at = travel["firstAt"]
        require(
            travel["name"]
            and 0 <= travel["samples"] <= 40
            and 0 <= travel["max"] < 10000
            and (at is not None) == (travel["max"] > 0.001)
            and travel["through"] <= min(until, t + 400)
            and (at is None or (t < at <= travel["through"] and at % 10 == 0 and travel["samples"] > 0)),
            "Motion",
        )
    for name, at in fx.items():
        require(
            t <= at <= until and (name not in ("own", "rival", "counter") or at % 100 == 20),
            "Pre-order effect",
        )
    require(
        ("rival" not in fx or fx["rival"] > t)
        and ("counter" not in fx or "rival" in fx and fx["counter"] > fx["rival"]),
        "Concurrent opponent reaction",
    )
    if a["changed"]:
        require(fx.get("own") == t, "Unobserved work change")


def validate(r, i, pilot=False):
    require(r["index"] == i and r["setup"] == start(i, pilot), "World")
    if "early" in r:
        require(set(r) == {"index", "setup", "early"}, "Early game")
        endpoint(r["early"], r["setup"]["side"])
        return
    result(r["released"], r["setup"]["side"])
    for key in ("strict", "local"):
        validate_arm(r, key)
    x, y = r["strict"], r["local"]
    p, q = x["record"], y["record"]
    require(p["start"] == q["start"] and p.get("first") == q.get("first"), "Different signals")
    if not q.get("order", {}).get("local"):
        require(
            all(x[k] == y[k] for k in ("ending", "digest", "assigned", "without", "travel", "effect"))
            and p.get("order") == q.get("order"),
            "Non-local mismatch",
        )
    else:
        require("order" not in p or p["order"]["tick"] > q["order"]["tick"], "Bypassed legal help")


def gamepoint(e, seat):
    return 0.5 if e["winner"] == 2 else int(e["winner"] == seat)


def value(r, key):
    z = r.get(key, {})
    e = r["early"] if "early" in r else z["ending"]
    action = z.get("record", {}).get("order", {})
    travel = z.get("travel", [])
    return dict(
        score=gamepoint(e, r["setup"]["side"]),
        losses=e["losses"],
        withdrawn=e["withdrawn"],
        marginTicks=e["own"] - e["other"],
        changed=int(bool(z.get("changed"))),
        issued=int(bool(action)),
        assigned=int(bool(z.get("replacements"))),
        omitted=int(bool(z.get("omitted"))),
        response=int("rival" in z.get("effect", {})),
        moving=int(any(w["firstAt"] is not None for w in travel)),
        accepted=len(z.get("replacements", [])),
        missing=len(z.get("omitted", [])),
        motions=sum(w["firstAt"] is not None for w in travel),
        agreements=int(bool(action) and not action["changed"]),
    )


def diff(r, name):
    return value(r, "local")[name] - value(r, "strict")[name]


def describe(rows):
    def tally(key):
        return {k: sum(value(r, key)[k] for r in rows) for k in value(rows[0], key)}

    def paired(name):
        effects = [diff(r, name) for r in rows]
        return dict(
            higher=sum(d > 0 for d in effects),
            lower=sum(d < 0 for d in effects),
            same=effects.count(0),
            mean=mean(effects),
        )

    fallback = Counter()
    lost = []
    for r in rows:
        if "early" in r:
            continue
        s, l = r["strict"]["record"], r["local"]["record"]
        if q := l.get("order", {}).get("local"):
            fallback[q["choice"]] += 1
            if "order" in s:
                lost.append(r["index"])
    return dict(
        starts=len(rows),
        early=sum("early" in r for r in rows),
        signals=sum("early" not in r and "first" in r["strict"]["record"] for r in rows),
        localChoice=dict(fallback),
        laterHelp=lost,
        strict=tally("strict"),
        local=tally("local"),
        released=tally("released"),
        change={
            k: paired(k)
            for k in ("changed", "assigned", "moving", "score", "losses", "withdrawn", "marginTicks")
        },
    )


def summary(rows):
    require(len(rows) == 64, "Missing games")
    for i, r in enumerate(rows):
        validate(r, i)
    effects = [diff(r, "changed") for r in rows]
    pairs = [a + b for a, b in zip(effects[::2], effects[1::2], strict=True)]
    strata = [pairs[i : i + 4] for i in range(0, 32, 4)]
    rng = Random(62000)
    boot = sorted(sum(sum(rng.choices(c, k=4)) for c in strata) / 64 for _ in range(10000))
    group = {}
    for key, values in [("side", [0, 1]), ("field", FIELDS), ("rival", RIVALS)]:
        group[key] = {str(x): describe([r for r in rows if r["setup"][key] == x]) for x in values}
    return dict(
        all=describe(rows),
        groups=group,
        ci95=[boot[249], boot[9749]],
        better=[r["index"] for r in rows if diff(r, "score") > 0],
        worse=[r["index"] for r in rows if diff(r, "score") < 0],
    )


def archive(folder):
    rows = []
    for i in range(64):
        row = json.loads((folder / f"{i:02d}.json").read_bytes())
        validate(row, i)
        rows.append(row)
    stats = summary(rows)
    raw = "".join(
        json.dumps(r, separators=(",", ":"), sort_keys=True, allow_nan=False) + "\n" for r in rows
    ).encode()
    blob = bytearray(gzip.compress(raw, mtime=0))
    blob[9] = 255
    report = (
        json.dumps(
            dict(sha256=sha256(raw).hexdigest(), **stats), indent=2, sort_keys=True, allow_nan=False
        )
        + "\n"
    )
    for name, content in [("games.jsonl.gz", blob), ("results.json", report.encode())]:
        f = ROOT / name
        require(not f.exists() or f.read_bytes() == content, "Archive changed")
        if not f.exists():
            f.write_bytes(content)


def check_all():
    raw = gzip.decompress((ROOT / "games.jsonl.gz").read_bytes())
    stats = json.loads((ROOT / "results.json").read_bytes())
    require(sha256(raw).hexdigest() == stats.pop("sha256"), "Game log changed")
    rows = list(map(json.loads, raw.splitlines()))
    require(stats == summary(rows), "Estimates changed")
    return stats


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--pilot", type=Path)
    mode.add_argument("--partial", type=Path)
    mode.add_argument("--archive", type=Path)
    args = cli.parse_args()
    if args.pilot or args.partial:
        rows = []
        for f in sorted((args.pilot or args.partial).glob("??.json")):
            r = json.loads(f.read_bytes())
            validate(r, int(f.stem), bool(args.pilot))
            rows.append(r)
        require(len(rows) > 0, "Empty trial")
        print("Verified", len(rows), "starts")
        if args.pilot:
            print(describe(rows))
    else:
        if args.archive:
            archive(args.archive)
        stats = check_all()
        print(stats["all"])
        print("95% interval", stats["ci95"], "Favorable", stats["better"], "unfavorable", stats["worse"])
