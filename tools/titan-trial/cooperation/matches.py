"""Reproduce the submitted trials, observer controls and fresh recovery comparisons."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
from hashlib import sha256
import json
from pathlib import Path
from queue import Queue, Empty
from subprocess import Popen, PIPE
from threading import Event
from time import monotonic

HERE = Path(__file__).resolve().parent
BENCH = Path("benchmarks/v3/titan-trial/cooperation")
BOARDS = ("v3_contested_ridge", "v4_wooded_valley", "v4_open_steppe")
FIELDS = "kind board seed neuralSide generalMode".split()


def require(condition, msg):
    if not condition:
        raise ValueError(msg)


def get(p):
    return json.loads(p.read_bytes())


def schedule():
    result = []
    reported = get(BENCH / "reported.json")
    for series, cases in reported.items():
        for case in cases:
            job = {k: case[k] for k in FIELDS}
            result.append((series, dict(job, mode="submitted"), case))
    subset = reported["cmp_v1_minhold"]
    for example in subset:
        job = {k: example[k] for k in FIELDS}
        for kind, mode in [("v1", "blind"), ("v1", "clean"), ("stock", "clean")]:
            result.append((kind + "-" + mode, dict(job, kind=kind, mode=mode), None))
        if job["generalMode"] == "neural-v2":
            result.append(("player", dict(job, kind="v1", mode="clean", hold=True), None))
    for i in range(8):
        for board, name in enumerate(BOARDS):
            for n in (0, 1):
                for kind, mode in [("stock", "clean"), ("v1", "clean"), ("v1", "recover")]:
                    job = dict(
                        board=name,
                        seed=53_040_000 + 1000 * board + i,
                        neuralSide=n,
                        generalMode="neural-v2",
                        kind=kind,
                        mode=mode,
                    )
                    result.append(("fresh", job, None))
    require(len(result) == 246, "Different packet")
    # Previously the shadow planner could change the next movement target.
    # Isolate the two caches with deliberate negative controls and compare
    # restored observation to observer-off on every fresh neural baseline.
    for example in subset:
        job = {k: example[k] for k in FIELDS}
        for mode in ("courseOnly", "stationOnly", "partial"):
            result.append(("isolate", dict(job, kind="v1", mode=mode), None))
    result.extend(
        [
            ("blind-fresh", dict(job, mode="blind"), None)
            for series, job, _ in result
            if series == "fresh" and job["kind"] == "v1" and job["mode"] == "clean"
        ]
    )
    require(len(result) == 330, "Observer controls missing")
    return result


def validate(r, job):
    require(job == r["job"], "Wrong game")
    g = r["legacy"]
    require(
        all(g[k] == job[k] for k in FIELDS)
        and g["rules"] == "profiles-v8"
        and g["winnerArmyId"] in (0, 1, 2)
        and r["reason"]
        and 20 < g["ticks"] <= 9600
        and g["outcome"]
        == (
            "draw"
            if g["winnerArmyId"] == 2
            else "neural"
            if g["winnerArmyId"] == g["neuralSide"]
            else "stock"
        )
        and g["aliveN"] + g["lossesN"] == g["aliveS"] + g["killsN"] == 1500
        and len(r["orders"]) == len(g["digest"]) == 16
        and len(r["physical"]) == 64
        and r["held"] == (120 if job.get("hold") else 0)
        and r["released"] == int(bool(r["held"])),
        "Terminal or hold check failed",
    )
    for key, side in [("candidate", "N"), ("rival", "S")]:
        a = r[key]
        require(
            a["proposed"] == a["switched"] + a["stayed"] + a["rejected"]
            and a["proposed"] >= g["ordersProposed" + side]
            and a["switched"] + a["stayed"] == g["ordersAccepted" + side] == g["ordersExecuted" + side]
            and g["expiryViolations" + side] == g["lockOverrides" + side] == 0,
            "Bad tactical accounting",
        )
    a = r["candidate"]
    require(
        a["inferred"] == g["brainCalls"]
        and r["rival"]["inferred"] == 0
        and bool(a["inferred"]) == (job["kind"] != "stock")
        and a["disagreement"] == g["ignoredWithdraw"] <= g["stockWithdraw"]
        and a["replacement"] == (a["disagreement"] if job["mode"] == "recover" else 0)
        and a["replacement"]
        >= a["adoptedReplacement"]
        == a["switchedReplacement"] + a["continuedReplacement"],
        "Different inference or intervention",
    )
    if job["mode"] == "blind" or job["kind"] == "stock":
        require(not a["observerWrite"] and not g["stockCalls"], "Unexpected observer")
    else:
        require(g["stockCalls"] == a["inferred"], "Missing shadow")
    require(
        set(r["firstChange"]) == {k for k in ("observerWrite", "course", "station", "note") if a[k]}
        and all(0 < d["tick"] <= g["ticks"] for d in r["firstChange"].values()),
        "Missing observer trace",
    )
    if job["mode"] == "blind" or job["kind"] == "stock":
        require(not r["firstChange"], "Side effects with no observer")
    for side in ("own", "other"):
        people = r["census"][side]
        require(
            set(people) == {"present", "withdrawn", "casualties"}
            and sum(people.values()) == 1500
            and min(people.values()) >= 0,
            "Missing people",
        )
    u = r["recovery"]
    require(
        u["starts"] == u["completed"] + u["abandoned"] + u["unavailable"] + u["censored"]
        and all(0 <= u[k] <= u["completed"] for k in ("moreEnergy", "lessStress", "moved")),
        "Recovery count",
    )


def save(path, raw):
    path.parent.mkdir(exist_ok=True, parents=True)
    if path.exists():
        require(path.read_bytes() == raw, f"Conflicting result at {path}")
        return
    temp = path.with_suffix(".tmp")
    temp.write_bytes(raw)
    temp.replace(path)


def collect(engine, folder, workers, tasks):
    require(engine.resolve() != Path.cwd().resolve() and workers > 0, "Use a separate build")
    entry = HERE.relative_to(Path.cwd()) / "worker.ts"
    require((engine / entry).read_bytes() == (HERE / "worker.ts.in").read_bytes(), "Worker changed")
    sources = [
        entry,
        *(
            Path("packages/simulation-core/src/v3") / (name + ".ts")
            for name in ("tactics", "fieldState", "unitBrain", "unitBrainV2", "t1Harness")
        ),
    ]
    files = {str(k): sha256((engine / k).read_bytes()).hexdigest() for k in sources}
    save(folder / "source.json", (json.dumps(files, indent=2) + "\n").encode())
    queue = Queue()
    # Run the two known failures first. Archive in canonical schedule order.
    first = [72, 73, 90, 91, 258, 259, 260, 273, 274, 275]
    for i in first + [k for k in range(len(tasks)) if k not in first]:
        label, job, orig = tasks[i]
        dest = folder / f"{i:03d}.json"
        if dest.exists():
            validate(get(dest), job)
        else:
            queue.put((dest, label, job, orig))
    start = monotonic()
    stopped = Event()
    print("Remaining", queue.qsize(), flush=True)

    def work(_):
        if queue.empty():
            return
        with Popen(
            ["node", "--import", "tsx", str(entry)], cwd=engine, stdin=PIPE, stdout=PIPE, text=True
        ) as worker:
            try:
                while not stopped.is_set():
                    try:
                        path, label, job, expected = queue.get_nowait()
                    except Empty:
                        break
                    worker.stdin.write(json.dumps(job) + "\n")
                    worker.stdin.flush()
                    raw = worker.stdout.readline()
                    require(raw, "Stopped at " + str(job))
                    result = json.loads(raw)
                    validate(result, job)
                    save(path, raw.encode())
                    record = result["legacy"]
                    diff = [k for k in expected or () if record.get(k) != expected[k]]
                    print(
                        path.name,
                        label,
                        record["ticks"],
                        record["winnerArmyId"],
                        diff,
                        f"{monotonic() - start:.1f}s",
                        flush=True,
                    )
            except BaseException:
                stopped.set()
                raise
            finally:
                worker.stdin.close()
        require(worker.returncode == 0, "Worker failure")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(work, range(workers)))
    verify([get(folder / f"{i:03d}.json") for i in range(len(tasks))], tasks)
    parts = []
    for i in range(0, len(tasks), 80):
        raw = b"".join(
            (folder / f"{k:03d}.json").read_bytes() for k in range(i, min(i + 80, len(tasks)))
        )
        data = bytearray(gzip.compress(raw, mtime=0))
        data[9] = 255
        name = f"games-{i // 80 + 1}.jsonl.gz"
        save(BENCH / name, bytes(data))
        parts.append(dict(file=name, sha256=sha256(raw).hexdigest(), rows=len(raw.splitlines())))
    save(BENCH / "runs.json", (json.dumps(dict(parts=parts, files=files), indent=2) + "\n").encode())


def fixed(r):
    g = r["legacy"]
    return [
        r["physical"],
        r["orders"],
        r["accepted"],
        r["recovery"],
        r["reason"],
        r["census"],
        *(g[k] for k in ("winnerArmyId", "ptsN", "ptsS", "aliveN", "aliveS", "ticks")),
    ]


def verify(rows, tasks):
    differences = []
    clean = {}
    old = {}
    fresh = {}
    for result, (kind, job, expected) in zip(rows, tasks, strict=True):
        validate(result, job)
        key = job["board"], job["seed"], job["generalMode"], job["neuralSide"]
        if expected is not None:
            if result["legacy"] != expected:
                fields = [
                    k
                    for k in set(result["legacy"]) | set(expected)
                    if result["legacy"].get(k) != expected.get(k)
                ]
                differences.append(dict(job=job, fields=sorted(fields)))
            if job["kind"] == "v1":
                old[key] = result
        if kind == "v1-blind":
            clean[key] = result
        if kind == "v1-clean":
            natural = clean[key]
            require(
                fixed(natural) == fixed(result)
                and natural["legacy"]["digest"] == result["legacy"]["digest"],
                "Restored observer changes play",
            )
            require(old[key]["job"]["kind"] == "v1", "No reference")
        if kind == "fresh" and job["kind"] == "v1" and job["mode"] == "clean":
            require(key not in fresh, "Duplicate condition")
            fresh[key] = result
        if kind == "blind-fresh":
            pair = fresh.pop(key)
            require(
                fixed(pair) == fixed(result) and pair["legacy"]["digest"] == result["legacy"]["digest"],
                "Fresh observation changed play",
            )
    require(len(clean) == 12 and not fresh, "Missing controls")
    return differences


def source_hashes():
    # Run in the ordinary checkout. Generate bytes in memory only.
    from prepare import FIELD, ROOT, generate_t1

    files = {str(FIELD / k): sha256(v).hexdigest() for k, v in generate_t1(ROOT).items()}
    files[str(HERE.relative_to(ROOT) / "worker.ts")] = sha256(
        (HERE / "worker.ts.in").read_bytes()
    ).hexdigest()
    return files


def read():
    ledger = get(BENCH / "runs.json")
    require(ledger["files"] == source_hashes(), "The observed sources have changed")
    rows = []
    for i, part in enumerate(ledger["parts"]):
        require(
            part["file"] == f"games-{i + 1}.jsonl.gz" and part["rows"] == min(80, 330 - 80 * i) > 0,
            "Unexpected archive layout",
        )
        buf = gzip.decompress((BENCH / part["file"]).read_bytes())
        require(
            sha256(buf).hexdigest() == part["sha256"] and len(buf.splitlines()) == part["rows"],
            "Bad ledger",
        )
        rows.extend(json.loads(line) for line in buf.splitlines())
    return rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--workers", type=int, default=2)
    args = ap.parse_args()
    tasks = schedule()
    if args.out:
        collect(args.engine, args.out, args.workers, tasks)
    results = read()
    differences = verify(results, tasks)
    print("Verified", len(results), "submitted differences", len(differences))
    for difference in differences:
        print(difference)
