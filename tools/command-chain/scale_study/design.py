"""Shared, immutable schedule for the three-size self-play comparison."""

import hashlib
import json
import math
from pathlib import Path

PATH = Path("benchmarks/v3/chain/field-credit/scale-study")
ROLES = ("general", "commander")
WIDTH = {"small": (40, 24), "medium": (96, 64), "large": (224, 128)}
COUNTS = {"small": 45830, "medium": 232646, "large": 1070918}
TEAMS = ("interval", *WIDTH)
SEEDS = (19001, 29003, 39007, 49009, 59011)
BATCH, STEPS, EPOCHS = 48, 100, 5
SCHEDULE = (
    "neon_four_bells_standard",
    "neon_salt_plain_standard",
    "v3_court",
    "neon_lantern_relay",
    "neon_long_orchard_clearing",
    "neon_north_market_peer_40v40",
    "neon_league_games",
    "neon_salt_plain_standard",
)


def require(ok, error):
    if not ok:
        raise ValueError(error)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def packed(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode()


def config(k, team):
    require(team in TEAMS and k in (*range(len(SEEDS)), -1), "Unexpected training block")
    size = "small" if team == "interval" else team
    return dict(
        block=k,
        team=team,
        size=size,
        widths=dict(zip(ROLES, WIDTH[size])),
        params=COUNTS[size],
        steps=STEPS,
        batch=BATCH,
        epochs=EPOCHS,
        lr=0.003,
        seed=SEEDS[k] if k >= 0 else 84077,
        first=9700000 + 10000 * k if k >= 0 else 9800000,
        schedule=list(SCHEDULE),
        feedback="interval" if team == "interval" else "decision",
    )


def fixture(conf, i):
    per, slot = divmod(i, len(SCHEDULE))
    return dict(
        id=SCHEDULE[slot],
        seed=conf["first"] + i,
        sampleSeed=conf["seed"] + i,
        sameOpening=(per + slot) % 3 == 0,
        feedback=conf["feedback"],
        auditTiming=i < BATCH,
    )


def dims(h):
    return dict(
        group=41 * h,
        groupGate=h + 1,
        plan=57 * h,
        planGate=h + 1,
        input=(33 + 2 * h) * 3 * h,
        recurrent=(h + 1) * 3 * h,
        actor=(3 * h + 1) * 2 * h,
        logit=2 * h + 1,
    )


def export(raw, conf):
    """Match freeze.py for the deployed widths. Keep a size-specific hash next to the bytes."""
    model = json.loads(raw)
    require(set(model) == {"version", *ROLES} and model["version"] == 2, "Unexpected bundle")
    count = 0
    for role in ROLES:
        layers = model[role]
        shapes = dims(conf["widths"][role])
        require(layers.keys() == shapes.keys(), "Unexpected layers")
        for key, n in shapes.items():
            w = layers[key]
            require(
                len(w) == n
                and all(
                    isinstance(x, (int, float)) and not isinstance(x, bool) and abs(x) <= 100 for x in w
                ),
                "Bad layer",
            )
            layers[key] = [round(v, 6) for v in w]
            count += n
    require(count == conf["params"], "Wrong policy size")
    return packed(model)


def validate(conf, rows, stop):
    require(conf == config(conf["block"], conf["team"]), "Changed training config")
    require(len(rows) == stop and 0 <= stop <= STEPS, "Incomplete training log")
    previous = None
    for step, row in enumerate(rows):
        require(row["step"] == step + 1 and len(row["matches"]) == BATCH, "Wrong batch length")
        for j, (board, seed, ticks, winner, reason, opening) in enumerate(row["matches"]):
            want = fixture(conf, step * BATCH + j)
            require(
                board == want["id"]
                and seed == want["seed"]
                and opening is want["sameOpening"]
                and ticks > 0
                and winner in (0, 1, 2)
                and reason,
                "Wrong game",
            )
        require(
            (previous is None or row["before"] == previous) and row["after"] != row["before"],
            "Broken weight chain",
        )
        for h in (row["before"], row["after"]):
            require(len(h) == 64 and len(bytes.fromhex(h)) == 32, "Invalid SHA")
        previous = row["after"]
        require((step == 0) == ("opening" in row), "Missing or repeated audit")
        if not step:
            require(
                len(row["opening"]) == BATCH
                and all(len(d) == 16 and len(o) == 16 for d, o in row["opening"]),
                "Invalid audit",
            )
        for role in ROLES:
            r = row[role]
            require(
                all(math.isfinite(x) for x in r.values())
                and r["decisions"]
                == sum(v for k, v in row["choices"].items() if k.startswith(role + "/"))
                > 0
                and 0 <= r["max_logit_error"] <= 2e-5,
                "Parity or decision count",
            )
    return previous


def timing(a, b):
    require(
        all(a[k] == b[k] for k in ("matches", "opening", "before", "choices")),
        "Unmatched initial actors or games",
    )
    require(
        a["after"] != b["after"]
        and all(a[k]["mean_abs_return"] != b[k]["mean_abs_return"] for k in ROLES),
        "No first-update timing contrast",
    )
