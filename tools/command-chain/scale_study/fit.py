"""Run one or more scheduled pairs. Optimizer and log share one atomic checkpoint."""

from argparse import ArgumentParser
from collections import Counter
from contextlib import ExitStack
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from subprocess import Popen, PIPE
import time

import torch
from torch import nn

from learn import Actor, SMALL, bundle, improve
from .design import (
    BATCH,
    EPOCHS,
    ROLES,
    SCHEDULE,
    SEEDS,
    STEPS,
    TEAMS,
    config,
    export,
    fixture,
    packed,
    require,
    sha,
    timing,
    validate,
)


def games_for(proc, chunk):
    raw, requests = chunk
    for j, request in enumerate(requests):
        header = packed(request)
        if not j:
            # Serialize the large frozen model once per update, not per game.
            header = header[:-1] + b',"model":' + raw + b"}"
        proc.stdin.write(header + b"\n")
        proc.stdin.flush()
        line = proc.stdout.readline()
        if not line:
            raise RuntimeError("Self-play worker exited")
        yield json.loads(line)


def play(proc, chunk):
    return list(games_for(proc, chunk))


def atomic(path, data):
    stage = path.with_name(path.name + ".part")
    stage.write_bytes(data)
    stage.replace(path)


def optimizer_check(saved, models, k):
    require(set(saved) == set(ROLES), "Missing optimizer")
    for role in ROLES:
        params = list(models[role].parameters())
        opt = saved[role]
        require(
            len(opt["param_groups"]) == 1
            and opt["param_groups"][0]["lr"] == 0.003
            and opt["param_groups"][0]["params"] == list(range(len(params)))
            and len(opt["state"]) == len(params),
            "Wrong optimizer",
        )
        for i, p in enumerate(params):
            s = opt["state"][i]
            require(
                torch.isfinite(p).all()
                and s["step"].item() == k * EPOCHS
                and all(
                    s[key].shape == p.shape and torch.isfinite(s[key]).all()
                    for key in ("exp_avg", "exp_avg_sq")
                ),
                "Bad optimizer or trainable parameter",
            )


def models_for(conf):
    torch.manual_seed(conf["seed"])
    return nn.ModuleDict({name: Actor(conf["widths"][name]) for name in ROLES})


def train(folder, conf, until, workers):
    require(SMALL == list(SCHEDULE), "Changed curriculum")
    folder.mkdir(parents=True, exist_ok=True)
    state_path = folder / "latest.pt"
    manifest = folder / "config.json"
    if manifest.exists():
        require(manifest.read_bytes() == packed(conf), "Unexpected schedule on resume")
    else:
        require(not any(folder.iterdir()), "Nonempty training directory")
        atomic(manifest, packed(conf))
    models = models_for(conf)
    optim = {k: torch.optim.Adam(m.parameters(), lr=conf["lr"]) for k, m in models.items()}
    payload = packed(bundle(models))
    start = sha(payload)
    rows = []
    if state_path.exists():
        saved = torch.load(state_path, map_location="cpu", weights_only=True)
        require(saved["config"] == conf, "Checkpoint config")
        rows = saved["rows"]
        end = validate(conf, rows, len(rows))
        require(rows[0]["before"] == start and len(rows) <= until, "Initial model or update mismatch")
        models.load_state_dict(saved["weights"], strict=True)
        for role in ROLES:
            optim[role].load_state_dict(saved["optimizer"][role])
        optimizer_check(saved["optimizer"], models, len(rows))
        payload = packed(bundle(models))
        require(sha(payload) == end, "Checkpoint weights changed")
        del saved
    ledger = folder / "progress.jsonl"

    def report():
        return b"".join(packed(x) + b"\n" for x in rows)

    require(
        not ledger.exists() or report().startswith(ledger.read_bytes()),
        "Ledger conflicts with optimizer",
    )
    atomic(ledger, report())
    with ExitStack() as stack:
        if len(rows) < until:
            cmd = ["node", "--import", "tsx", "tools/command-chain/rollout.ts", "--scale", conf["size"]]
            agents = [stack.enter_context(Popen(cmd, stdin=PIPE, stdout=PIPE)) for _ in range(workers)]
            pool = stack.enter_context(ThreadPoolExecutor(max_workers=workers))
        for step in range(len(rows), until):
            tick = time.monotonic()
            work = [fixture(conf, i) for i in range(step * BATCH, (step + 1) * BATCH)]
            parts = [(payload, work[i::workers]) for i in range(workers)]
            games = sorted(
                [g for batch in pool.map(play, agents, parts) for g in batch], key=lambda x: x["seed"]
            )
            before = sha(payload)
            del parts
            choices = Counter()
            stats = {}
            for g in games:
                choices.update(g["choices"])
                require(not g.get("rival") and len(g["general"]) <= 2, "Unexpected opponent")
            if not step:
                stats["opening"] = [[g["audit"]["digest"], g["audit"]["orders"]] for g in games]
            matches = [
                [g[k] for k in ("id", "seed", "ticks", "winner", "reason", "sameOpening")] for g in games
            ]
            for key in ROLES:
                stats[key] = improve(models[key], optim[key], [{"paths": g[key]} for g in games], EPOCHS)
            payload = packed(bundle(models))
            del g, games
            stats.update(
                matches=matches,
                step=step + 1,
                choices=dict(choices),
                before=before,
                after=sha(payload),
                seconds=round(time.monotonic() - tick, 3),
            )
            rows.append(stats)
            validate(conf, rows, step + 1)
            if not step and conf["team"] in ("interval", "small"):
                other = (
                    folder.parent
                    / ("interval" if conf["team"] == "small" else "small")
                    / "progress.jsonl"
                )
                if other.exists() and other.stat().st_size:
                    timing(json.loads(other.read_bytes().splitlines()[0]), rows[0])
            states = {key: opt.state_dict() for key, opt in optim.items()}
            optimizer_check(states, models, step + 1)
            stage = folder / "next.pt"
            torch.save(
                dict(config=conf, rows=rows, weights=models.state_dict(), optimizer=states), stage
            )
            stage.replace(state_path)
            atomic(ledger, report())
            print(
                folder.name,
                step + 1,
                stats["seconds"],
                *[stats[k]["decisions"] for k in ROLES],
                max(stats[k]["max_logit_error"] for k in ROLES),
                flush=True,
            )
    if len(rows) == STEPS:
        target = folder / "frozen.json"
        data = export(payload, conf)
        require(not target.exists() or data == target.read_bytes(), "Changed final actor")
        atomic(target, data)
        print(conf["block"], folder.name, sha(data), flush=True)


def setup():
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    torch.set_default_dtype(torch.float64)


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("root", type=Path)
    cli.add_argument("--block", type=int, nargs="+", default=range(len(SEEDS)))
    cli.add_argument("--team", nargs="+", choices=TEAMS, default=TEAMS)
    cli.add_argument("--until", type=int, default=STEPS)
    cli.add_argument("--workers", type=int, default=1)
    args = cli.parse_args()
    require(1 <= args.until <= STEPS and 1 <= args.workers <= BATCH, "Invalid worker or update count")
    setup()
    for block in args.block:
        for team in args.team:
            c = config(block, team)
            train(
                args.root / ("pilot" if block == -1 else str(block)) / team, c, args.until, args.workers
            )
