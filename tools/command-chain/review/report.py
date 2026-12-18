"""Prepare a compact local match log and evidence for the field report."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import argparse
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from direct import verify as direct_result
finally:
    sys.path.pop(0)


def opposition(bucket, game):
    """The controller can stay active for an entire battle without changing an order."""
    stats = game["opponent"]
    assert stats["reviews"] > 0
    bucket["games"] += 1
    bucket["withNewOrders"] += int(stats["orders"] > 0)
    bucket["withoutNewOrders"] += int(stats["orders"] == 0)
    for field in ("orders", "reviews", "routes", "arrived", "scoring"):
        bucket[field] += stats[field]


def paired_control(game):
    # Controller memory and internal statistics differ between Fair and v1.
    # Check equality of all other saved fields, including the accepted order
    # sequences of both sides, battlefield results and reassignment ledgers.
    return {k: v for k, v in game.items() if k not in ("digest", "opponent")}


def observation(key,row,g):
    stats=g['candidate']
    moves=g['membership']['moves']
    return [key,row['id'],row['seed'],g['seat'],g['winner'],g['tick'],
            g['reason'],g['margin'],g['first'],stats['orders'],stats['transfers'],
            stats['releases'],stats['arrived'],stats['scoring'],
            g['digest'],g.get('common',''),sum('arrived' in m for m in moves),moves]


def regroup(base, branches, position):
    """One ordered triple in the game log, before changing a General choice."""
    options = branches["normal"]
    attempt = options[0] if options else None
    moves = base["membership"]["moves"]
    assert bool(attempt) == bool(moves)
    alternatives = [branches[k]["game"] for k in ("first", "all")]
    for key, arm in zip(("first", "all"), alternatives, strict=True):
        assert arm["seat"] == base["seat"]
        assert arm.get("common") == base.get("common")
        assert branches[key]["attempts"][:1] == options[:1]
        if not attempt:
            assert arm == base
        elif key == "first":
            assert branches[key]["suppressed"] == 1
            assert all(t["tick"] > attempt["tick"] for t in arm["membership"]["moves"])
        else:
            assert not arm["membership"]["moves"]
    if attempt:
        assert attempt["rank"] > 1
        assert all(attempt[k] for k in ("before", "input", "transition"))
        assert moves[0]["tick"] == attempt["tick"]
        assert sum(t["tick"] == attempt["tick"] for t in moves) == attempt["count"]
    games = [base, *alternatives]
    for game in games:
        score = game["points"]
        seat = game["seat"]
        assert score is None or score[seat] - score[1-seat] == game["margin"]
    return dict(row=position, proposal=attempt, scores=[g["points"] for g in games])


def restore_regroup(data, cases, log, weights, outcomes=None):
    """Verify the fixed first seed and optional examples selected by outcome."""
    assert data["version"] == 2 and data["pin"] == weights
    records = data["cases"].copy()
    initial = {(g["mode"], g["seat"], g["seed"]) for g in records}
    assert len(records) == 4 and initial == {(m,i,32000000) for m in ("rules","selected") for i in (0,1)}
    if outcomes is not None:
        assert outcomes["version"] == 2 and outcomes["pin"] == weights
        # Results are used to choose illustrations after the experiment.
        # Pick the first decisive reversal in each direction, in schedule order.
        expected = []
        for kept in (True, False):
            options = []
            for c in cases:
                a, b = log[c["row"]:c["row"]+2]
                if a[:2] != ["shifts-selected-normal","v3_district"]:
                    continue
                if a[4] != b[4] and 2 not in (a[4], b[4]) and (a[4] == a[3]) == kept:
                    options.append((a[2], a[3]))
            expected.append(min(options))
        assert [(r["seed"],r["seat"]) for r in outcomes["cases"]] == expected
        assert all(r["mode"] == "selected" for r in outcomes["cases"])
        records.extend(outcomes["cases"])
    seen = set()
    for record in records:
        key = "shifts-"+record["mode"]+"-normal"
        identity = [key, "v3_district", record["seed"], record["seat"]]
        item, = (c for c in cases if log[c["row"]][:4] == identity)
        assert item["proposal"] == record.get("first")
        assert item["row"] not in seen
        seen.add(item["row"])
        original = log[item["row"]]
        assert original[15] == record["common"]
        moves = record["moves"]
        assert moves == [m for m in original[17] if m["tick"] == original[17][0]["tick"]]
        assert len({m["id"] for m in moves}) == len(moves)
        for i, (branch, name) in enumerate(zip(record["versions"], ("normal","first","all"), strict=True)):
            game = log[item["row"]+i]
            assert branch["arm"] == name and branch["digest"] == game[14] and branch["tick"] == game[5]
            assert set(branch["tracks"]) == {m["id"] for m in moves}
            if not moves:
                assert branch["digest"] == original[14]
                continue
            owners = branch["change"]["commanders"]
            members = [k for c in owners for k in c["members"]]
            assert len(members) == len(set(members))
            for order in branch["change"]["accepted"]:
                assert order["id"] in owners[order["slot"]]["members"]
            for movement in moves:
                tick, who = movement["tick"], movement["id"]
                samples = branch["tracks"][who]
                assert [s["tick"] for s in samples[:2]] == [tick-1, tick]
                assert samples[0] == record["versions"][0]["tracks"][who][0]
                assert samples[-1]["tick"] == game[5]
                assert all(a["tick"] < b["tick"] <= a["tick"] + 20 for a,b in zip(samples, samples[1:]))
                assert all(s["insideTarget"] is None for s in samples if s["post"] != movement["post"])
                slot = movement["to"] if i == 0 else movement["from"]
                assert samples[1]["slot"] == slot and who in owners[slot]["members"]
                if i == 0:
                    accepted, = (o for o in branch["change"]["accepted"] if o["id"] == who)
                    assert (accepted.get("method") or accepted["taskCode"]) == movement["assignment"]
                    if "arrived" in movement:
                        reached, = (s for s in samples if s["tick"] == movement["arrived"])
                        assert reached["post"] == movement["post"] and reached["insideTarget"] > 0
        item["replay"] = record["versions"]
    assert len(seen) == len(records)


def check_stays(games, stays):
    """Trace unchanged orders to physical entry without adding more outcomes."""
    assert len(stays) == 40
    totals = Counter()
    for n, row in enumerate(stays):
        seed = 31000000 + n
        assert seed == row["seed"]
        replay = games["challenge", seed, 1]
        assert row["result"] == replay["result"][1] and row["result"]["winner"] == 0
        assert replay["orders"] == [0, row["replies"]]
        assert sum(row["reasons"].values()) == replay["reviews"]
        assert min(row["reasons"].values()) > 0
        assert 0 < row["firstEntry"] <= row["result"]["tick"]
        assert 0 < row["mostInside"] <= 250
        totals.update(row["reasons"])
    assert set(totals) == {"No unassigned work this review", "No eligible change for this review"}
    def span(key):
        values = [r[key] for r in stays]
        return [min(values), max(values)]
    return dict(noChange=totals["No eligible change for this review"],
                noWork=totals["No unassigned work this review"],
                entry=span("firstEntry"), peak=span("mostInside"))


def check_listings(original, corrected, log, direct, weights, stays):
    """Link the 22 old controls by digest. Keep the 192 v4 tests separate."""
    from urllib.parse import parse_qs
    limits = {"mixed": 16, "challenge": 40, "peer": 40}
    originals = {(r[0],r[1],r[2],r[3]):r[14] for r in log}
    follow_up = {(r["seed"],r["seat"]):r["release"]["digest"] for r in direct["rows"]}
    checked, changed = set(), []
    for line in original:
        board = line["id"]
        key = (board,line["seed"],line["seat"],line["opening"],line["opponent"])
        assert key not in checked
        checked.add(key)
        test, other = line["result"]
        if line["opponent"] == "command-rules":
            assert line["opening"] == "release" and board == "v3_district"
            assert test["digest"] == follow_up[line["seed"],line["seat"]]
        else:
            assert line["opponent"] == "fair"
            study = ("primary-both" if line["opening"] == "release" else
                     "field-both" if line["seed"] == 31000000 else "transfer-fair")
            assert test["digest"] == originals[study,board,line["seed"],line["seat"]]
        if board in limits:
            assert line["first"]["motion"]["tick"] == line["first"]["condition"]["tick"] == 0
            if test["winner"] != other["winner"]:
                changed.append([board,line["seat"]])
        else:
            assert line["first"] == {} and test["winner"] == other["winner"]
            assert test["tick"] == other["tick"] and test["points"] == other["points"]
    assert len(checked) == 22 and changed == [["peer",1]]
    assert corrected["source"] == "60ecb839edcc24f542005ee74c772e30c014e003"
    repaired = {(g["board"],g["seed"],g["seat"]):g for g in corrected["matches"]}
    assert len(repaired) == len(corrected["matches"]) == corrected["games"] == 192
    assert corrected["physicalRuns"] == 384
    for board,n in limits.items():
        for i in (0,1):
            counts = Counter(wins=0,draws=0,losses=0)
            for seed in range(31000000,31000000+n):
                game = repaired[board,seed,i]
                assert game["first"] == {} and "differingReview" not in game
                assert game["version"] == "profiles-v4" and game["weights"] == weights
                assert game["modes"][i] == "neural-v2" and game["modes"][1-i] == "fair"
                a,b = game["result"]
                assert a["winner"] in (0,1,2) and a["winner"] == b["winner"] and a["tick"] == b["tick"]
                counts["wins" if a["winner"] == i else "draws" if a["winner"] == 2 else "losses"] += 1
                counts["orders"] += game["orders"][i]
                counts["replies"] += game["orders"][1-i]
                counts["reviews"] += game["reviews"]
            assert dict(counts) == corrected["totals"][board][i]
    cases = set()
    for link in corrected["links"]:
        board,i = link["board"],link["seat"]
        assert (board,i) not in cases and link["seed"] == 31000000
        cases.add((board,i))
        game = repaired[board,link["seed"],i]
        assert link["result"] == game["result"][link["starts"]]
        assert link["suffix"].startswith("?field=profiles-v4&")
        params = parse_qs(link["suffix"][1:], strict_parsing=True)
        assert params["view"] == ["map"] and params["seed"] == ["31000000"]
        assert params["group"] == [f"side{i}_1"] and params["generals"] == [".".join(game["modes"])]
    assert len(cases) == 6
    return dict(original=original, corrected=corrected, riders=check_stays(repaired, stays))


def source(root,rev):
    root = root.resolve()
    assert len(rev) == 40 and all(c in '0123456789abcdef' for c in rev)
    def read(p):
        return json.loads((root/p).read_bytes())
    def lines(p):
        with (root/p).open() as f:
            for s in f:
                yield json.loads(s)
    training = read('training.json')
    selection = read('selection.json')
    preference = read('preference/report.json')
    teacher = read('teacher/report.json')
    evaluation = read('locked/summary.json')
    schedule = read('locked/schedule.json')
    switching = read('retask/summary.json')
    parity = read('profile-live-parity.json')
    profile = read('profile-live.json')
    assert switching['games']==1680
    assert switching['selected']==parity['weights']==profile['sha256']==evaluation['selected']
    assert all(y['exact_after_rounding'] for y in parity['roles'].values())
    assert profile['params']=={'general':32243,'commander':13587}
    pins = schedule['weights']
    assert schedule['selection']==sha256((root/'selection.json').read_bytes()).hexdigest()
    assert evaluation['selected']==selection['selected']['weights']==pins['selected']
    log = []
    total_moves = Counter()
    rivals = {}
    bells = {}
    bells_count = 0
    for study,alias,actor,rival,weight in schedule['arms']:
        for row in lines('locked/'+study+'-'+alias+'.jsonl'):
            assert row['candidate']==actor and row['opponent']==rival
            assert row['weights']==pins.get(weight)
            for g in row['games']:
                key = study+'-'+alias
                board = row["id"]
                opposition(rivals.setdefault(key, {}).setdefault(board, Counter()), g)
                if study == "transfer" and board.startswith("neon_four_bells_") and alias in ("fair", "v1"):
                    identity = (board, row["seed"], g["seat"])
                    assert g["opponent"]["orders"] == 0
                    if alias == "fair":
                        assert identity not in bells
                        bells[identity] = paired_control(g)
                    else:
                        assert bells.pop(identity) == paired_control(g)
                        bells_count += 1
                moves = g['membership']['moves']
                if actor=='neural-v2' and rival=='fair':
                    total_moves['worlds']+=1
                    total_moves['total']+=len(moves)
                    total_moves['gamesWithShift']+=int(bool(moves))
                    for m in moves:
                        total_moves['fromOutside']+=int(not m['startInside'])
                        total_moves['arrivedFromOutside']+=int(not m['startInside'] and 'arrived' in m)
                        total_moves['changedFirstOrder']+=int('revision' in m)
                log.append(observation(study+'-'+alias,row,g))
    assert not bells and bells_count == 400
    assert len(log)==evaluation['games']==5888
    assert sum(b['games'] for collection in rivals.values() for b in collection.values()) == len(log)
    direct = direct_result(root)
    assert len(direct["rows"]) == direct["games"] == 200
    listings = check_listings(list(lines("listing-order.jsonl")), read("corrected-holds.json"),
                              log, direct, pins["selected"], list(lines("holds-stays.jsonl")))
    assert total_moves['worlds']==1472
    assert all(r[10]==len(r[17]) and r[16]<=r[10] for r in log)
    selected_fair=[evaluation['primary'],*evaluation['transfer']['fair'],
                   *(x['results'][3] for x in evaluation['field'])]
    assert sum(t['membership']['shifts'] for t in selected_fair)==total_moves['total']
    assert all('sizes' in t['membership'] for t in selected_fair)
    assert len({tuple(x[:4]) for x in log})==len(log)
    assert sum(x[0]=='primary-both' and x[4]==x[3] for x in log)==evaluation['primary']['wins']
    assert sum(x[0]=='primary-both' and x[4]==2 for x in log)==evaluation['primary']['draws']
    decisions = []
    for row in switching['studies']:
        mode=row['mode']
        board=row['id']
        totals=Counter()
        for record in lines('retask/'+board+'-'+mode+'.jsonl'):
            assert record['id']==board
            assert record['weights']==(pins['selected'] if mode=='selected' else None)
            for base,alternative in zip(record['games'],record['conditions'],strict=True):
                decisions.append(regroup(base, alternative, len(log)))
                for name,r in [('normal',base),('first',alternative['first']['game']),('all',alternative['all']['game'])]:
                    totals[name]+=int(r['winner']==r['seat'])
                    totals[name+'-draw']+=int(r['winner']==2)
                    log.append(observation('shifts-'+mode+'-'+name,record,r))
        for name in ['normal','first','all']:
            metric=row[name] if name=='normal' else row[name]['result']
            assert totals[name]==metric['wins'] and totals[name+'-draw']==metric['draws']
    assert len(log)==len({tuple(x[:4]) for x in log})==7568
    assert [d["row"] for d in decisions] == list(range(5888, 7568, 3))
    restore_regroup(read("regroup.json"), decisions, log, pins["selected"], read("regroup-outcomes.json"))
    trace = list(lines('trace-final.jsonl'))
    branches=[t for t in trace if t['eligible']]
    effect = dict(all=len(trace),eligible=len(branches),
                  motion=sum('motion' in t['events'] for t in branches),
                  combat=sum('combat' in t['events'] for t in branches),
                  winners=sum(t['chosen']['winner']!=t['other']['winner'] for t in branches),
                  examples=[dict(id=t['id'],seed=t['seed'],seat=t['side'],tick=t['interventionTick'],
                               choice=t['choice'],alternative=t['alternative'],
                               original=t['chosen']['winner'],other=t['other']['winner'],
                               motion=t['events'].get('motion',{}).get('tick'),
                               combat=t['events'].get('combat',{}).get('tick')) for t in branches])
    live = list(lines('show-live.jsonl'))
    for r in live:
        name = 'live-'+r['game']
        file = root/'maps'/(name+'.json')
        if file.exists():
            doc = read(Path("maps")/(name+".json"))
            assert r['ordinary']['digest']==doc['digest'] and r['sha256']==doc['sha256']
    assert len(live) == 4
    observations = list(lines('probe-live.jsonl'))
    assert all(x['weights']==pins['selected'] for x in observations)
    probes={}
    for actor in ['general','commander']:
        probes[actor]={}
        for k in observations[0][actor]:
            probes[actor][k]={v:sum(row[actor][k][v] for row in observations)
                              for v in ['decisions','memory','preference','picks']}
        assert not probes[actor]['id']['memory'] and not probes[actor]['id']['preference']
    variations={}
    for run in ['vary-rules2','vary-live']:
        rows = list(lines(run+'.jsonl'))
        assert len(rows)==32
        variations[run]={}
        for key in ['equipment','protection','drill','label']:
            tests=[r for r in rows if r['variant']==key]
            assert len(tests)==8
            variations[run][key]={k:sum(k in r['first'] for r in tests)
                                   for k in ['orders','own','plan','local','motion','combat']}
    restore=list(lines('recover-live.jsonl'))
    audit = list(lines('inspect-live.jsonl'))
    catalog = list(lines('inspect-catalog.jsonl'))
    assert len(catalog)==51
    checks = dict(recovery=len(restore), reloads=sum(len(r['reloads']) for r in restore),
                  checkpoints=sum(r['checks'] for r in restore), audited=len(audit),
                  catalog=len(catalog), reviews=sum(r['counts']['reviews'] for r in audit))
    # Store each probability interval and conditional comparison once.
    def shorten(t):
        t['changedCount']=len(t.pop('changed'))
    shorten(evaluation['primary']['factorial'])
    for row in evaluation['field']:
        shorten(row['factorial'])
    return dict(revision=rev,summary=evaluation, rivals=rivals, repeatedBells=bells_count, direct=direct, listings=listings, log=log, regroup=decisions, schedule=schedule, training=training,
                preference=preference, teacher=teacher, selection=selection,checks=checks,
                retask=switching, profile=profile, parity=parity, trace=effect, observed=live, moves=total_moves, probes=probes, variations=variations)

if __name__=='__main__':
    if not __debug__:
        raise RuntimeError("Keep assertions enabled")
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('revision')
    args=p.parse_args()
    result=source(args.root,args.revision)
    (args.root/'report-data.json').write_text(json.dumps(result,separators=(',',':'),allow_nan=False))
    print(result['summary']['games'],'games',result['checks'],result['trace'])
