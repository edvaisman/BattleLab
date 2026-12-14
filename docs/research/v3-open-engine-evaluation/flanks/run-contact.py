"""Observe the unchanged upstream contact/hold/salient scene for 90 simulated seconds.

Requires the pinned binary to have been built already. No source or game-content
edits. A completion result is not an assertion of visual or tactical quality.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parent
REPO = ROOT / "repo"
environment = {
    "FL_TEST_FRONT": "1",
    "FL_UNITS": "2000",
    "FL_REG_SIZE": "200",
    "FL_HASH": "150",
    "FL_LOG_ROOM": "1",
    "FL_LOG_DISORDER": "1",
    "NO_COLOR": "1",
    "RUST_LOG": "info",
}
command = [str(REPO / "target/debug/flanks"), "--headless", "--ticks", "2700", "--seed", "1"]
result = {
    "source_pin": "7250037cb8321078dfc39bc71cc45d460f772406",
    "source_modified": False,
    "command": command,
    "cwd": str(REPO),
    "environment_overrides": environment,
    "requested_ticks": 2700,
    "simulation_hz": 30,
    "wall_timeout_seconds": 120,
    "observational_only": True,
}
started = time.perf_counter()
try:
    with (ROOT / "front-contact.log").open("w") as log:
        process = subprocess.run(command, cwd=REPO, env=os.environ | environment,
                                 stdout=log, stderr=subprocess.STDOUT, timeout=120)
    result["exit_code"] = process.returncode
    result["timed_out"] = False
except subprocess.TimeoutExpired:
    result["exit_code"] = None
    result["timed_out"] = True
except OSError as error:
    result["exit_code"] = None
    result["error"] = str(error)
result["process_wall_seconds"] = time.perf_counter() - started
log = (ROOT / "front-contact.log").read_text()
spawned = re.search(r"spawned (\d+) vs (\d+) regiments .* x (\d+) units \((\d+) total units\)", log)
if spawned:
    result["initial_regiments_by_team"] = [int(spawned[1]), int(spawned[2])]
    result["initial_soldiers_per_regiment"] = int(spawned[3])
    result["initial_soldiers_total"] = int(spawned[4])
hashes = re.findall(r"\[hash\] tick (\d+) n (\d+) state ([0-9a-f]+)", log)
result["hash_samples"] = [dict(tick=int(tick), unit_records=int(n), state_hash=state) for tick, n, state in hashes]
result["front_stage_lines"] = [line[line.find("[front-test]"):] for line in log.splitlines() if "[front-test]" in line]
drifts = re.findall(r"held regiment (\d+) drift over 20s: ([\d.]+) m", log)
result["held_drift_observations"] = [dict(regiment=int(regiment), distance_metres=float(distance)) for regiment, distance in drifts]
runs = re.findall(r"\[run\] ticks (\d+) wall ([\d.]+) s \((\d+) ticks timed\) ([\d.]+) ticks/s result ([^\n\r]+)", log)
result["run_summaries"] = [dict(ticks=int(ticks), simulated_seconds=int(ticks)/30, reported_wall_seconds=float(wall), timed_ticks=int(timed), ticks_per_wall_second=float(rate), outcome=outcome.strip()) for ticks, wall, timed, rate, outcome in runs]
result["completed_requested_horizon"] = bool(result.get("exit_code") == 0 and runs and int(runs[-1][0]) == 2700)
result["reached_hold_and_salient"] = bool(drifts and any("salient" in line for line in result["front_stage_lines"]))
result["quality_claim"] = "No drift threshold, formation-quality threshold, visual validation, performance target or final-victory requirement is inferred."
(ROOT / "front-contact-result.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2))
