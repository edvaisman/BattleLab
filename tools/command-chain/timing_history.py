"""Rebuild the actual released run and change reward timing on the same games.

All paths outside the repository are fresh training directories. The frozen
reference is read-only and the two training jobs resume independently.
"""

from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import subprocess

from freeze import frozen
from field_credit import PIN, RELEASED, checksum
from field_verify import get, require
from timing_check import audit, INITIAL, RAW
from timing_train import train, verify_pair

FIRST = 4_000_000
# Raw checkpoints independently checked against the original archived
# 120-update ledger (SHA-256 0ebb588dd4985b8855c77b03f91c677e7b81826e81adfaad970b781f05b3bcd2).
EXPECTED = {
    0: RAW,
    1: "2b5254f6b5ae743b8c63e7ecd0efdaa767b1d29527afb0434221de58af712866",
    20: "e12c94bd77933b0baa6ba1c4ec2f48be4cb26a69e88b6816d2941069c1385db5",
    40: "6b872a8bd84b8b20903361301740d208dec5e0863af0001859227a8f9680868d",
    100: "2dc6bc793f03c1f153685c95b3348e6a4624003b6fe2540abe4c0e5657ccf29e",
}
# Browser-compatible six-decimal exports in the original training report.
EXPORTED = {
    0: INITIAL,
    20: "843bec2a236c47bcdaee54fd73a04bf946fe9b8bc3e8bcafc771b8ed6e3e5dff",
    40: "6dc955eadeaecb93a00f124eab9e594ebcbb637ca76900653842a8195c7065d8",
    60: "617d548bf8b1cac6402bcb4f16ae66ab087de4a1d2a3576c1ba059880b778111",
    80: "3a90e81cdf55be5802194e557d067d7bb554e8fc0f40dbbb454fe42dc48730fd",
    100: PIN,
}


def checkpoint(root, step, stats):
    require(
        stats["interval"]["after"] == EXPECTED[step] and checksum(RELEASED) == PIN,
        "Raw historical control differs",
    )
    require(stats["decision"]["after"] != stats["interval"]["after"], "Both fits are identical")
    for n, pin in EXPORTED.items():
        if n > step:
            continue
        raw = root / "interval" / f"policy-{n:04d}.json"
        require(sha256(frozen(raw)).hexdigest() == pin, f"Historical export {n} differs")
    if step == 100:
        require(frozen(raw) == RELEASED.read_bytes(), "Did not rebuild the released network")


def checked(root):
    first = get(root / "boundaries.json")
    require(
        len(first["games"]) == 48
        and first["initial"] == INITIAL
        and first["raw"] == RAW
        and [x["outcome"][1] for x in first["games"]] == list(range(FIRST, FIRST + 48)),
        "Wrong audit",
    )
    for n in (1, 20, 40, 100):
        result = verify_pair(root, n, FIRST)
        checkpoint(root, n, result)
        if n == 1:
            continue
        record = get(root / f"checked-{n}.json")
        for actor, props in result.items():
            path = root / f"{actor}-{n}.json"
            require(path.read_bytes() == frozen(root / actor / f"policy-{n:04d}.json"), "Changed export")
            require(record[actor] == dict(**props, frozen=checksum(path)), "Missing training evidence")
    print("Historical team reproduced. Both exports and optimizer histories verified.")


ARCHIVE = "148bf0083ca67bfa6da9fb119190dec32c81f16b"


def prepare(root, engine):
    """Stage the two clocks separately from the read-only historical application."""

    def git(*args):
        return subprocess.check_output(["git", *args], cwd=engine, text=True).strip()

    require(
        git("rev-parse", "HEAD") == ARCHIVE and not git("status", "--porcelain"),
        "Need a clean 148bf00 checkout",
    )
    runtime = root / "engine"
    output = runtime / "tools" / "command-chain"
    output.mkdir(parents=True, exist_ok=True)
    for name in ("node_modules", "apps", "packages", "tsconfig.json", "package.json"):
        src = engine / name
        target = runtime / name
        if not target.exists():
            target.symlink_to(src, target_is_directory=src.is_dir())
        require(
            src.exists() and target.is_symlink() and target.resolve() == src.resolve(),
            "Unexpected engine layout",
        )
    for src, dst in [("historical-rollout.ts", "rollout.ts"), ("feedback.ts", "feedback.ts")]:
        data = Path(__file__).with_name(src).read_bytes()
        path = output / dst
        if not path.exists():
            with path.open("xb") as file:
                file.write(data)
        require(
            not path.is_symlink() and path.read_bytes() == data, "Changed worker during reconstruction"
        )
    return runtime


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument(
        "--engine",
        required=True,
        type=Path,
        help="Clean original training checkout with installed dependencies",
    )
    p.add_argument("--workers", type=int, default=2)
    p.add_argument(
        "--stage", nargs="+", choices=["audit", "fit", "check"], default=["audit", "fit", "check"]
    )
    cfg = p.parse_args()
    if cfg.workers < 1:
        p.error("Use a positive rollout worker count per run")
    cfg.out = cfg.out.resolve()
    runtime = prepare(cfg.out, cfg.engine.resolve())
    for stage in cfg.stage:
        if stage == "audit":
            audit(cfg.out, FIRST, runtime)
        if stage == "fit":
            train(cfg.out, cfg.workers, FIRST, checkpoint, runtime)
        if stage == "check":
            checked(cfg.out)
