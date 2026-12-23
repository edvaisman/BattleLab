"""Reproduce per-person results and test what changes an individual review.

A removal experiment never writes back to the simulator. It asks whether
new instructions *at this particular review* depend on the observation.
"""

from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from math import isfinite
from pathlib import Path
from subprocess import Popen, PIPE
from time import monotonic
import json

from games import ROOT, SMALL, key, require, schedule, verify


def collect(folder, workers):
    require(1 <= workers <= 6, "Worker count out of range")
    folder.mkdir(exist_ok=True, parents=True)
    jobs = list(enumerate(schedule()))
    # Start with the first owner example and its changed opponent.
    jobs[32], jobs[33] = jobs[33], jobs[32]
    jobs = jobs[32:34] + jobs[:32] + jobs[34:]
    start = monotonic()

    def work(worker):
        with Popen(
            ["node", "--import", "tsx", "tools/titan-trial/neon-field/receipt.ts"],
            stdin=PIPE,
            stdout=PIPE,
            text=True,
        ) as process:
            try:
                for i, job in jobs[worker::workers]:
                    path = folder / f"{i:02d}.json"
                    if path.exists():
                        check(job, json.loads(path.read_bytes()))
                        continue
                    process.stdin.write(json.dumps(job) + "\n")
                    process.stdin.flush()
                    line = process.stdout.readline()
                    require(line, "Worker exited before completing " + str(key(job)))
                    record = json.loads(line)
                    scratch = path.with_suffix(".pending")
                    scratch.write_text(line)
                    check(job, record)
                    scratch.replace(path)
                    print(i, key(job), record.get("eligible"), f"{monotonic() - start:.1f}s", flush=True)
            finally:
                process.stdin.close()
            require(process.wait() == 0, "Worker failure")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(work, range(workers)))


def history(value, people, ref=None, result=None):
    require(
        len(value["digest"]) == 16
        and value["receipt"]["length"] >= 20
        and len(value["receipt"]["orders"]) == 2,
        "Incomplete receipt",
    )
    if result is not None:
        require(
            value["receipt"] == ref
            and value["digest"] == result["finalDigest"]
            and ref["length"] == result["endTick"],
            "Physical or order history changed",
        )
    for side in ("own", "other"):
        r = value["life"][side]
        require(
            all(type(n) is int and n >= 0 for n in r.values())
            and r["routing"] <= r["present"]
            and people == r["initial"] == r["present"] + r["casualties"] + r["withdrawn"],
            "Failed life cycle reconciliation",
        )


def order_list(branch):
    return branch["jobs"] if branch["forced"] else branch["original"]["jobs"]


def order_check(items):
    require(
        len({u["unit"] for u in items}) == len(items)
        and all(isfinite(u["x"]) and isfinite(u["z"]) and u["unit"] != u["partner"] for u in items),
        "Malformed instruction",
    )


def check_branch(r, tick, own):
    order_check(order_list(r))
    if r["forced"]:
        require(set(r) == {"forced", "jobs"}, "Unexpected choice on a forced review")
        return
    a = r["original"]
    require(
        len(a["offered"]) == a["choices"]
        and [a["action"], a["focus"]] in a["offered"]
        and a["lead"] >= 0
        and len(a["tactics"]) == len(a["sector"])
        and (a["choices"] > 1 or any(k["choices"] > 1 for k in a["sector"])),
        "Inconsistent menu",
    )
    require(
        len(r["situation"]) == len({u["unit"] for u in r["situation"]})
        and all(u["age"] >= 0 and u["people"] >= 0 for u in r["situation"]),
        "Wrong roster",
    )
    for item in a["jobs"]:
        require(sum(item["unit"] in c["members"] for c in a["sector"]) == 1, "Order outside command")
    signal = r["sight"]
    for obs in r["mail"] + ([signal] if signal else []):
        require(
            obs["observed"] <= obs["received"] <= tick
            and any(u["unit"] == obs["source"] for u in r["situation"])
            and tick - obs["observed"] <= (119 if obs is signal else 180),
            "Unauthorized observation",
        )
    expected = list(range(len(r["mail"])))
    if r["mail"]:
        expected.append("messages")
    if signal:
        expected.append("sight")
    if own:
        expected.extend(["general-memory", "local-memory", "memory"])
    expected.append("all")
    require([o["omit"] for o in r["removed"]] == expected, "Missing or repeated removal")
    for o in r["removed"]:
        order_check(o["jobs"])
        require(
            o["work"] == (o["jobs"] != a["jobs"])
            and o["command"] == any(o[name] != a[name] for name in ("action", "focus", "tactics")),
            "Unsubstantiated effect",
        )
        if o["omit"] in ("general-memory", "local-memory", "memory"):
            require(o["offered"], "Memory changed the army menu")
            if o["omit"] == "local-memory":
                require(
                    (o["action"], o["focus"]) == (a["action"], a["focus"]),
                    "Private local state influenced the General",
                )
        if o["omit"] == "all" and not r["mail"] and not signal:
            require(not o["work"] and not o["command"], "Failed empty control")


def check(job, rec, reference=None):
    require(job == rec["job"], "Wrong job")
    src = reference["submitted"] if reference else None
    if job["map"] in SMALL:
        for name, k in [("learned", "original"), ("scripted", "scripted"), ("once", "single")]:
            ref = result = None
            if src:
                ref = reference[k].copy()
                result = ref.pop("result") if k == "single" else src[name]
            history(rec[name], 40, ref, result)
        return
    eligible = rec["eligible"]
    if src:
        require(eligible == src["eligible"], "Changed eligibility")
    for name, mode in [("no", "noTransfer")] + ([("yes", "transfer")] if eligible else []):
        history(rec[name], 1500, reference[name] if src else None, src[mode] if src else None)
    if not eligible:
        require(set(rec) == {"job", "eligible", "no"}, "Choice fabricated")
        return
    diff = rec["first"]
    if reference:
        require(diff == reference["first"], "Timings changed")
    prior = diff["own"]
    end = min(rec[t]["receipt"]["length"] for t in ("yes", "no"))
    for name in ("reply", "counter"):
        step = rec[name]
        if name == "reply":
            require((step and step["tick"]) == diff["reply"], "Wrong first response tick")
        if not step:
            require(not rec["counter"], "No opponent response")
            break
        own = name == "counter"
        require(
            step["side"] == (job["seat"] if own else 1 - job["seat"])
            and prior < step["tick"] <= end
            and step["tick"] % 100 == 20,
            "Wrong clock or actor",
        )
        for mode in ("yes", "no"):
            check_branch(step[mode], step["tick"], own)
        require(order_list(step["yes"]) != order_list(step["no"]), "No distinct order")
        prior = step["tick"]


def check_all(folder=None):
    if folder:
        raw = b"".join((folder / f"{i:02d}.json").read_bytes() for i in range(64))
    archive = ROOT / "evidence.jsonl"
    if not folder:
        raw = archive.read_bytes()
    rows = [json.loads(line) for line in raw.splitlines()]
    refs = verify()
    for job, rec, ref in zip(schedule(), rows, refs, strict=True):
        check(job, rec, ref)
    if folder:
        require(not archive.exists() or archive.read_bytes() == raw, "Would replace existing evidence")
        archive.write_bytes(raw)
    return rows, refs


if __name__ == "__main__":
    ap = ArgumentParser(description=__doc__)
    ap.add_argument("--run", type=Path)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--archive", type=Path)
    cfg = ap.parse_args()
    if cfg.run:
        collect(cfg.run, cfg.workers)
    if cfg.archive or not cfg.run:
        print("Verified", len(check_all(cfg.archive)[0]), "observed starts")
