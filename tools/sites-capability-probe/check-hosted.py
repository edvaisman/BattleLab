"""Bounded private Sites HTTP verification; token is read without echo, never saved."""

import argparse
import datetime
import getpass
import json
import secrets
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        return None


parser = argparse.ArgumentParser()
parser.add_argument("--url", required=True)
parser.add_argument("--source-commit", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--ca-bundle")
parser.add_argument("--local-results", required=True,
                    help="Recorded output from check.mjs for the same pinned source")
args = parser.parse_args()
origin = urllib.parse.urlsplit(args.url)
if (origin.scheme != "https" or origin.username or origin.password
        or not origin.hostname or not origin.hostname.endswith(".chatgpt.site")
        or origin.path not in ("", "/") or origin.query or origin.fragment):
    raise SystemExit("Use the exact published Sites HTTPS origin without credentials")
if len(args.source_commit) != 40 or any(c not in "0123456789abcdef" for c in args.source_commit):
    raise SystemExit("Use the full pinned GitHub commit")
local_results = json.loads(Path(args.local_results).read_text())
if local_results.get("sourceCommit") != args.source_commit:
    raise SystemExit("Local results must identify the same pinned source")
local_digest = local_results.get("digest256At24")
if not isinstance(local_digest, str) or len(local_digest) != 16:
    raise SystemExit("Local results must contain the recorded 256-unit digest")
base = args.url.rstrip("/")
if not sys.stdin.isatty():
    raise SystemExit("Run in a terminal so the existing credential can be entered without echo")
token = getpass.getpass("Existing Sites runtime test credential (input hidden): ")
if not token or any(c in token for c in "\r\n\0"):
    raise SystemExit("Invalid credential")
context = ssl.create_default_context(cafile=args.ca_bundle)
opener = urllib.request.build_opener(NoRedirect(), urllib.request.HTTPSHandler(context=context))
protocol = "battlelab-sites-probe/v1"
report = {
    "checked_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "url": base,
    "github_source_commit": args.source_commit,
    "surface": "Automated HTTPS requests using an existing platform-provided private runtime credential",
    "owner_browser_session_tested": False,
    "requests": [],
    "status": "incomplete",
    "unverified": ["owner phone/iPad/ChatGPT launch", "WebSocket echo", "durable server storage",
                   "continuous server lifetime", "server GPU/video encoding", "V3 scale or sustained capacity"],
}


def call(name, path, payload=None, expected_status=200):
    headers = {"OAI-Sites-Authorization": "Bearer " + token, "Accept": "application/json"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
    request = urllib.request.Request(base + path, data=data, headers=headers)
    started = time.perf_counter()
    try:
        response = opener.open(request, timeout=20)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        status = response.status
        content_type = response.headers.get("Content-Type", "")
        body = response.read(2 * 1024 * 1024 + 1)
    observation = {"name": name, "http_status": status, "content_type": content_type,
                   "round_trip_ms": round((time.perf_counter() - started) * 1000, 2),
                   "response_bytes": len(body)}
    report["requests"].append(observation)
    if len(body) > 2 * 1024 * 1024:
        raise RuntimeError(name + ": response exceeds the verification bound")
    if status != expected_status or "application/json" not in content_type:
        raise RuntimeError(name + ": unexpected HTTP status/content type; no HTML or login page counts as success")
    result = json.loads(body)
    if expected_status == 200:
        if result.get("protocol") != protocol or result.get("sourceCommit") != args.source_commit:
            raise RuntimeError(name + ": protocol/source mismatch")
        if payload is not None:
            if result.get("nonce") != payload["nonce"] or result.get("executed") != "server":
                raise RuntimeError(name + ": missing server execution evidence")
            for key in ("agents", "startTick", "endTick", "digest", "checkpointUtf8Bytes", "serverClockDeltaMs"):
                observation[key] = result.get(key)
    return result


def job(count, ticks, checkpoint=None):
    value = {"protocol": protocol, "agents": count, "steps": ticks, "nonce": secrets.token_hex(8)}
    if checkpoint is not None:
        value["checkpoint"] = checkpoint
    return value


try:
    info = call("info", "/api/info")
    a = call("256 first 12 ticks", "/api/simulate", job(256, 12))
    b = call("256 resumed 12 ticks", "/api/simulate", job(256, 12, a["checkpoint"]))
    reference = call("256 independent 24 ticks", "/api/simulate", job(256, 24))
    report["checkpoint_continuation_passed"] = (
        a["endTick"] == 12 and b["startTick"] == 12 and b["endTick"] == 24
        and reference["endTick"] == 24 and b["digest"] == reference["digest"]
    )
    if not report["checkpoint_continuation_passed"]:
        raise RuntimeError("Checkpoint continuation differs from the independent run")
    report["matches_recorded_local_digest"] = b["digest"] == local_digest
    report["cross_runtime_comparison"] = {
        "local_digest": local_digest,
        "hosted_digest": b["digest"],
        "match": report["matches_recorded_local_digest"],
        "qualification": "This compares independent same-input runs, not a checkpoint handoff between runtimes",
    }
    if not report["matches_recorded_local_digest"]:
        report["warning"] = "Local/hosted full-state fingerprints differ; exact cross-runtime replay is not qualified"
    larger = call("1024 short two-tick check", "/api/simulate", job(1024, 2))
    if larger["agents"] != 1024 or larger["endTick"] != 2:
        raise RuntimeError("Unexpected bounded 1024-unit result")
    call("reject unsupported population", "/api/simulate", job(1000000, 1), 400)
    call("WebSocket route requires upgrade", "/api/socket", expected_status=426)
    report["status"] = "passed"
    report["scope"] = "Bounded hosted HTTP/core/checkpoint checks only; no browser, WebSocket echo, load or uptime test"
except Exception as error:
    report["status"] = "failed"
    report["failure"] = str(error).replace(token, "[redacted]")
finally:
    token = ""
    report["clock_warning"] = "Server clock deltas may be coarse/frozen; not CPU-time, core-count or capacity measurements"
    destination = Path(args.out)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))

raise SystemExit(0 if report["status"] == "passed" else 1)
