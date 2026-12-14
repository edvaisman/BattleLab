#!/usr/bin/env python3
"""Reproduce the pinned Legiomachia research without editing upstream source.

Requires Python 3.12+, Node and npm. Network is needed only to fetch the pinned
archive and npm lockfile dependencies. Characterization PASS means a defect was
reproduced, not that the behavior is acceptable for a game.
"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import platform
import subprocess
import tarfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
PIN = "b03eb764c77991b7cc7e63038979d9191e849647"
EXPECTED = "e77c57ac5534b82ed11c70be5f69af71628f92d42e48cbc5519ad4c2f1968c5c"
ARCHIVE = ROOT / f"upstream-{PIN}.tar.gz"
SOURCE = ROOT / "source"
URL = f"https://codeload.github.com/reki2000/legiomachia/tar.gz/{PIN}"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2) + "\n")


def source_integrity():
    if not ARCHIVE.exists():
        urllib.request.urlretrieve(URL, ARCHIVE)
    assert digest(ARCHIVE.read_bytes()) == EXPECTED, "Pinned archive checksum mismatch"
    files, mismatches, missing = [], [], []
    with tarfile.open(ARCHIVE, "r:gz") as archive:
        if not SOURCE.exists():
            staging = ROOT / "source-extraction"
            staging.mkdir(exist_ok=True)
            archive.extractall(staging, filter="data")
            extracted = staging / f"legiomachia-{PIN}"
            extracted.rename(SOURCE)
            staging.rmdir()
        for member in archive.getmembers():
            if not member.isfile():
                continue
            relative = Path(*Path(member.name).parts[1:])
            expected = digest(archive.extractfile(member).read())
            path = SOURCE / relative
            actual = digest(path.read_bytes()) if path.exists() else None
            files.append({"path": str(relative), "sha256": expected})
            if actual is None:
                missing.append(str(relative))
            elif actual != expected:
                mismatches.append(str(relative))
    report = {"pin": PIN, "archive_sha256": EXPECTED,
              "tracked_file_count": len(files), "source_files_identical": not mismatches and not missing,
              "mismatches": mismatches, "missing": missing,
              "note": "Generated node_modules and dist are not upstream archive files.", "files": files}
    save(ROOT / "results/source-integrity.json", report)
    assert report["source_files_identical"], "Upstream source changed; refusing to overwrite it"
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-only", action="store_true")
    parser.add_argument("--skip-install", action="store_true", help="Use already installed lockfile dependencies")
    args = parser.parse_args()
    verified = source_integrity()
    print(f"Verified {verified['tracked_file_count']} untouched upstream files at {PIN}", flush=True)
    if args.verify_only:
        return
    (ROOT / "logs").mkdir(exist_ok=True)
    steps = []
    if not args.skip_install:
        steps.append(("npm-ci", SOURCE, ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"]))
    steps.extend([
        ("upstream-baseline", SOURCE, ["npm", "test"]),
        ("upstream-unit-tests", SOURCE, ["node", "--test", "src/sim/personality.test.mjs", "src/sim/spatial-grid.test.mjs", "src/sim/equipment-looks.test.mjs"]),
        ("upstream-build", SOURCE, ["npm", "run", "build"]),
        ("behavior-final", ROOT, ["node", "scripts/run-behavior.mjs"]),
        ("integration-final", ROOT, ["node", "scripts/run-integration.mjs"]),
        ("characterization", ROOT, ["node", "scripts/run-characterization.mjs"]),
    ])
    checks = []
    for name, cwd, command in steps:
        log = ROOT / "logs" / f"{name}.log"
        started = time.perf_counter()
        with log.open("w") as output:
            result = subprocess.run(command, cwd=cwd, stdout=output, stderr=subprocess.STDOUT)
        check = {"name": name, "command": command, "cwd": str(cwd.relative_to(ROOT)),
                 "exit_code": result.returncode, "duration_seconds": time.perf_counter() - started,
                 "log": str(log.relative_to(ROOT))}
        checks.append(check)
        save(ROOT / "results/reproduction-validation.json", checks)
        print(json.dumps(check), flush=True)
        if result.returncode:
            raise SystemExit(result.returncode)
    save(ROOT / "environment-reproduction.json", {
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "npm": subprocess.check_output(["npm", "--version"], text=True).strip(),
        "os": platform.platform(), "machine": platform.machine(), "logical_cpu_count": os.cpu_count(),
        "note": "Headless Node characterization; no browser/GPU or capacity benchmark.",
    })
    source_integrity()


if __name__ == "__main__":
    main()
