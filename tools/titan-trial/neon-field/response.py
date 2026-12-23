"""Rerun both legal replies, preserving normal votes at every other review."""

from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import Popen, PIPE
from time import monotonic
import gzip
import json
from hashlib import sha256

from games import require, schedule, ROOT
from evidence import check_all, check


def scenario(i, e, take):
    j = e["job"]
    return dict(
        start=j,
        transfer=take,
        first=e["first"]["own"],
        reply=e["reply"]["tick"],
        counter=e["counter"] and e["counter"]["tick"],
        special=(i == 33),
    )


def active(e):
    return e["eligible"] and e["reply"] is not None


def mapped(v):
    return f"{v['tick']}/{v['side']}/{v['slot']}"


def assessment(job, rec, e):
    require(rec["job"] == job and job["start"] == e["job"], "Start changed")
    path = "yes" if job["transfer"] else "no"
    ref = e[path]
    a = rec["baseline"]
    require(
        a["test"] == "stock"
        and a["digest"] == ref["digest"]
        and a["receipt"] == ref["receipt"]
        and a["census"] == ref["life"],
        "Ordinary ending changed",
    )
    seat = job["start"]["seat"]
    opposite = 1 - seat
    r, c = job["reply"], job["counter"]
    for step, side, turn in zip(("reply", "counter"), (opposite, seat), a["reviews"], strict=True):
        if not e[step]:
            require(turn is None, "Extra review")
            continue
        previous = e[step][path]
        written = (previous if previous["forced"] else previous["original"])["jobs"]
        actual = sorted(
            ({k: z for k, z in u.items() if k != "tick"} for u in turn[side]), key=lambda u: u["unit"]
        )
        require(actual == written, "Original accepted assignment changed")
    if job["special"]:
        rows = a["readiness"]
        require(
            len(rows) == 8
            and [row["sight"] for row in rows] == [True, False] * 4
            and [row["stress"] for row in rows[2::2]] == [0.419999, 0.42, 0.420001]
            and all(p["stress"] == q["stress"] for p, q in zip(rows[::2], rows[1::2], strict=True)),
            "Bad sensitivity check",
        )
        require(
            rows[0]["work"]
            == [
                {k: w[k] for k in ("unit", "post", "method", "partner")}
                for w in a["reviews"][0][opposite]
            ],
            "Readiness control changed orders",
        )
    expected = {"job", "baseline", "rival"}
    if c:
        expected.update(["ours", "both"])
    if job["special"] and job["transfer"]:
        expected.add("spread")
    require(set(rec) == expected, "Unplanned or missing arm")
    for name, b in rec.items():
        if name == "job":
            continue
        test = "stock" if name == "baseline" else name
        require(
            b["test"] == test
            and b["winner"] in (0, 1, 2)
            and b["reason"]
            and b["ticks"] == b["receipt"]["length"]
            and len(b["digest"]) == 16
            and b["points"] == (0.5 if b["winner"] == 2 else int(b["winner"] == seat))
            and b["input"] == a["input"]
            and len(a["input"]) == 16,
            "Wrong outcome",
        )
        for v in b["census"].values():
            require(
                v["initial"] == 1500 == v["present"] + v["casualties"] + v["withdrawn"]
                and 0 <= v["routing"] <= v["present"]
                and min(v.values()) >= 0,
                "Bad casualty total",
            )
        require(len(b["reviews"]) == 2, "Bad receipts")
        for tick, turn in zip([r, c], b["reviews"], strict=True):
            if tick is None or tick > b["ticks"]:
                require(turn is None, "Review past ending")
            else:
                require(
                    len(turn) == 2 and all(w["tick"] == tick for k in turn for w in k),
                    "Wrong review time",
                )
        decisions = set()
        changed = []
        for vote in b["votes"]:
            uid = mapped(vote)
            k = vote["tick"]
            target = None
            if test in ("rival", "both") and uid == f"{r}/{opposite}/-1":
                target = "continue"
            if test in ("ours", "both") and uid == f"{c}/{seat}/-1":
                target = "continue"
            if test == "spread" and uid == "1520/0/1":
                target = "spread"
            names = vote["choices"]
            require(
                k in [r, c]
                and k <= b["ticks"]
                and len(names) > 1
                and uid not in decisions
                and 0 <= vote["index"] < len(names)
                and 0 <= vote["normal"] < len(names)
                and (
                    names.count(target) == 1 and names[vote["index"]] == target
                    if target
                    else vote["index"] == vote["normal"]
                ),
                "Unregistered intervention",
            )
            decisions.add(uid)
            if vote["normal"] != vote["index"]:
                changed.append(uid)
        if test == "stock":
            continue
        require(changed == b["changed"], "Incorrect list of substitutions")
        delta = b["diff"]
        if changed:
            start = int(changed[0].split("/")[0])
            require(
                all(d is None or start <= d <= min(a["ticks"], b["ticks"]) for d in delta.values()),
                "Effect before treatment or after shared horizon",
            )
            uid = changed[0]
            v = next(z for z in b["votes"] if mapped(z) == uid)
            orig = next(z for z in a["votes"] if mapped(z) == uid)
            require(orig == dict(v, index=v["normal"]), "Vote changed its own input or memory")
            index = 0 if start == r else 1
            other = seat if start == r else opposite
            require(a["reviews"][index][other] == b["reviews"][index][other], "Simultaneous response")
        else:
            require(
                all(a[k] == b[k] for k in a if k not in ("test", "readiness"))
                and not any(delta.values()),
                "No-op changed the battle",
            )
    if c:

        def same(x, y):
            require(dict(x, test=y["test"]) == y, "Combined null failed")

        if not rec["rival"]["changed"]:
            same(rec["ours"], rec["both"])
        if not any(z.startswith(str(c) + "/") for z in rec["both"]["changed"]):
            same(rec["rival"], rec["both"])


def collect(root, source, workers, available):
    require(1 <= workers <= 6, "Expected one to six workers")
    root.mkdir(exist_ok=True, parents=True)
    jobs = []
    for i, s in enumerate(schedule()):
        if i < 32:
            continue
        f = source / f"{i:02d}.json"
        if not f.exists() and available:
            continue
        e = json.loads(f.read_bytes())
        check(s, e)
        if active(e):
            for take in (True, False):
                jobs.append((i, e, scenario(i, e, take)))
    start = monotonic()

    def run(worker):
        with Popen(
            ["node", "--import", "tsx", "tools/titan-trial/neon-field/responses.ts"],
            stdin=PIPE,
            stdout=PIPE,
            text=True,
        ) as p:
            try:
                for i, e, job in jobs[worker::workers]:
                    f = root / f"{i}-{int(job['transfer'])}.json"
                    if f.exists():
                        assessment(job, json.loads(f.read_bytes()), e)
                        continue
                    p.stdin.write(json.dumps(job) + "\n")
                    p.stdin.flush()
                    line = p.stdout.readline()
                    require(line, "Unfinished study on " + str(f))
                    rec = json.loads(line)
                    temp = f.with_suffix(".pending")
                    temp.write_text(line)
                    assessment(job, rec, e)
                    temp.replace(f)
                    print(
                        f.name,
                        [(k, arm["winner"]) for k, arm in rec.items() if k != "job"],
                        f"{monotonic() - start:.1f}s",
                        flush=True,
                    )
            finally:
                p.stdin.close()
            require(not p.wait(), "Worker failed")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(run, range(workers)))


def checked(root=None):
    evidence, _ = check_all()
    jobs = [
        (i, e, scenario(i, e, take))
        for i, e in enumerate(evidence)
        if i >= 32 and active(e)
        for take in (True, False)
    ]
    target = ROOT / "responses.jsonl.gz"
    if root:
        raw = b"".join((root / f"{i}-{int(j['transfer'])}.json").read_bytes() for i, e, j in jobs)
    else:
        raw = gzip.decompress(target.read_bytes())
    rows = list(map(json.loads, raw.splitlines()))
    for row, (_, e, j) in zip(rows, jobs, strict=True):
        assessment(j, row, e)
    if root:
        require(not target.exists() or gzip.decompress(target.read_bytes()) == raw, "Archive conflict")
        if not target.exists():
            target.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))
    print("Verified", len(rows), "arms on", len(evidence[32:]), "paired starts", sha256(raw).hexdigest())
    return rows


if __name__ == "__main__":
    ap = ArgumentParser(description=__doc__)
    ap.add_argument("--run", type=Path)
    ap.add_argument("--source", type=Path)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--available", action="store_true")
    ap.add_argument("--archive", type=Path)
    cfg = ap.parse_args()
    if cfg.run:
        require(cfg.source, "Provide receipt directory")
        collect(cfg.run, cfg.source, cfg.workers, cfg.available)
    else:
        checked(cfg.archive)
