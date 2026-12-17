"""Read the sealed game traces. This tool never plays or edits a game."""
import argparse
import csv
import gzip
import itertools
import json
import statistics
from collections import Counter, defaultdict
from pathlib import Path

STYLES = ("balanced", "daring", "disciplined", "maneuvering", "economical")
INITIAL = ("daring", "disciplined")


def save(p, obj):
    p.write_text(json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n")


def table(p, rows):
    assert rows
    with p.open("w", newline="") as out:
        w = csv.DictWriter(out, list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def load(path):
    with gzip.open(path, "rt") as f:
        return json.load(f)


def styles(s):
    return tuple(m.removesuffix("-v1") for m in s["modes"])


def scenario_paths(root, phase):
    if phase == "transfer":
        return [next(root.glob(f"{base+n}_*.json.gz")) for base in (18110000,18120000,18130000) for n in range(2)]
    league = phase == "league"
    pairings = itertools.combinations(STYLES, 2) if league else [INITIAL]
    return [root/f"{18100000+n}_{a}-v1_{b}-v1.json.gz" for pair in pairings
            for n in range(4 if league else 3) for a,b in (pair, pair[::-1])]


def order_map(t):
    return {(r["tick"], o["i"]): o for r in t["reviews"] for o in r["orders"]}


def follow_up(effects, orders, original, limit):
    """Keep a superseded order's score intact. Trace the very next receipt."""
    first = effects[original]
    details = dict(engaged=first.get("engaged"), revised=None, same_command=False,
                   next_task=None, next_method=None, next_entry=None, next_sustained=None,
                   next_engaged=None, next_in_window=False)
    if first["stop"] != "superseded":
        return details
    key = first["end"], first["i"]
    assert key[0] > original[0] and key in orders and key in effects
    a, b = orders[original], orders[key]
    assert a["groupId"] == b["groupId"] and a["side"] == b["side"]
    next_leg = effects[key]
    stayed = a["issuer"] == b["issuer"] and a["post"] == b["post"]
    sustained = next_leg.get("arrived")
    details.update(revised=key[0], same_command=stayed, next_task=b["task"],
                   next_method=b.get("method"), next_entry=next_leg.get("entry"),
                   next_sustained=sustained, next_engaged=next_leg.get("engaged"),
                   next_in_window=bool(stayed and sustained and sustained <= limit))
    return details


def arrivals(t, game):
    effects = {(e["tick"],e["i"]):e for e in t["effects"]}
    records = {(r["acceptedTick"],r["groupIndex"]):r for r in t["records"]}
    for r in t["reviews"]:
        view = r.get("input") or {}
        if view.get("contact"):
            c = view["contact"]
            assert c["observed"] + 20 <= c["received"] <= r["tick"]
            assert r["tick"] - c["observed"] < 120 and c["role"] == "unknown"
        for msg in view.get("messages", []):
            assert msg["observed"] <= msg["arrives"] <= r["tick"]
        offers = view.get("eta", [])
        assert len(offers) == len(r["transfers"]), (game, r["tick"], r["transfers"])
        for a in offers:
            i = a["unit"]
            key = r["tick"], i
            e = effects[key]
            end = e["end"]
            duration = end - r["tick"]
            limit = r["tick"] + a["window"]
            arrival = e.get("arrived")
            assert not (e["inside"] and arrival)
            if e["inside"]:
                result = "already present"
            elif arrival and arrival <= limit:
                result = "arrived"
            elif arrival:
                result = "late"
            elif e.get("entry"):
                result = "partial"
            else:
                result = "missed"
            yield dict(game=game,side=r["side"],style=styles(t["summary"])[r["side"]],
                       tick=r["tick"],unit=records[key]["groupId"],source=a["from"],destination=a["to"],
                       action=r["plan"],task=records[key]["task"],distance=a["distance"],pace=a["pace"],
                       energy=a["energy"],cohesion=a["cohesion"],stress=a["stress"],
                       eta=a["eta"],window=a["window"],too_late=int(a["eta"]+20>a["window"]),
                       already_inside=e["inside"],moved=e.get("moved"),entry=e.get("entry"),
                       sustained=arrival,leading=e.get("led"),result=result,
                       ticks_before_end=duration,reason=e["stop"],stopped_before_eta=int(duration<a["eta"]),
                       **follow_up(effects, records, key, limit))


def motion_flags(t, side):
    # Separate a warning about a changed duty from reversed physical travel.
    # Track actual methods and targets, including local discretion.
    streams = defaultdict(list)
    for r in t["reviews"]:
        if r["side"] != side:
            continue
        for o in r["orders"]:
            streams[o["i"]].append((r["tick"],o["duty"],o["target"]))
    effects = {(e["tick"],e["i"]):e for e in t["effects"]}
    n = quick = reversals = 0
    samples = []
    for i, orders in streams.items():
        for a,b,c in zip(orders,orders[1:],orders[2:]):
            if c[0]-a[0]>1000 or a[1]!=c[1] or {a[1], b[1]}!={"protect","press"}:
                continue
            n += 1
            first,second,last = [effects[k[0],i] for k in (a,b,c)]
            quick += int(min(b[0]-a[0],c[0]-b[0])<400)
            # Reversing axial progress by at least 5 m each way.
            x = second["z"]-first["z"]
            y = last["z"]-second["z"]
            if abs(x)>=5 and abs(y)>=5 and x*y<0:
                reversals+=1
                samples.append(dict(i=i,tick=a[0],turn=b[0],back=c[0],out=round(x,2),ret=round(y,2),
                                    present=[e["inside"] for e in (first,second,last)],
                                    engagement=any("engaged" in e for e in (first,second))))
    return n,quick,reversals,samples


def team(t, side, moves, flags):
    s=t["summary"]
    key=f"{s['seed']}_{'_'.join(s['modes'])}"
    a,b = styles(s)
    p,q = (a,b) if side==0 else (b,a)
    groups = [f for f in t["formations"] if f["side"]==side]
    efs = [e for e in t["effects"] if e["side"]==side]
    revs = [r for r in t["reviews"] if r["side"]==side]
    stats = s["execution"][side]
    actual = next(r for r in s["teams"] if r["armyId"]==side)
    assert actual["alive"]+actual["casualties"] == actual["initial"]
    assert stats["accepted"]==len(efs)
    # This classifier compares consecutive receipts. Between them a unit
    # can rout or lose a partner. Compare the live order at T-1 in replays.ts.
    repeats=[r for r in t["records"] if r["side"]==side and r["changeKind"]=="noop-repeat"]
    assert stats["byChangeKind"]["noop-repeat"]==len(repeats)
    outcomes = stats["byOutcome"]
    shifts = [d for d in moves if d["side"]==side]
    chart = Counter(d["result"] for d in shifts)
    n,early,turns,alerts=motion_flags(t,side)
    reserves = [x for x in groups if x["held"]]
    ticks=[f["release"] for f in reserves if f["release"] is not None]
    misses=[e for e in efs if not e["inside"] and "moved" not in e and "engaged" not in e]
    passive=[f for f in groups if not f["firstAction"] and not f["firstEntry"] and f["release"] is not None]
    cases = [{k:f[k] for k in ("i","id","role","idle","idleEnd","retreat","retreatEnd","blocked","insideTicks","metres","firstAction","firstEntry")}
             for f in groups if f["idle"]>=200 or f["retreat"]>=800 or f in passive]
    if alerts or cases or misses:
        flags.append(dict(game=key,side=side,profile=p,physical=alerts,inspect=cases,unproductive=misses))
    first = next((r for r in revs if r["orders"]), None)
    return dict(game=key,seed=s["seed"],scenario=s["id"],seat=side,profile=p,opponent=q,
                result="D" if s["winner"]==2 else ("W" if s["winner"]==side else "L"),
                end=s["tick"],reason=s["reason"],points=(s.get("points") or [None,None])[side],
                opposing=(s.get("points") or [None,None])[1-side],control_ticks=(s.get("controlTicks") or [None,None])[side],
                held_at_end=s["held"],people=actual["initial"],losses=actual["casualties"],kills=actual["kills"],
                active=actual["fighting"],shots=sum(f["spent"] for f in groups),start_stock=sum(f["stock"]for f in groups),
                first_review=first["tick"] if first else None,opening=first["plan"] if first else None,
                orders=len(efs),repeat_receipts=len(repeats),noop_outcome=outcomes["noop-repeat"],
                command_reviews=len(revs),shifts=sum(d["source"]>=0 for d in shifts),
                starts_held=len(reserves),still_held=len(reserves)-len(ticks),
                reserve_spears=next((f["release"] for f in reserves if f["role"]=="block"),None),
                reserve_horse=next((f["release"] for f in reserves if f["role"]=="warden"),None),
                first_reserve=min(ticks,default=None),last_reserve=max(ticks,default=None),
                releases_and_shifts=len(shifts),present=chart["already present"],arrivals=chart["arrived"],
                partial=chart["partial"],missed=chart["missed"],late=chart["late"],
                outside_window=sum(x["too_late"] for x in shifts),
                objective_orders=stats["objectiveNewOrders"],objective_arrivals=stats["arrived"],
                objective_scoring=stats["scoring"],superseded=sum(e["stop"]=="superseded" for e in efs),
                no_motion_or_fight=len(misses),unfinished=outcomes["abandoned-at-game-end"],
                reroute=outcomes["interrupted-reroute"],routing=outcomes["interrupted-routing-or-rally"],
                died=outcomes["interrupted-dead"],moved_away=outcomes["moved-away"],
                stalled=sum(f["blocked"] for f in groups),idle=max(f["idle"] for f in groups),
                withdrawal=max(f["retreat"] for f in groups),alternations=n,under400=early,
                reversals=turns,passive=len(passive),no_combat=sum(not f["firstAction"] for f in groups),
                ever_inside=sum(bool(f["firstEntry"])for f in groups),digest=s["digest"])


def ordinary(t):
    s=t["summary"]
    if styles(s)!=INITIAL[::-1]:
        return None
    rs={(r["tick"],r["side"]):r for r in t["reviews"]}
    effects={(e["tick"],e["i"]):e for e in t["effects"]}
    turns=[]
    for tick,side,units,flag in [(20,1,[15,17,19],None),(720,0,[0,3,5,7],15),(820,1,[10,13,15,17],5)]:
        if (tick,side) not in rs:
            return None
        r=rs[tick,side]
        m=r.get("input") or {}
        contact=m.get("contact") or {}
        if flag is not None:
            if contact.get("flag")!=flag or m.get("noSight")==m.get("choice"):
                return None
            if effects[turns[-1]["tick"],flag].get("moved",tick)>contact["observed"]:
                return None
        if not set(units).issubset(o["i"] for o in r["orders"]):
            return None
        real = [effects[tick,o["i"]] for o in r["orders"]]
        if not all(e.get("moved") or e.get("engaged") for e in real):
            return None
        turns.append({k:r[k] for k in ("tick","side","plan","focus","goal","input","commanders","orders")}|
                     {"action":real})
    return dict(seed=s["seed"],digest=s["digest"],turns=turns)


def choose_styles(paths):
    # Compare the first changed acceptance against Balanced with the same
    # opponent, seat and seed. Also compare the two more cautious profiles
    # directly since their openers are identical in some of these games.
    keyed={}
    for p in paths:
        seed,a,b=p.name.partition(".json")[0].split("_")
        keyed[int(seed), a[:-3], b[:-3]]=p
    result={}
    pairs = [("balanced", v, v) for v in STYLES[1:]] + [("disciplined","economical","cautious")]
    for reference,style,key in pairs:
        for enemy,seed,seat in itertools.product(STYLES,range(18100000,18100004), (0,1)):
            if enemy in (style,reference):
                continue
            def read(mode):
                return load(keyed[(seed,enemy,mode) if seat else (seed,mode,enemy)])
            base,other=read(reference),read(style)
            arms=[base,other]
            for r,q in zip(base["reviews"],other["reviews"]):
                if r["orders"]==q["orders"]:
                    continue
                if r["side"]!=seat or q["tick"]!=r["tick"]:
                    break
                if not r.get("input") or not q.get("input") or r["input"]["input"]!=q["input"]["input"]:
                    break
                t=r["tick"]
                if not all(set(r["i"] for r in a["formations"])==set(range(20)) for a in arms):
                    break
                # No assignments issued by the opponent may differ at this review.
                foe=[next(z for z in a["reviews"] if z["side"]!=seat and z["tick"]==t)for a in arms]
                assert foe[0]["orders"]==foe[1]["orders"]
                loc=[{u["i"]:u for u in a["units"]}for a in (r,q)]
                assert loc[0].keys()==loc[1].keys()
                def xy(u):
                    return u["x"],u["z"],u["people"],u["stock"]
                assert all(xy(loc[0][i])==xy(loc[1][i]) for i in loc[0])
                oo=[{o["i"]:o for o in z["orders"]}for z in (r,q)]
                candidates=sorted(i for i in loc[0] if oo[0].get(i)!=oo[1].get(i))
                for delay in (100,200,300,400):
                    later=[next((z for z in a["reviews"] if z["side"]==seat and z["tick"]==t+delay),None)for a in arms]
                    if any(z is None for z in later):
                        continue
                    def unit(z,i):
                        return next(u for u in z["units"] if u["i"]==i)
                    gaps={i:sum((unit(later[0],i)[k]-unit(later[1],i)[k])**2 for k in ("x","z"))**.5
                          for i in candidates}
                    if not gaps or max(gaps.values())<1:
                        continue
                    i=max(gaps,key=gaps.get)
                    result[key]=dict(seed=seed,seat=seat,enemy=enemy,tick=t,common=r["input"]["input"],unit=i,
                        from_state=xy(loc[0][i]),metres=round(gaps[i],2),at=t+delay,
                        branches=[dict(mode=styles(a["summary"])[seat],setup=a["summary"]["setup"],
                          available=z["input"],goal=z["goal"],plan=z["plan"],focus=z["focus"],orders=z["orders"],
                          actual=unit(v,i)) for a,z,v in zip(arms,[r,q],later)])
                    break
                break
            if key in result:
                break
    assert set(result)=={k for a,b,k in pairs},set(result)
    return result


def report(root, phase, out):
    out.mkdir(exist_ok=True, parents=True)
    field=json.loads((root/"field.json").read_text())
    paths=scenario_paths(root,phase)
    assert len(set(paths))==(80 if phase=="league" else 6)
    games=[];seats=[];shifts=[];alerts=[];chains=[];roles=[];authority=Counter()
    for path in paths:
        t=load(path)
        s=t["summary"]
        assert s["field"]==field["field"]
        assert s["winner"] in (0,1,2) and s["reason"]
        assert s["counts"]["changes"]==len(t["effects"])==len(order_map(t))
        assert not s["skipped"] and s["tick"]>0
        authority.update(s["counts"])
        a,b=styles(s)
        key=path.name[:-8]
        row=dict(game=key,seed=s["seed"],scenario=s["id"],A=a,B=b,winner=("A","B","draw")[s["winner"]],
                 tick=s["tick"],outcome=s["reason"],setup=s["setup"],digest=s["digest"])
        moves=list(arrivals(t,key))
        shifts.extend(moves)
        for i in range(2):
            record=team(t,i,moves,alerts)
            seats.append(record)
            for k in ("points","control_ticks","losses","orders","reserve_spears","reserve_horse",
                      "releases_and_shifts","present","arrivals","partial","missed","late","unfinished","idle","passive"):
                row["AB"[i]+"_"+k]=record[k]
        games.append(row)
        for f in t["formations"]:
            last=f["last"]
            item=dict(game=key,side=f["side"],mode=styles(s)[f["side"]],group=f["id"],kind=f["role"],
                      initial=f["initial"],stock=f["stock"],held=f["held"],release=f["release"],
                      contact=f["firstSight"],first_action=f["firstAction"],first_inside=f["firstEntry"],
                      inside_ticks=f["insideTicks"],leading=f["leadingTicks"],metres=f["metres"],
                      guarded=last["guard"],guard_travel=f["guardTravel"],spent=f["spent"],
                      blocked_ticks=f["blocked"],idle=f["idle"],withdrawal=f["retreat"],
                      min_energy=min(u["energy"] for r in t["reviews"] if f["side"]==r["side"]
                                     for u in r["units"] if u["i"]==f["i"]),
                      survivors=last["people"],kills=last["kills"],**f["actions"])
            roles.append(item)
        if phase=="initial":
            chain=ordinary(t)
            if chain:chains.append(chain)
        if phase=="transfer":
            assert(s["id"]!="v3_mixed_crossing" or sum(f["initial"] for f in t["formations"])==3000)
            if s["id"].startswith("v3_banner"):
                assert seats[-1]["people"]==40 and seats[-1]["start_stock"]==960
                assert seats[-2]["people"]==int(s["id"].split("_")[-1])
    table(out/f"{phase}.csv",games)
    table(out/f"{phase}-seats.csv",seats)
    table(out/f"{phase}-groups.csv",roles)
    if shifts:table(out/f"{phase}-moves.csv",shifts)
    save(out/f"{phase}-inspect.json",alerts)
    if phase=="initial":
        save(out/"ordinary.json",chains)
        assert len({r["seed"] for r in chains})>=2
        control=json.loads((root/"control"/"summary.json").read_text())
        assert control["nullDigest"]==control["threat"]["digest"]
        assert control["peak"]["metres"]>1
        assert all((root/f"exchange-{r['seed']}.json").exists() for r in chains)
    aggs={}
    for style in STYLES:
        rows=[r for r in seats if r["profile"]==style]
        if not rows:continue
        if phase=="league":assert len(rows)==32
        median=lambda k: statistics.median(a) if (a:=[r[k]for r in rows if r[k]!=None]) else None
        aggs[style]=dict(n=len(rows),wins=sum(r["result"]=="W" for r in rows),
                         wins_as_A=sum(r["result"]=="W" and r["seat"]==0 for r in rows),
                         losses=sum(r["result"]=="L" for r in rows),
                         point_total=sum(r["points"] or 0 for r in rows),
                         opponent_points=sum(r["opposing"] or 0 for r in rows),
                         first_reserve=median("first_reserve"),last_reserve=median("last_reserve"),
                         peak_idle=max(r["idle"] for r in rows),peak_withdrawal=max(r["withdrawal"] for r in rows),
                         **{k:sum(r[k] for r in rows) for k in ("repeat_receipts","noop_outcome","orders","shifts","releases_and_shifts",
                         "still_held","present","arrivals","partial","missed","late","outside_window","objective_orders",
                         "objective_arrivals","objective_scoring","passive","no_combat","no_motion_or_fight","superseded",
                         "unfinished","reroute","routing","moved_away","died","alternations","under400","reversals")})
        aggs[style]["casualties"]=sum(r["losses"] for r in rows)
    summary=dict(field=field,phase=phase,count=len(games),sides=Counter(r["winner"] for r in games),
                 outcomes=Counter(r["outcome"] for r in games),authority=authority,
                 units=Counter(r["kind"] for r in roles),counterplay=[r["seed"] for r in chains],styles=aggs)
    missed=[r for r in shifts if r["result"]=="missed"]
    summary["revisions"]=dict(missed=len(missed), engaged=sum(bool(x["engaged"]) for x in missed),
        changed=sum(bool(x["revised"]) for x in missed),
        prior_eta=sum(x["stopped_before_eta"] for x in missed if x["revised"]),
        next_entry=sum(bool(x["same_command"] and x["next_entry"]) for x in missed),
        next_sustained=sum(x["next_in_window"] for x in missed))
    assert summary["revisions"]["next_sustained"] <= summary["revisions"]["next_entry"]
    if phase=="league":
        matrix=[]
        for a,b in itertools.combinations(STYLES,2):
            group=[r for r in seats if r["profile"]==a and r["opponent"]==b]
            assert len(group)==8
            w,d,l=[sum(r["result"]==v for r in group)for v in "WDL"]
            matrix.append(dict(profile=a,opponent=b,w=w,d=d,l=l,margin=round(statistics.mean(r["points"]-r["opposing"]for r in group),3)))
        summary["matrix"]=matrix
        save(out/"styles.json",choose_styles(paths))
    save(out/(phase+".json"),summary)
    print(phase,len(games),dict(summary["sides"]),dict(summary["authority"]),summary["counterplay"])
    print("Alerts", {k:sum(a[k] for a in aggs.values()) for k in ("reversals","under400","outside_window","passive","late","missed","still_held")})


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path)
    parser.add_argument("phase",choices=("initial","league","transfer"))
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    report(args.root,args.phase,args.output)
