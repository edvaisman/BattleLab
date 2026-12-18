"""Build a standalone comparison of two recorded Equal Relay defences."""
import argparse
from pathlib import Path
import gzip
import json
import hashlib
from field_roles import NEW, ROOT, RUNS, change, map_checks, records, stable, validate, verify, summarize


def payload(choices, maps, controls):
    full = {}
    expected = dict(pair=[39,0,1], general=[39,0,1], commanders=[24,1,15], rules=[40,0,0])
    for role, wdl in expected.items():
        rows=controls["peer-"+role]
        for i,row in enumerate(rows):
            seed = 31000000+i//2
            assert validate(row, NEW, "peer", role, seed, i%2)
            full["peer",role,seed,i%2] = row
        assert summarize(rows[1::2],1)["wdl"] == wdl
    assert len(full) == 320
    report = change(choices, full)
    assert report["flips"] == [[0,0,5],[0,1,10],[1,0,13],[1,1,11],[2,1,1]]
    assert report["choices"] == [[20,0,"combine","drive",40]]
    assert report["firstMotion"] == [(45,40)] and not report["unchanged"]
    map_checks(choices,maps)
    for page, pair in zip(maps, [([26,0],[4,13]),([0,12],[25,0])],strict=True):
        path = choices[page["seed"]-31000000]
        assert path["seed"] == page["seed"]
        for key, counts in zip(("normal","changed"),pair,strict=True):
            replay = path[key]
            assert page[key][-1]["inside"] == counts
            page[key+"End"] = replay["result"][0]
            page[key+"Orders"] = [[round(f["x"]*10),round((f["z"]+80)*10)]
                                  for f in replay["receipt"]["members"]]
        assert page["normalOrders"][1][1] < 0 < page["normalOrders"][0][1]
        assert all(y > 0 for _, y in page["changedOrders"])
    return dict(replays=maps, outcomes=[[r["normal"]["result"][0]["winner"],
        r["changed"]["result"][0]["winner"]] for r in choices])


def main():
    if not __debug__:
        raise RuntimeError("Keep assertions enabled")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output",type=Path)
    p.add_argument("--records",type=Path)
    args = p.parse_args()
    if args.records:
        source = args.records / RUNS[NEW]
        data = payload(records(source / "first-choice.jsonl"), records(source / "replays.jsonl"),
                       {p.stem:records(p) for p in source.glob("peer-*.jsonl")})
    else:
        raw = json.loads(gzip.decompress((ROOT/"v6/fields.json.gz").read_bytes()))
        verify(raw)
        data = payload(raw["first-choice"],raw["replays"],raw[NEW])
    page = Path(__file__).with_name("relay.html").read_bytes()
    assert page.count(b"@RECORDS@") == 1
    content = page.replace(b"@RECORDS@",stable(data).replace(b"<",b"\\u003c"))
    with args.output.open("xb") as out:
        out.write(content)
    print(len(content),hashlib.sha256(content).hexdigest())


if __name__=="__main__":
    main()
