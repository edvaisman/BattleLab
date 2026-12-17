"""Repeat withdrawal.ts enabling the new response for the enrolled unit only.

The ordinary game has no intervention hook. This program copies only the
necessary sources into a temporary sandbox. The fixed controls separate
range and duration in that private copy. They are never game modes.
"""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile


def edit(p, old, new):
    text = p.read_text()
    if text.count(old) != 1:
        raise ValueError(f"Review intervention after a source change in {p}")
    p.write_text(text.replace(old, new))


def run(folder, worker, workers, control="field"):
    if control not in ("field", "close", "brief"):
        raise ValueError("Unknown control")
    if worker not in range(workers):
        raise ValueError("Invalid partition")
    output = folder.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="battlelab-window-") as td:
        d = Path(td)
        for src in ["tsconfig.json", "package.json", "benchmarks/v3/profiles/v4/verified.csv"]:
            (d/src).parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(src, d/src)
        (d/"node_modules").symlink_to(Path("node_modules").resolve(), target_is_directory=True)
        for src in ["content", "tools", "apps/web/src",
                    "packages/simulation-core/src", "packages/terrain/src", "packages/scenario-schema/src"]:
            shutil.copytree(src, d/src, ignore=shutil.ignore_patterns("node_modules", "__pycache__"))
        for work in ["packages/simulation-core", "packages/terrain", "packages/scenario-schema", "apps/web"]:
            modules = Path(work)/"node_modules"
            if modules.exists():
                (d/modules).symlink_to(modules.resolve(), target_is_directory=True)
        tactics = d/"packages/simulation-core/src/v3/tactics.ts"
        probe = d/"tools/profiles/withdrawal.ts"
        bit = "usesLocalDefence(m.commandRules)"
        edit(tactics, bit, bit + " && (w as BattleSimulation & { responseTrial?: number }).responseTrial === f.index")
        flags = "singleFormation: true, "
        if control in ("close", "brief"):
            edit(tactics, "    shieldLine &&\n    g.released", "    shieldLine && melee &&\n    g.released")
            flags = "closeControl: true, " + flags
        if control == "brief":
            edit(tactics, "const deadline = exposed ? tick + 240", "const deadline = exposed ? tick + 48")
            flags = "singleLeg: true, " + flags
        edit(probe, "world.resumeMission(structuredClone(snap))",
             "Object.assign(world, {responseTrial: i}).resumeMission(structuredClone(snap))")
        edit(probe, "fresh.resumeMission(structuredClone(world.captureSnapshot()))",
             "Object.assign(fresh, {responseTrial: i}).resumeMission(structuredClone(world.captureSnapshot()))")
        edit(probe, "reference: w.getStateDigest(),", flags + "reference: w.getStateDigest(),")
        subprocess.run(["node", "--import", "tsx", "tools/profiles/withdrawal.ts", str(output),
                        str(worker), str(workers)], cwd=d, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("worker", type=int, nargs="?", default=0)
    parser.add_argument("workers", type=int, nargs="?", default=1)
    parser.add_argument("--control", choices=["field", "close", "brief"], default="field")
    args = parser.parse_args()
    run(args.folder, args.worker, args.workers, args.control)
