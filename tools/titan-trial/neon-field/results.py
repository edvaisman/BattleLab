"""Describe the registered matched worlds, including null decisions and failed responses.

All outcomes are from the trial army's seat. Preserve both directions of
every paired contrast. Never pool a pair of endings as two independent starts.
"""

from argparse import ArgumentParser
from collections import Counter
import json
from statistics import mean

from games import ROOT, SMALL, LARGE, RIVALS, key, require, source
from evidence import check_all
from response import checked


def rate(values):
    p = list(values)
    return dict(count=len(p), total=sum(p), mean=round(mean(p), 5) if p else None)


def wins(scores):
    s = list(scores)
    require(all(n in (0, 0.5, 1) for n in s), "Bad win score")
    return dict(wins=s.count(1), draws=s.count(0.5), losses=s.count(0), **rate(s))


def paired(a, b):
    pairs = list(zip(a, b, strict=True))
    return dict(
        better=sum(x > y for x, y in pairs),
        same=sum(x == y for x, y in pairs),
        worse=sum(x < y for x, y in pairs),
        **rate(x - y for x, y in pairs),
    )


def life(rows, branch, level="life"):
    out = {}
    for side in ("own", "other"):
        out[side] = {
            k: rate(r[branch][level][side][k] for r in rows)
            for k in ("present", "casualties", "withdrawn", "routing")
        }
    return out


def cases(evidence, matches):
    refs = source()
    out = []
    for e, m in zip(evidence, matches, strict=True):
        r = m["submitted"]
        require(key(r) == key(e["job"]), "Pairing mismatch")
        arms = (
            [("learned", r["learned"]), ("scripted", r["scripted"]), ("once", m["single"]["result"])]
            if r["map"] in SMALL
            else [("no", r["noTransfer"])] + ([("yes", r["transfer"])] if r["eligible"] else [])
        )
        for arm, a in arms:
            for label, side in [("seat", "own"), ("opp", "other")]:
                c = e[arm]["life"][side]
                require(
                    c["initial"] == a[label + "Initial"]
                    and c["present"] == a[label + "Alive"]
                    and c["casualties"] + c["withdrawn"] == a[label + "Casualties"],
                    "Reconcile field strength with casualties and withdrawals",
                )
            if r["map"] in LARGE:
                require(
                    [a["controlTicks"][j] for j in (r["seat"], 1 - r["seat"])]
                    == [a["seatControlTicks"], a["oppControlTicks"]],
                    "Switched control clock",
                )
        out.append(dict(source=key(r) in refs, e=e, m=m, r=r, scores={k: a["seatWon"] for k, a in arms}))
    return out


def small(rows):
    scores = {arm: [q["scores"][arm] for q in rows] for arm in ("learned", "scripted", "once")}
    early = [q["m"]["first"] for q in rows if q["m"]["first"].get("choice")]
    flips = [q for q in rows if q["scores"]["learned"] != q["scores"]["scripted"]]
    return dict(
        starts=len(rows),
        byPolicy={a: wins(s) for a, s in scores.items()},
        paired={a: paired(scores[a], scores["learned"]) for a in ("scripted", "once")},
        hasChoice=len(early),
        ticks=dict(Counter(t["choice"]["tick"] for t in early)),
        choices=dict(
            Counter(t["choice"]["learnedTactic"] + " to " + t["choice"]["scriptedTactic"] for t in early)
        ),
        earlyOrders=sum(t["once"]["own"] == t["choice"]["tick"] for t in early),
        earlyMotion=sum(t["once"]["move"] is not None for t in early),
        earlyReversalsMatchingScript=sum(q["scores"]["once"] == q["scores"]["scripted"] for q in flips),
        scriptReversals=len(flips),
        onceChangesWhenScriptTied=sum(
            q["scores"]["once"] != q["scores"]["learned"]
            and q["scores"]["learned"] == q["scores"]["scripted"]
            for q in rows
        ),
        people={a: life([q["e"] for q in rows], a) for a in scores},
    )


def tests(steps):
    votes = [s for s in steps if not s["forced"]]
    probes = [o for s in votes for o in s["removed"]]

    def report(items):
        return dict(
            checked=len(items),
            ordersChanged=sum(o["work"] for o in items),
            choiceChanged=sum(o["command"] for o in items),
            baselineUnavailable=sum(not o["offered"] for o in items),
        )

    conditions = {
        s: report([o for o in probes if o["omit"] == s])
        for s in sorted(set(o["omit"] for o in probes if isinstance(o["omit"], str)))
    }
    return dict(
        reviews=len(steps),
        forced=len(steps) - len(votes),
        byRemoval=conditions,
        individualMessages=report([o for o in probes if isinstance(o["omit"], int)]),
        reviewsWithDecisiveMessage=sum(
            any(isinstance(o["omit"], int) and o["work"] for o in s["removed"]) for s in votes
        ),
    )


def per_unit(orders):
    entries = {o["unit"]: o for o in orders}
    require(len(entries) == len(orders), "Repeated assignment in one review")
    return entries


def changed_elsewhere(q):
    src = q["r"]
    active = {x["unit"] for x in src["choice"]["transferMoves"] if x["from"] >= 0}
    one, two = [per_unit(q["m"][key][src["seat"]]) for key in ("transferWork", "otherWork")]
    return any(one.get(i) != two.get(i) for i in (set(one) | set(two)) - active)


def large(rows, detail=False):
    active = [q for q in rows if q["r"]["eligible"]]
    ev = [q["e"] for q in active]
    contacts = [q["r"]["choice"] for q in active]
    traces = [t for q in active for t in q["m"]["arrivals"]]
    scores = {arm: [q["scores"][arm] for q in active] for arm in ("yes", "no")}
    natural = [q["scores"]["yes" if q["r"].get("normalChoseTransfer") else "no"] for q in rows]
    steps = {k: [e[k] for e in ev if e[k]] for k in ("reply", "counter")}
    exposure = dict(
        total=len(traces),
        alreadyInside=sum(t["startInside"] > 0 for t in traces),
        moved=sum(bool(t.get("moved")) for t in traces),
        sustained=sum(bool(t.get("arrived")) for t in traces),
        sustainedFromOutside=sum(bool(t.get("arrived")) and not t["startInside"] for t in traces),
        leading=sum(bool(t.get("leading")) for t in traces),
        beforeRevision=sum(
            bool(t.get("arrived")) and t["arrived"] < t.get("revision", float("inf")) for t in traces
        ),
        stops=dict(Counter(t["stop"] for t in traces)),
    )
    result = dict(
        starts=len(rows),
        eligible=len(ev),
        normal=wins(natural),
        availableButSkipped=sum(not q["r"]["normalChoseTransfer"] for q in active),
        transfer=wins(scores["yes"]),
        alternative=wins(scores["no"]),
        relative=paired(scores["yes"], scores["no"]),
        diffControlTicks=rate(q["r"]["deltaControlMargin"] for q in active),
        directiveChanges=sum(c["transferDirective"] != c["noTransferDirective"] for c in contacts),
        focusChanges=sum(c["transferFocus"] != c["noTransferFocus"] for c in contacts),
        otherAssignments=sum(changed_elsewhere(q) for q in active),
        movement=sum(e["first"]["move"] is not None for e in ev),
        response=len(steps["reply"]),
        laterChange=len(steps["counter"]),
        transferred=exposure,
        people={a: life(ev, a) for a in scores},
    )
    if detail:
        result["sensitivity"] = {
            name: tests([q[k] for q in eligible for k in ("yes", "no")])
            for name, eligible in steps.items()
        }
    return result


def field_results(matched):
    groups = [q for q in matched if q["r"]["map"] in LARGE]
    return dict(
        small={m: small([q for q in matched if q["r"]["map"] == m]) for m in SMALL},
        all=large(groups, True),
        known=large([q for q in groups if q["source"]]),
        added=large([q for q in groups if not q["source"]]),
        byOpponent={
            m + " vs " + r: large([q for q in groups if q["r"]["map"] == m and q["r"]["rival"] == r])
            for m in LARGE
            for r in RIVALS
        },
        bySeat={str(s): large([q for q in groups if q["r"]["seat"] == s]) for s in (0, 1)},
    )


def orders(row, step, seat):
    work = row["reviews"][step]
    return per_unit(work[seat]) if work is not None else None


def describe_path(r):
    """Use the fixed, original clocks even if a changed arm finishes early."""
    j, a, b = r["job"], r["baseline"], r["rival"]
    seat = j["start"]["seat"]
    other = 1 - seat
    c = j["counter"]
    touched = orders(a, 0, other) != orders(b, 0, other)
    require(touched == (b["diff"]["reply"] == j["reply"]), "R order time")
    require(not touched or b["changed"], "Unchanged rival vote")
    reached = c is not None and b["ticks"] >= c
    changed_c = reached and orders(a, 1, seat) != orders(b, 1, seat)
    if changed_c:
        require(
            b["changed"] and b["diff"]["own"] and b["diff"]["own"] <= c,
            "An order differed at C without an earlier changed vote",
        )
    own_vote = own_work = False
    if c:
        u = r["ours"]
        own_vote = bool(u["changed"])
        own_work = orders(a, 1, seat) != orders(u, 1, seat)
        require(own_work == (u["diff"]["own"] == c), "C order time")
        require(not own_work or own_vote, "Unchanged local vote")
    cascaded = bool(
        touched and changed_c and own_work and b["diff"]["move"] and r["ours"]["diff"]["move"]
    )
    return dict(
        **j["start"],
        transfer=j["transfer"],
        r=j["reply"],
        c=c,
        changedRVote=bool(b["changed"]),
        changedRWork=touched,
        hasBoth=bool(c),
        reachedC=reached,
        changedAtC=bool(changed_c),
        changedCVote=own_vote,
        changedCWork=own_work,
        movedAfterR=bool(b["diff"]["move"]),
        movedAfterC=bool(c and r["ours"]["diff"]["move"]),
        laterWork=b["diff"]["own"],
        changedBothOrdersAndMotion=cascaded,
        flippedR=b["winner"] != a["winner"],
        flippedC=bool(c and r["ours"]["winner"] != a["winner"]),
        bothChangedWinner=cascaded and b["winner"] != a["winner"] and r["ours"]["winner"] != a["winner"],
    )


def contrast(rows, name, origin="baseline"):
    a = [q[origin] for q in rows if name in q]
    b = [q[name] for q in rows if name in q]
    return dict(
        result=paired([v["points"] for v in b], [v["points"] for v in a]),
        casualties=rate(
            x["census"]["own"]["casualties"] - y["census"]["own"]["casualties"]
            for x, y in zip(b, a, strict=True)
        ),
        withdrawn=rate(
            x["census"]["own"]["withdrawn"] - y["census"]["own"]["withdrawn"]
            for x, y in zip(b, a, strict=True)
        ),
    )


def responses(rows):
    data = [describe_path(r) for r in rows]
    both = [v for v in data if v["hasBoth"]]
    changed = [v for v in both if v["changedRWork"]]
    known = [v for v in changed if v["reachedC"]]

    def subset(condition):
        return [r for x, r in zip(data, rows, strict=True) if condition(x)]

    include = [v for v in known if v["changedAtC"]]
    joint = [r for r in rows if "both" in r]
    return dict(
        arms=len(rows),
        twoReviews=len(both),
        changedRAtTwo=len(changed),
        observedAtC=len(known),
        changedAtC=len(include),
        changedAtCWithoutWorkChange=sum(v["changedAtC"] and not v["changedRWork"] for v in both),
        unchangedAtC=len(known) - len(include),
        endedBeforeC=len(changed) - len(known),
        startsWithChangeAtC=len(set(key(v) for v in include)),
        counts={
            k: sum(v[k] for v in data)
            for k in (
                "changedRVote",
                "changedRWork",
                "changedCVote",
                "changedCWork",
                "movedAfterR",
                "movedAfterC",
                "changedBothOrdersAndMotion",
                "flippedR",
                "flippedC",
                "bothChangedWinner",
            )
        },
        winnerEffects={name: contrast(rows, name) for name in ("rival", "ours", "both")},
        changedWorkOnly=dict(
            rival=contrast(subset(lambda x: x["changedRWork"]), "rival"),
            ours=contrast(subset(lambda x: x["changedCWork"]), "ours"),
        ),
        afterR=contrast(joint, "both", "rival"),
        interaction=rate(
            r["both"]["points"] - r["rival"]["points"] - r["ours"]["points"] + r["baseline"]["points"]
            for r in joint
        ),
    )


def full():
    observations, pairs = check_all()
    matched = cases(observations, pairs)
    rows = checked()
    result = field_results(matched)
    trials = [describe_path(q) for q in rows]
    require(len(trials) == 2 * result["all"]["response"], "Response coverage")
    result["responses"] = dict(
        all=responses(rows),
        transferred=responses([r for r in rows if r["job"]["transfer"]]),
        other=responses([r for r in rows if not r["job"]["transfer"]]),
        byField={m: responses([r for r in rows if r["job"]["start"]["map"] == m]) for m in LARGE},
    )
    result["formationAccounting"] = {
        "fieldArms": sum(len(q["scores"]) for q in matched),
        "armsWithFriendlyWithdrawals": sum(
            q["e"][k]["life"]["own"]["withdrawn"] > 0 for q in matched for k in q["scores"]
        ),
        "friendlyWithdrawals": sum(
            q["e"][k]["life"]["own"]["withdrawn"] for q in matched for k in q["scores"]
        ),
    }
    return result, trials


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--write", action="store_true")
    p.add_argument("--observed", action="store_true")
    cfg = p.parse_args()
    if cfg.observed:
        data = field_results(cases(*check_all()))
        files = [("observed.json", data)]
    else:
        data, paths = full()
        files = [("report.json", data), ("paths.json", paths)]
    for file, values in files:
        dest = ROOT / file
        text = json.dumps(values, indent=2, sort_keys=True, allow_nan=False) + "\n"
        if cfg.write and not dest.exists():
            dest.write_text(text)
        require(dest.read_text() == text, "Changed " + file)
    if cfg.observed:
        print("Verified sensitivity at", data["all"]["sensitivity"])
        raise SystemExit(0)
    print(
        "Verified",
        len(paths),
        "arms, rival changed the order at C on",
        data["responses"]["all"]["changedAtC"],
        "of",
        data["responses"]["all"]["observedAtC"],
    )
