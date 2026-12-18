"""Check and archive only the reproducible files used by this comparison."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RECORDINGS = ("live-district", "live-peer", "live-challenge", "live-mixed", "rules-district", "rules-peer")
AUDITS = ("listing-order", "holds-stays", "direct-rules", "trace-final", "show-live", "probe-live", "vary-rules2", "vary-live", "recover-live",
          "inspect-live", "inspect-catalog", "profile-live")
METADATA = ("training", "teacher/report", "preference/report", "profile-live-parity",
            "profile-live", "corrected-holds", "direct-summary", "credit-impact", "replay-links", "commander-pairs", "regroup", "regroup-outcomes")
SELECTED = ("guided", "league", "mixed", "repeat")


def named(source, relative):
    file = source / relative
    if file.is_symlink() or file.resolve().relative_to(source.resolve()).as_posix() != relative:
        raise ValueError("Expected an ordinary experiment file")
    data = file.read_bytes()
    if re.search(rb'(/workspace/|/home/|/root/|/tmp/|Bearer |https://[^/\s"]+@|_TOKEN=)', data):
        raise ValueError("Review nonportable reference in " + relative)
    if relative.endswith(".jsonl"):
        assert data.endswith(b"\n") and all(isinstance(json.loads(x), dict) for x in data.splitlines())
    elif relative.endswith(".json"):
        json.loads(data)
    else:
        raise ValueError("Unexpected input format")
    return data


def development(source):
    result = {"selection.json": named(source, "selection.json")}
    choice = json.loads(result["selection.json"])
    policies = [f"{group}-{n}" for group in SELECTED
                for n in range(20, 121 if group == "mixed" else 61, 20)]
    policies.extend(["mixed-0", "guided-0", "preference"])
    for policy in policies:
        filename = "frozen/" + policy + ".json"
        result[filename] = named(source, filename)
    alias = {"teacher": "guided-0", "untrained": "mixed-0"}
    for key, stage in (("initial", "screen"), ("revised", "revised"), ("confirmation", "confirm")):
        for trial in choice[key]:
            name = trial["name"]
            assert name in policies or name in ("teacher", "untrained", "rules")
            if name != "rules":
                weight = result["frozen/" + alias.get(name, name) + ".json"]
                assert sha256(weight).hexdigest() == trial["weights"]
            tag = choice["reuse"].get(stage + "-" + name, name)
            assert tag in policies or tag in ("teacher", "untrained", "rules")
            if stage == "screen":
                tag = alias.get(tag, tag).removeprefix("mixed-")
            file = "results/" + stage + "-" + tag + ".jsonl"
            result[file] = named(source, file)
    assert sum(v.count(b"\n")*2 for k, v in result.items() if k.startswith("results/")) == 6586
    return result


def evidence(source):
    result = development(source)
    manifest = named(source, "locked/schedule.json")
    result["locked/schedule.json"] = manifest
    plan = json.loads(manifest)
    assert sha256(result["selection.json"]).hexdigest() == plan["selection"]
    expected = ROOT/"benchmarks/v3/chain/freeze"
    assert manifest == (expected/"schedule.json").read_bytes()
    paths = [n+".json" for n in METADATA] + [n+".jsonl" for n in AUDITS]
    paths.extend("maps/" + n + ".json" for n in RECORDINGS)
    paths.extend("locked/" + a + "-" + b + ".jsonl" for a, b, *_ in plan["arms"])
    paths.extend("retask/" + b + "-" + a + ".jsonl" for b in ("v3_district", "peer")
                 for a in ("selected", "rules"))
    for file in paths + ["locked/summary.json", "retask/summary.json"]:
        result[file] = named(source, file)
    return result


def validate(source, revision):
    def run(name, *args):
        cmd = [sys.executable, "-B", str(name), str(source), *map(str, args)]
        return subprocess.run(cmd, check=True, capture_output=True)
    check = json.loads(run(HERE.parent/"recompute.py").stdout)
    assert check["official_games"] == 5888 and check["intervention_games"] == 1680
    extra = json.loads(run(HERE.parent/"direct.py").stdout)
    assert extra["supplemental"] and extra["games"] == 200
    check["separate_direct_games"] = extra["games"]
    run(HERE/"report.py", revision)
    page = source/"command-report.html"
    run(HERE/"assemble.py", page, "--pairs")
    return check, sha256(page.read_bytes()).hexdigest()


def package(source, target, revision):
    if not __debug__:
        raise ValueError("Run without Python optimization")
    assert re.fullmatch("[0-9a-f]{40}", revision)
    docs = evidence(source)
    with TemporaryDirectory(prefix="battlelab-checks-") as temp:
        replay = Path(temp)
        for rel, data in docs.items():
            entry = replay/rel
            entry.parent.mkdir(exist_ok=True, parents=True)
            entry.write_bytes(data)
        try:
            report, page_hash = validate(replay, revision)
        except subprocess.CalledProcessError as e:
            print(e.stderr.decode(errors="replace")[-1700:], file=sys.stderr)
            raise
        assert (source/"report-data.json").read_bytes() == (replay/"report-data.json").read_bytes()
    docs["RECHECK.json"] = (json.dumps(dict(source=revision, result=report, page=page_hash),
                                       indent=2, allow_nan=False)+"\n").encode()
    docs["README.md"] = f"""# BattleLab command study

The examples and comparison tables share a report. Open the HTML next to this download, or rebuild it with the review scripts on [the command trial branch](https://github.com/edvaisman/BattleLab/pull/139). The frozen simulation source is [this revision](https://github.com/edvaisman/BattleLab/tree/{revision}).

* `results` holds 6,586 development games used for selection. `frozen` holds the matching policy files. The training ledger records 14,400 training games. Those games are separate.
* `locked` contains the nine common-opening comparisons and the ordinary and mixed scenarios. The primary trial uses 100 seeds in two seats against Fair. Count it once. The other comparisons reuse seed pairs.
* `retask` contains the 1,680 games testing when transfers are withheld. They have their own seeds and conditions.
* `direct-rules.jsonl` holds the 200 supplemental games against the scripted hierarchy after a common opening. These games were specified after seeing the ordinary games. They reuse the same 100 seeds and sit outside the main comparison and the transfer intervention.
* `regroup-outcomes.json` follows the first decisive win and loss reversals for the trained team under the first-plan intervention. They are illustrations chosen after the test.
* `listing-order.jsonl` covers the first two seats of 11 comparisons when the two army lists are exchanged. `corrected-holds.json` repeats only the selected team vs Fair on the affected layouts in the separately versioned #141 matchup build. Each control uses both army listings. Keep the 192 outcomes here separate from the original experiment. `holds-stays.jsonl` replays the 40 rider attacks by Fair and verifies entry on unchanged orders.
* `maps` contains the six ordinary examples. `commander-pairs.json` holds the paired commands from the common-opening trial. Choose between the two types of commander on either starting side. These matched commander examples were selected after looking at outcomes. The regrouping replays in `regroup.json` show every condition on the first District seed of the transfer experiment. Both sides and both hierarchies are included.
* `RECHECK.json` records independent recomputation from this exact set of game records. `SHA256SUMS` covers each file except itself. No network access is required for these Python checks.

From the repository root, set `out` to this unzipped folder. Run with Python 3.10 or newer and assertions enabled.

```sh
python3 -B tools/command-chain/recompute.py "$out"
python3 -B tools/command-chain/direct.py "$out"
python3 -B tools/command-chain/review/report.py "$out" {revision}
python3 -B tools/command-chain/review/assemble.py "$out" "$out/command-report.html" --pairs
```

Rebuilding with another browser template or compressor can change the HTML checksum. Compare the individual game digests and independent numeric checks first.
""".encode()
    docs["SHA256SUMS"] = "".join(sha256(data).hexdigest()+"  "+path+"\n" for path, data in sorted(docs.items())).encode()
    with ZipFile(target, "x") as archive:
        for path, data in sorted(docs.items()):
            entry = ZipInfo(path, date_time=(2026, 12, 17, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            archive.writestr(entry, data)
    with ZipFile(target) as archive:
        assert set(archive.namelist()) == set(docs) and archive.testzip() is None
        assert all(archive.read(k) == v for k,v in docs.items())
    print(len(docs), "files", target.stat().st_size, "bytes", sha256(target.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("revision")
    options = parser.parse_args()
    package(options.source, options.target, options.revision)
