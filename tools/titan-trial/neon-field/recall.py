"""One altered choice per responsive review, keeping normal state updates."""

import argparse
from collections import Counter
import json
import re
from pathlib import Path
import subprocess
from time import monotonic

from evidence import check_all, history
from games import ROOT, require


def omission(v, level):
    return next(x for x in v["removed"] if x["omit"] == level)


def schedule(rows):
    seen = set()
    for i, item in enumerate(rows):
        if not item.get("counter"):
            continue
        data = item["counter"]
        for side in ("yes", "no"):
            v = data[side]
            s = item["job"]
            slot = None
            negative = False
            if not v["forced"]:
                local = omission(v, "local-memory")
                general = omission(v, "general-memory")
                require(not (local["work"] and general["work"]), "Overlapping levels")
                o = v["original"]
                if general["work"]:
                    slot = -1
                elif local["work"]:
                    (slot,) = [
                        j
                        for j, (a, b) in enumerate(zip(o["tactics"], local["tactics"], strict=True))
                        if a != b
                    ]
                elif s["map"] not in seen:
                    seen.add(s["map"])
                    negative = True
                    slot = next(
                        k
                        for k in [-1, 0, 1, 2]
                        if (o["choices"] if k < 0 else o["sector"][k]["choices"]) > 1
                    )
            yield dict(index=i, start=s, arm=side, tick=data["tick"], slot=slot, negative=negative)


def signature(value):
    return isinstance(value, str) and bool(re.fullmatch("[0-9a-f]{16}", value))


def check_end(x, job):
    history(x, 1500)
    clock = x["control"]
    winner = x["winner"]
    end = x["receipt"]["length"]
    require(
        type(winner) is int
        and winner in (0, 1, 2)
        and x["score"] == (0.5 if winner == 2 else int(winner == job["start"]["seat"]))
        and type(end) is int
        and job["tick"] <= end <= 8400,
        "Result",
    )
    require(
        len(clock) == 2 and all(type(t) is int and 0 <= t <= 2400 for t in clock) and sum(clock) <= end,
        "Clock",
    )
    require(set(x["life"]) == {"own", "other"}, "Missing army census")
    require(
        all(signature(v) for v in [x["digest"], x["receipt"]["body"], *x["receipt"]["orders"]]),
        "Incomplete history",
    )
    a, b = (k // 20 for k in clock)
    reason = x["reason"]
    if reason in ("alone", "disengaged"):
        require(winner in ((0, 1) if reason == "alone" else (2,)), "Wrong elimination result")
    else:
        require(max(clock) == 2400 or end == 8400, "Early stop")
        if a == b:
            require(
                winner == 2
                and reason in ("level-time", "empty")
                and (reason != "empty" or max(clock) == 0),
                "Wrong draw",
            )
        else:
            require(
                winner == int(b > a)
                and reason == ("control-target" if max(clock) == 2400 else "control-time"),
                "Wrong leader",
            )


def verify_row(data, job, item, source):
    require(data["job"] == job, "Job identity")
    base = data["stock"]
    side = job["arm"]
    v = item["counter"][side]
    prior = source["submitted"]["transfer" if side == "yes" else "noTransfer"]
    require(
        (base["winner"], base["score"], base["reason"], base["control"])
        == (prior["winner"], prior["seatWon"], prior["reason"], prior["controlTicks"]),
        "Archived result changed",
    )
    require(base["work"] == (v["jobs"] if v["forced"] else v["original"]["jobs"]), "Original assignment")
    require(
        {k: base[k] for k in ("receipt", "digest", "life")} == item[side],
        "Different unmodified trajectory",
    )
    expected = (
        {}
        if v["forced"]
        else {
            -1: v["original"]["choices"],
            **{i: x["choices"] for i, x in enumerate(v["original"]["sector"])},
        }
    )
    votes = data["votes"]
    require([x["slot"] for x in votes] == [k for k, n in expected.items() if n > 1], "Missing vote")
    altered = []
    for row in votes:
        ticks = row["times"]
        slot = row["slot"]
        require(
            len(row["choices"]) == expected[slot]
            and len({(c["action"], c["focus"]) for c in row["choices"]}) == expected[slot],
            "Wrong legal set",
        )
        require(
            ticks == sorted(set(ticks))
            and all(type(k) is int and k % 100 == 20 and 20 <= k < job["tick"] for k in ticks),
            "History order",
        )
        picks = row["picks"]
        require(
            len(picks) == 1 + len(ticks)
            and all(
                type(i) is int and 0 <= i < expected[slot]
                for i in [*picks, row["normal"], row["reverse"]]
            ),
            "Invalid lookback",
        )
        require(
            picks[-1] == row["normal"] and all(signature(row[k]) for k in ("input", "next")),
            "Incorrect reconstruction",
        )
        require(
            row["need"] == max((j + 1 for j, x in enumerate(picks) if x != picks[-1]), default=0),
            "Lookback mismatch",
        )
        active = row["choices"][picks[-1]]
        empty = row["choices"][picks[0]]
        o = v["original"]
        cleared = omission(v, "general-memory" if slot < 0 else "local-memory")
        for selection, ref in [(active, o), (empty, cleared)]:
            target = (ref["action"], ref["focus"]) if slot < 0 else (ref["tactics"][slot], -1)
            require(
                (selection["action"], selection["focus"]) == target, "Reconstruction missed decision"
            )
        if picks[0] != picks[-1]:
            altered.append(slot)
    target = job["slot"]
    require(
        altered == ([target] if target is not None and not job["negative"] else []),
        "Changed different slot",
    )
    require((target is not None) == ("altered" in data) == ("diff" in data), "Coverage")
    for k in ["stock"] + (["altered"] if target is not None else []):
        check_end(data[k], job)
    if target is None:
        return
    change = data["diff"]
    new = data["altered"]
    require(set(change) == {"own", "reply", "points", "troops", "move"}, "Missing trace")
    if job["negative"]:
        require(base == new and all(x is None for x in change.values()), "Non-null repeat")
        return
    require(
        new["work"] == omission(v, "general-memory" if target < 0 else "local-memory")["jobs"],
        "Wrong legal alternative",
    )
    t = job["tick"]
    end = min(x["receipt"]["length"] for x in (base, new))
    require(change["own"] == t and (change["reply"] is None or change["reply"] > t), "Timing")
    require(
        all(x is None or (type(x) is int and t <= x <= end) for x in change.values()),
        "Change before issue",
    )
    require(change["move"] is None or change["move"] % 5 == 0, "Off-sample movement")
    require(change["reply"] is None or change["reply"] % 100 == 20, "Off-cycle reply")
    seat = job["start"]["seat"]
    for key, i in (("own", seat), ("reply", 1 - seat)):
        if change[key] is not None:
            require(base["receipt"]["orders"][i] != new["receipt"]["orders"][i], "Orders identical")
    if any(change[k] is not None for k in ["points", "troops", "move"]):
        require(base["receipt"]["body"] != new["receipt"]["body"], "Identical physical history")


def collect(root):
    source, refs = check_all()
    entries = list(schedule(source))
    require(len(entries) == 60 and sum(j["negative"] for j in entries) == 2, "Source")
    root.mkdir(exist_ok=True, parents=True)
    t = monotonic()
    with subprocess.Popen(
        ["node", "--import", "tsx", "tools/titan-trial/neon-field/recall-worker.ts"],
        text=True,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    ) as worker:
        try:
            for k, job in enumerate(entries):
                file = root / f"{k:02d}.json"
                if file.exists():
                    verify_row(
                        json.loads(file.read_bytes()), job, source[job["index"]], refs[job["index"]]
                    )
                    continue
                worker.stdin.write(json.dumps(job) + "\n")
                worker.stdin.flush()
                line = worker.stdout.readline()
                require(line, "Worker exited")
                row = json.loads(line)
                scratch = file.with_suffix(".pending")
                scratch.write_text(line)
                verify_row(row, job, source[job["index"]], refs[job["index"]])
                scratch.rename(file)
                print(
                    k,
                    job["index"],
                    job["arm"],
                    job["slot"],
                    row["stock"]["winner"],
                    row.get("altered", {}).get("winner"),
                    round(monotonic() - t),
                    flush=True,
                )
        finally:
            worker.stdin.close()
        require(worker.wait() == 0, "Failure")
    return entries


def subset(rows):
    delta = [r["altered"]["score"] - r["stock"]["score"] for r in rows]

    def outcome(arm):
        s = [r[arm]["score"] for r in rows]
        return [s.count(i) for i in (1, 0.5, 0)]

    return dict(
        count=len(rows),
        stock=outcome("stock"),
        alternative=outcome("altered"),
        better=sum(x > 0 for x in delta),
        worse=sum(x < 0 for x in delta),
        unchanged=delta.count(0),
        sum=sum(delta),
        casualties=sum(
            r["altered"]["life"]["own"]["casualties"] - r["stock"]["life"]["own"]["casualties"]
            for r in rows
        ),
        withdrawn=sum(
            r["altered"]["life"]["own"]["withdrawn"] - r["stock"]["life"]["own"]["withdrawn"]
            for r in rows
        ),
        firstMove=sum(r["diff"]["move"] is not None for r in rows),
        firstReply=sum(r["diff"]["reply"] is not None for r in rows),
    )


def need(votes):
    return dict(
        votes=len(votes),
        stableSuffix=Counter(str(v["need"]) for v in votes),
        emptyChanges=sum(v["picks"][0] != v["normal"] for v in votes),
        reverseChanges=sum(v["reverse"] != v["normal"] for v in votes),
        nonmonotonic=sum(v["need"] > 0 and v["normal"] in v["picks"][: v["need"]] for v in votes),
    )


def report(rows):
    votes = [v for r in rows for v in r["votes"]]
    altered = [r for r in rows if "altered" in r and not r["job"]["negative"]]
    prior = lambda r: r["job"]["index"] == 33 and r["job"]["arm"] == "yes"
    friendly = [r for r in altered if r["job"]["slot"] != -1]
    require(
        len(friendly) == 14 and len(altered) == 15 and sum(prior(r) for r in altered) == 1, "Effects"
    )
    return dict(
        reviews=len(rows),
        noOption=sum(not r["votes"] for r in rows),
        controls=sum(r["job"]["negative"] for r in rows),
        army=need([v for v in votes if v["slot"] == -1]),
        commanders=need([v for v in votes if v["slot"] >= 0]),
        sensitive=need([v for v in votes if v["picks"][0] != v["normal"]]),
        all=subset(altered),
        other=subset([r for r in altered if not prior(r)]),
        onlyArmy=subset([r for r in altered if r["job"]["slot"] == -1]),
        onlyCommanders=subset(friendly),
        newCommanders=subset([r for r in friendly if not prior(r)]),
    )


def archive(folder):
    rows, refs = check_all()
    target = ROOT / "recall.jsonl"
    cases = list(schedule(rows))
    raw = (
        b"".join((folder / f"{i:02d}.json").read_bytes() for i in range(len(cases)))
        if folder
        else target.read_bytes()
    )
    data = [json.loads(line) for line in raw.splitlines()]
    for r, j in zip(data, cases, strict=True):
        verify_row(r, j, rows[j["index"]], refs[j["index"]])
    summary = report(data)
    for path, content in [
        (target, raw),
        (ROOT / "recall.json", (json.dumps(summary, indent=2, sort_keys=True) + "\n").encode()),
    ]:
        if folder and not path.exists():
            path.write_bytes(content)
        require(path.read_bytes() == content, "Archive mismatch")
    print(summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", type=Path)
    parser.add_argument("--archive", type=Path)
    opts = parser.parse_args()
    if opts.run:
        collect(opts.run)
    else:
        archive(opts.archive)
